const express = require("express");
const mqtt = require("mqtt");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3124;
const MQTT_URL = process.env.MQTT_URL || "mqtts://la490ee2.ala.us-east-1.emqxsl.com:8883";
const MQTT_USERNAME = process.env.MQTT_USERNAME || "aws_ksti_device26";
const MQTT_PASSWORD = process.env.MQTT_PASSWORD || "ksti2026";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@awsmonitor.id";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "123jancok";

const DATA_DIR = path.join(__dirname, "data");
const DEVICES_FILE = path.join(DATA_DIR, "devices.json");
const HISTORY_FILE = path.join(DATA_DIR, "history.json");

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

const defaultDevices = [{
        id: "AWS-SDA-001",
        name: "AWS Sidoarjo 01",
        location: "Sidoarjo, Jawa Timur",
        publicLat: -7.4478,
        publicLng: 112.7183,
        exactLat: -7.4478,
        exactLng: 112.7183,
        topic: "aws_ksti_device26/weather",
        enabled: true
    },
    {
        id: "AWS-NGW-001",
        name: "AWS Ngawi 01",
        location: "Ngawi, Jawa Timur",
        publicLat: -7.481,
        publicLng: 111.334,
        exactLat: -7.481,
        exactLng: 111.334,
        topic: "aws/NGW-001/weather",
        enabled: true
    }
];

function readJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) {
            fs.writeFileSync(file, JSON.stringify(fallback, null, 2));
            return fallback;
        }

        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
        console.error("Gagal membaca file:", file, error.message);
        return fallback;
    }
}

function writeJson(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

let devices = readJson(DEVICES_FILE, defaultDevices);
let history = readJson(HISTORY_FILE, []);

const latest = {};
const sessions = new Map();
const deviceLastSeen = {};
const loginAttempts = new Map();
const recentPayloads = new Map();
const ONLINE_WINDOW_MS = 15 * 60 * 1000;

// Pulihkan data terbaru dan waktu penerimaan dari histori saat server mulai.
for (const item of history) {
    if (!item || !item.deviceId) continue;
    const sensorTime = new Date(item.timestamp).getTime();
    const receivedTime = new Date(item.receivedAt || item.timestamp).getTime();
    if (!latest[item.deviceId] || (Number.isFinite(sensorTime) && sensorTime >= new Date(latest[item.deviceId].timestamp).getTime())) {
        latest[item.deviceId] = item;
    }
    if (Number.isFinite(receivedTime)) {
        deviceLastSeen[item.deviceId] = Math.max(deviceLastSeen[item.deviceId] || 0, receivedTime);
    }
}

app.set("trust proxy", 1);

app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = [
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://127.0.0.1:5501",
        "http://localhost:5501"
    ];

    if (allowedOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.setHeader(
            "Access-Control-Allow-Methods",
            "GET,POST,PATCH,DELETE,OPTIONS"
        );
    }

    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }

    next();
});

app.use(express.json({ limit: "50kb" }));

// Blokir file internal agar tidak bisa diunduh lewat browser.
app.use((req, res, next) => {
    let p = req.path;
    try { p = decodeURIComponent(p); } catch (e) { return res.sendStatus(400); }
    if (/^\/(server\.js|package(-lock)?\.json|ecosystem\.config\.js|readme\.md|tcp-test\.js|data(\/|$)|node_modules(\/|$)|\.)/i.test(p)) {
        return res.sendStatus(404);
    }
    next();
});

app.use(express.static(__dirname));

function publicDevice(device) {
    const lastSeen = deviceLastSeen[device.id] || null;
    const isRecent = lastSeen && Date.now() - lastSeen < ONLINE_WINDOW_MS;

    return {
        id: device.id,
        name: device.name,
        location: device.location,
        lat: device.publicLat,
        lng: device.publicLng,
        enabled: device.enabled,
        lastSeen: (latest[device.id] && (latest[device.id].receivedAt || latest[device.id].timestamp)) || null,
        online: Boolean(isRecent)
    };
}

function requireAuth(req, res, next) {
    const cookieMatch = (req.headers.cookie || "").match(/aws_session=([^;]+)/);
    const token = cookieMatch ? cookieMatch[1] : undefined;

    const session = token ? sessions.get(token) : null;
    if (!session || Date.now() - session.createdAt > 8 * 60 * 60 * 1000) {
        if (token) sessions.delete(token);
        return res.status(401).json({
            error: "Silakan login terlebih dahulu."
        });
    }

    req.user = session;
    next();
}

function normalizePayload(deviceId, raw) {
    const rawTimestamp = raw.timestamp ?? raw.datetime ?? raw.dateTime ?? raw.rtc ?? raw.time ?? raw.waktu ?? null;
    const parsedTimestamp = rawTimestamp == null ? NaN : new Date(rawTimestamp).getTime();
    const timestampValid = Number.isFinite(parsedTimestamp);
    const timestamp = timestampValid ? new Date(parsedTimestamp).toISOString() : new Date().toISOString();
    function first(...keys) {
        for (const key of keys) {
            const value = raw[key];

            if (value !== undefined && value !== null && value !== "") {
                return value;
            }
        }

        return null;
    }

    function numberValue(...keys) {
        const value = first(...keys);

        if (value === null) return null;

        const parsed = typeof value === "string" ?
            Number(value.replace(",", ".")) :
            Number(value);

        return Number.isFinite(parsed) ? parsed : null;
    }

    const vibrationRaw = first(
        "vibration",
        "vibrationDetected",
        "earthquake",
        "gempa",
        "getaran"
    );

    let vibration = null;

    if (vibrationRaw !== null) {
        if (typeof vibrationRaw === "boolean") {
            vibration = vibrationRaw;
        } else {
            const text = String(vibrationRaw).toLowerCase();

            vibration = [
                    "true",
                    "yes",
                    "detected",
                    "terdeteksi",
                    "bahaya"
                ].includes(text) ||
                (!isNaN(Number(vibrationRaw)) && Number(vibrationRaw) !== 0);
        }
    }

    const normalized = {
        deviceId,
        timestamp,
        rawTimestamp,
        timestampQuality: rawTimestamp == null ? "missing-received-time-used" : timestampValid ? "valid" : "invalid-received-time-used",
        rawPayload: raw,

        temperature: numberValue(
            "temperature", "temp", "temperature_c",
            "tempC", "suhu", "suhu_udara", "temperatureC"
        ),

        humidity: numberValue(
            "humidity", "humidity_air", "airHumidity",
            "kelembapan", "kelembapan_udara", "rh"
        ),

        soil: numberValue(
            "soil", "soilMoisture", "soil_moisture",
            "soil_moisture_percent", "soilHumidity", "kelembapan_tanah"
        ),

        water: numberValue(
            "water", "waterLevel", "water_level",
            "water_level_cm", "level", "tinggi_air", "ketinggian_air"
        ),

        rain: numberValue(
            "rain", "rainfall", "rain_mm", "rainfall_mm",
            "rainGauge", "curah_hujan", "curahHujan"
        ),

        wind: numberValue(
            "wind", "windSpeed", "wind_speed",
            "wind_speed_kmh", "windSpeedKmh", "kecepatan_angin", "angin"
        ),

        tilt: numberValue(
            "tilt", "angle", "inclination", "kemiringan", "sudut"
        ),

        vibration,

        voltage: numberValue(
            "voltage", "batteryVoltage", "battery_voltage", "tegangan"
        ),

        rssi: numberValue(
            "rssi", "signal", "signalStrength"
        ),

        lux: numberValue("lux", "light", "lightLux", "bh1750", "illuminance")

    };
    // Klasifikasi sederhana dari intensitas cahaya BH1750 (perkiraan, bukan prakiraan meteorologi).
    normalized.skyCondition = normalized.lux === null ? null :
        normalized.lux >= 25000 ? "Cerah" :
        normalized.lux >= 10000 ? "Cenderung cerah" :
        normalized.lux >= 2500 ? "Berawan" :
        normalized.lux >= 500 ? "Mendung" : "Gelap / sangat redup";

    // Validasi fisik konservatif; payload asli tetap disimpan untuk audit.
    const bounds = {
        temperature: [-50, 80], humidity: [0, 100], soil: [0, 100],
        water: [0, 10000], rain: [0, 1000], wind: [0, 300], tilt: [-360, 360], lux: [0, 200000]
    };
    const qualityFlags = [];
    for (const [key, [min, max]] of Object.entries(bounds)) {
        const value = normalized[key];
        if (value !== null && (!Number.isFinite(value) || value < min || value > max)) {
            qualityFlags.push(`${key}:out-of-range`);
            normalized[key] = null;
        }
    }
    if (normalized.timestampQuality !== "valid") qualityFlags.push(`timestamp:${normalized.timestampQuality}`);
    normalized.qualityFlags = qualityFlags;
    return normalized;
}

function saveData(data) {
    const fingerprint = crypto.createHash("sha256").update(JSON.stringify({
        deviceId: data.deviceId, timestamp: data.timestamp,
        temperature: data.temperature, humidity: data.humidity, soil: data.soil,
        water: data.water, rain: data.rain, wind: data.wind, tilt: data.tilt,
        vibration: data.vibration
    })).digest("hex");
    const previous = recentPayloads.get(fingerprint);
    if (previous && Date.now() - previous < 10 * 60 * 1000) return false;
    recentPayloads.set(fingerprint, Date.now());
    if (recentPayloads.size > 5000) {
        for (const [key, time] of recentPayloads) if (Date.now() - time > 10 * 60 * 1000) recentPayloads.delete(key);
    }
    data.receivedAt = new Date().toISOString();
    latest[data.deviceId] = data;
    deviceLastSeen[data.deviceId] = Date.now();

    history.push(data);

    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;

    history = history.filter(item => {
        const time = new Date(item.timestamp).getTime();

        return Number.isFinite(time) && time >= cutoff;
    });

    try {
        writeJson(HISTORY_FILE, history);
    } catch (error) {
        console.error("Gagal menyimpan histori:", error.message);
    }
    return true;
}

function syncMqttSubscriptions() {
    if (!mqttClient || !mqttClient.connected) return;
    const activeTopics = new Set(devices.filter(d => d.enabled).map(d => d.topic));
    const knownTopics = new Set(devices.map(d => d.topic));
    // Subscribe perangkat aktif; unsubscribe topik perangkat yang nonaktif/dihapus.
    for (const topic of activeTopics) {
        mqttClient.subscribe(topic, error => {
            if (error) console.error("Subscribe error:", topic, error.message);
        });
    }
    for (const topic of knownTopics) {
        if (!activeTopics.has(topic)) mqttClient.unsubscribe(topic, error => {
            if (error) console.error("Unsubscribe error:", topic, error.message);
        });
    }
}

const mqttClient = mqtt.connect(MQTT_URL, {
    username: MQTT_USERNAME,
    password: MQTT_PASSWORD,
    reconnectPeriod: 5000,
    connectTimeout: 10000
});

mqttClient.on("connect", () => {
    console.log("MQTT connected:", MQTT_URL);

    syncMqttSubscriptions();
});

mqttClient.on("reconnect", () => {
    console.log("Mencoba menyambungkan ulang MQTT...");
});

mqttClient.on("offline", () => {
    console.log("Koneksi MQTT offline.");
});

mqttClient.on("close", () => {
    console.log("MQTT close (koneksi tertutup)");
});

mqttClient.on("error", error => {
    console.error("=== MQTT ERROR DETAIL ===");
    console.error("name    :", error.name);
    console.error("message :", error.message);
    console.error("code    :", error.code);
    console.error("errno   :", error.errno);
    console.error("syscall :", error.syscall);
    console.error("address :", error.address, "port:", error.port);
    if (error.errors && error.errors.length) {
        error.errors.forEach((e, i) => {
            console.error(`  sub-error ${i}:`, e.code, e.message, e.address, e.port);
        });
    }
    console.error("stack   :", error.stack);
    console.error("connected:", mqttClient.connected, "| reconnecting:", mqttClient.reconnecting);
    console.error("URL dipakai:", MQTT_URL);
    console.error("Username terisi:", !!MQTT_USERNAME, "| Password terisi:", !!MQTT_PASSWORD);
    console.error("=========================");
});

mqttClient.on("message", (topic, message) => {
    const device = devices.find(item => item.topic === topic);

    if (!device || !device.enabled) return;

    try {
        const raw = JSON.parse(message.toString());
        const data = normalizePayload(device.id, raw);

        const saved = saveData(data);
        if (saved) {
            console.log("Data diterima:", device.id, data.timestamp,
                data.qualityFlags.length ? `(peringatan kualitas: ${data.qualityFlags.join(", ")})` : "");
        } else {
            console.log("Duplikat MQTT diabaikan:", device.id, data.timestamp);
        }
    } catch (error) {
        console.error("Payload MQTT tidak valid:", error.message);
    }
});

app.get("/api/status", (req, res) => {
    const latestTimes = Object.values(deviceLastSeen);
    const lastMessage = latestTimes.length ?
        Math.max(...latestTimes) :
        null;

    res.json({
        serverOnline: true,
        mqttConnected: mqttClient.connected,
        mqttBroker: MQTT_URL,
        deviceCount: devices.filter(device => device.enabled).length,
        devicesReceivingData: devices.filter(device => {
            const seen = deviceLastSeen[device.id];

            return seen && Date.now() - seen < ONLINE_WINDOW_MS;
        }).length,
        lastMessageAt: lastMessage ?
            new Date(lastMessage).toISOString() : null,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

app.get("/api/devices", (req, res) => {
    res.json(
        devices
        .filter(device => device.enabled)
        .map(publicDevice)
    );
});

app.get("/api/latest", (req, res) => {
    const id = req.query.device;

    if (!id) {
        return res.status(400).json({
            error: "Parameter device wajib diisi."
        });
    }

    const device = devices.find(
        item => item.id === id && item.enabled
    );

    if (!device) {
        return res.status(404).json({
            error: "Perangkat tidak ditemukan."
        });
    }

    res.json(
        latest[id] || {
            deviceId: id,
            offline: true
        }
    );
});

const forecastCache = new Map();
const WEATHER_LABELS = {
  0: "Cerah", 1: "Cerah berawan", 2: "Berawan sebagian", 3: "Mendung",
  45: "Berkabut", 48: "Kabut beku", 51: "Gerimis ringan", 53: "Gerimis",
  55: "Gerimis lebat", 56: "Gerimis beku ringan", 57: "Gerimis beku lebat",
  61: "Hujan ringan", 63: "Hujan sedang", 65: "Hujan lebat", 66: "Hujan beku ringan",
  67: "Hujan beku lebat", 71: "Salju ringan", 73: "Salju sedang", 75: "Salju lebat",
  77: "Butiran salju", 80: "Hujan lokal ringan", 81: "Hujan lokal sedang", 82: "Hujan lokal lebat",
  85: "Hujan salju ringan", 86: "Hujan salju lebat", 95: "Badai petir",
  96: "Badai petir dan hujan es", 99: "Badai petir dan hujan es lebat"
};

app.get("/api/forecast", async (req, res) => {
  const id = String(req.query.device || "");
  const device = devices.find(item => item.id === id && item.enabled);
  if (!device) return res.status(404).json({ error: "Perangkat tidak ditemukan." });
  const lat = Number(device.publicLat), lon = Number(device.publicLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return res.status(422).json({ error: "Koordinat lokasi AWS belum dikonfigurasi dengan benar." });
  }
  const cacheKey = `${id}:${lat.toFixed(3)}:${lon.toFixed(3)}`;
  const cached = forecastCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
    return res.json({ ...cached.payload, cacheAgeSeconds: Math.floor((Date.now()-cached.cachedAt)/1000) });
  }
  try {
    const params = new URLSearchParams({
      latitude: String(lat), longitude: String(lon),
      current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m",
      hourly: "temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum",
      timezone: "auto", forecast_days: "3"
    });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try { response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: controller.signal, headers: { "Accept": "application/json" } }); }
    finally { clearTimeout(timeout); }
    if (!response.ok) throw new Error(`Open-Meteo mengembalikan HTTP ${response.status}`);
    const data = await response.json();
    if (!data.current || !data.hourly || !Array.isArray(data.hourly.time)) throw new Error("Format respons prakiraan tidak lengkap.");
    const payload = {
      source: "Open-Meteo", sourceUrl: "https://open-meteo.com/", timezone: data.timezone || "auto",
      latitude: data.latitude, longitude: data.longitude,
      fetchedAt: new Date().toISOString(), current: data.current,
      currentLabel: WEATHER_LABELS[data.current.weather_code] || "Kondisi tidak diketahui",
      hourly: data.hourly.time.map((time, i) => ({
        time, temperature: data.hourly.temperature_2m?.[i] ?? null,
        humidity: data.hourly.relative_humidity_2m?.[i] ?? null,
        precipitationProbability: data.hourly.precipitation_probability?.[i] ?? null,
        precipitation: data.hourly.precipitation?.[i] ?? null,
        rain: data.hourly.rain?.[i] ?? null,
        weatherCode: data.hourly.weather_code?.[i] ?? null,
        label: WEATHER_LABELS[data.hourly.weather_code?.[i]] || "Kondisi tidak diketahui",
        windSpeed: data.hourly.wind_speed_10m?.[i] ?? null,
        windDirection: data.hourly.wind_direction_10m?.[i] ?? null
      })),
      daily: data.daily || null
    };
    forecastCache.set(cacheKey, { cachedAt: Date.now(), payload });
    res.set("Cache-Control", "no-store");
    return res.json(payload);
  } catch (error) {
    console.error("Prakiraan Open-Meteo gagal:", error.message);
    return res.status(502).json({ error: "Prakiraan meteorologi eksternal tidak dapat diakses saat ini.", source: "Open-Meteo", checkedAt: new Date().toISOString() });
  }
});

app.get("/api/history", (req, res) => {
    const id = req.query.device;

    if (!id) {
        return res.status(400).json({
            error: "Parameter device wajib diisi."
        });
    }

    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;

    res.json(
        history.filter(item => {
            return item.deviceId === id &&
                new Date(item.timestamp).getTime() >= cutoff;
        })
    );
});

app.get("/api/me", (req, res) => {
    const cookieMatch = (req.headers.cookie || "").match(/aws_session=([^;]+)/);
    const token = cookieMatch ? cookieMatch[1] : undefined;

    const session = token ? sessions.get(token) : null;
    const valid = Boolean(session && Date.now() - session.createdAt <= 8 * 60 * 60 * 1000);
    if (token && !valid) sessions.delete(token);
    res.json({ loggedIn: valid, user: valid ? { email: session.email, role: session.role } : null });
});

app.post("/api/login", (req, res) => {
    if (!ADMIN_PASSWORD) {
        return res.status(503).json({ error: "Login operator belum dikonfigurasi. Atur environment ADMIN_PASSWORD pada panel hosting." });
    }
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const attempt = loginAttempts.get(ip) || { count: 0, blockedUntil: 0 };
    if (attempt.blockedUntil > Date.now()) {
        return res.status(429).json({ error: "Terlalu banyak percobaan login. Coba lagi beberapa menit." });
    }
    const { email, password } = req.body || {};
    if (email !== ADMIN_EMAIL || password !== ADMIN_PASSWORD) {
        attempt.count += 1;
        if (attempt.count >= 5) {
            attempt.count = 0;
            attempt.blockedUntil = Date.now() + 5 * 60 * 1000;
        }
        loginAttempts.set(ip, attempt);
        return res.status(401).json({ error: "Email atau password salah." });
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { email, role: "operator", createdAt: Date.now() });
    const secure = req.secure || req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    res.setHeader("Set-Cookie", `aws_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${secure}`);
    res.json({ ok: true, user: { email, role: "operator" } });
});

app.post("/api/logout", (req, res) => {
    const cookieMatch = (req.headers.cookie || "").match(/aws_session=([^;]+)/);
    const token = cookieMatch ? cookieMatch[1] : undefined;

    if (token) sessions.delete(token);

    const secure = req.secure || req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    res.setHeader("Set-Cookie", `aws_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);

    res.json({ ok: true });
});

app.get("/api/operator/devices", requireAuth, (req, res) => {
    res.json(devices.map(device => ({
        ...device,
        lastSeen: (latest[device.id] && (latest[device.id].receivedAt || latest[device.id].timestamp)) || null,
        online: Boolean(device.enabled && deviceLastSeen[device.id] && Date.now() - deviceLastSeen[device.id] < ONLINE_WINDOW_MS)
    })));
});

app.post("/api/operator/devices", requireAuth, (req, res) => {
    const { id, name, location, lat, lng, topic } = req.body || {};

    if (!id || !topic) {
        return res.status(400).json({
            error: "ID dan topic wajib diisi."
        });
    }

    if (devices.some(device => device.id === id)) {
        return res.status(409).json({
            error: "ID perangkat sudah terdaftar."
        });
    }

    const device = {
        id,
        name: name || id,
        location: location || "Lokasi belum diatur",
        publicLat: Number(lat) || 0,
        publicLng: Number(lng) || 0,
        exactLat: Number(lat) || 0,
        exactLng: Number(lng) || 0,
        topic,
        enabled: true
    };

    devices.push(device);
    writeJson(DEVICES_FILE, devices);

    if (mqttClient.connected && device.enabled) {
        mqttClient.subscribe(topic, error => {
            if (error) console.error("Gagal subscribe:", error.message);
        });
    }

    res.json(device);
});

app.patch("/api/operator/devices/:id", requireAuth, (req, res) => {
    const device = devices.find(
        item => item.id === req.params.id
    );

    if (!device) {
        return res.status(404).json({
            error: "Perangkat tidak ditemukan."
        });
    }

    if (req.body.name !== undefined) {
        device.name = req.body.name;
    }

    if (req.body.location !== undefined) {
        device.location = req.body.location;
    }

    if (req.body.publicLat !== undefined) {
        device.publicLat = Number(req.body.publicLat);
    }

    if (req.body.publicLng !== undefined) {
        device.publicLng = Number(req.body.publicLng);
    }

    if (req.body.enabled !== undefined) {
        device.enabled = Boolean(req.body.enabled);
    }

    writeJson(DEVICES_FILE, devices);
    syncMqttSubscriptions();

    res.json(device);
});

app.delete("/api/operator/devices/:id", requireAuth, (req, res) => {
    const device = devices.find(
        item => item.id === req.params.id
    );

    if (!device) {
        return res.status(404).json({
            error: "Perangkat tidak ditemukan."
        });
    }

    devices = devices.filter(
        item => item.id !== device.id
    );

    delete latest[device.id];
    delete deviceLastSeen[device.id];

    writeJson(DEVICES_FILE, devices);
    if (mqttClient.connected) mqttClient.unsubscribe(device.topic);
    delete loginAttempts[req.ip];

    res.json({ ok: true });
});

app.get("/api/operator/backup", requireAuth, (req, res) => {
    res.json({
        devices,
        history
    });
});

app.listen(PORT, () => {
    console.log(`AWS Monitor berjalan di http://localhost:${PORT}`);
});
