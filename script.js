const API_BASE = (location.port === "5500" || location.port === "5501") ? "http://localhost:3000" : "";

let devices = [],
    activeDevice = localStorage.getItem("awsMonitorActiveDevice") || new URLSearchParams(location.search).get("device") || "",
    latest = null,
    historyData = [],
    historyChart = null,
    miniChart = null,
    map = null,
    marker = null,
    isOperator = false;

const sensorMeta = {
    temperature: ["Suhu", "°C", "thermometer", "BME280"],
    humidity: ["Kelembapan Udara", "%", "droplets", "BME280"],
    soil: ["Kelembapan Tanah", "%", "sprout", "Soil Moisture V2.0"],
    water: ["Level Air", "cm", "waves", "JSN-SR04T"],
    rain: ["Curah Hujan", "mm", "cloud-rain", "Rain Gauge"],
    wind: ["Kecepatan Angin", "km/h", "wind", "Anemometer"],
    vibration: ["Getaran", "status", "activity", "MPU6050"],
    tilt: ["Kemiringan", "°", "move-diagonal", "MPU6050"],
    lux: ["Intensitas Cahaya", " lux", "sun", "BH1750"],
    skyCondition: ["Kondisi Langit", "", "cloud-sun", "Estimasi dari BH1750"]
};

async function locateKecamatan(kecamatan) {
    const q = /indonesia/i.test(kecamatan) ? kecamatan : `${kecamatan}, Jawa Timur, Indonesia`;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) throw new Error("Layanan pencarian lokasi tidak tersedia. Coba lagi.");
    const results = await res.json();
    if (!results.length) throw new Error("Kecamatan tidak ditemukan. Tulis nama kecamatan dan kabupatennya, misalnya Buduran, Sidoarjo.");
    return { lat: Number(results[0].lat), lng: Number(results[0].lon) };
}

async function api(url, opts = {}) {
    const r = await fetch(API_BASE + url, { credentials: "include", ...opts });
    if (r.status === 401) {
        setOperator(false);
        throw new Error("Unauthorized");
    }
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Request gagal");
    return d;
}

function esc(v) {
    return String(v === null || v === undefined ? "--" : v)
        .replace(/[&<>"']/g, c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c]));
}

function fmt(v, unit = "") {
    return v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ?
        "--" :
        `${Number(v).toFixed(1)}${unit}`;
}

function dateFmt(v) {
    if (!v) return "--";
    return new Date(v).toLocaleString("id-ID", {
        dateStyle: "short",
        timeStyle: "medium"
    });
}

function sensorExplanation(key, raw, d) {
    if (raw === null || raw === undefined || raw === "") {
        return "Sensor belum mengirim data / kemungkinan terputus";
    }

    const v = Number(raw);

    if (key === "temperature") {
        return v >= 40 ? "Sangat panas • risiko tinggi" :
            v >= 35 ? "Panas • perlu diwaspadai" :
            v >= 30 ? "Hangat" :
            v < 20 ? "Dingin" :
            "Kondisi suhu normal";
    }

    if (key === "humidity") {
        return v >= 85 ? "Udara sangat lembap" :
            v >= 70 ? "Udara lembap" :
            v >= 40 ? "Kelembapan sedang" :
            "Udara relatif kering";
    }

    if (key === "soil") {
        return v < 20 ? "Tanah sangat kering" :
            v < 30 ? "Tanah kering • pantau longsor" :
            v <= 70 ? "Kelembapan tanah sedang/baik" :
            "Tanah sangat basah • pantau lereng";
    }

    if (key === "water") {
        return v >= 80 ? "Tinggi • potensi banjir" :
            v >= 50 ? "Meningkat • waspada banjir" :
            v > 0 ? "Level air relatif rendah" :
            "Tidak ada kenaikan level air";
    }

    if (key === "rain") {
        return v <= 0 ? "Tidak ada hujan" :
            v < 0.5 ? "Hujan sangat ringan / gerimis" :
            v < 20 ? "Hujan ringan" :
            v < 50 ? "Hujan sedang" :
            v < 100 ? "Hujan lebat" :
            "Hujan sangat lebat";
    }

    if (key === "wind") {
        return v < 1 ? "Angin tenang" :
            v < 6 ? "Angin pelan" :
            v < 12 ? "Angin sedang" :
            v < 20 ? "Angin kencang" :
            "Angin sangat kencang";
    }

    if (key === "vibration") {
        if (typeof raw === "boolean") {
            return raw ?
                "Getaran terpantau • perlu pemantauan" :
                "Normal • tidak ada getaran";
        }

        const vibrationValue = Number(raw);

        if (!Number.isFinite(vibrationValue)) return "--";

        if (vibrationValue >= 1.5) {
            return "Getaran kuat • periksa kondisi";
        }

        if (vibrationValue >= 0.5) {
            return "Getaran ringan • pantau";
        }

        return "Normal • getaran kecil diabaikan";
    }

    if (key === "tilt") {
        return Math.abs(v) > 10 ? "Kemiringan tidak normal" :
            Math.abs(v) > 5 ? "Perubahan kemiringan • pantau" :
            "Kemiringan normal";
    }

    return "";
}

function vibrationLabel(raw) {
    if (raw === null || raw === undefined || raw === "") return "--";

    if (typeof raw === "boolean") {
        return raw ? "Pantau" : "Normal";
    }

    const n = Number(raw);

    if (!Number.isFinite(n)) return "--";

    return n >= 1.5 ? "Kuat" :
        n >= 0.5 ? "Pantau" :
        "Normal";
}

function vibrationLevel(raw) {
    if (raw === null || raw === undefined || raw === "") {
        return "unknown";
    }

    if (typeof raw === "boolean") {
        return raw ? "warn" : "normal";
    }

    const n = Number(raw);

    if (!Number.isFinite(n)) return "unknown";

    return n >= 1.5 ? "danger" :
        n >= 0.5 ? "warn" :
        "normal";
}


// Tingkat warna panel sensor: normal -> hangat -> panas -> kritis.
function sensorHeatLevel(key, raw) {
    if (raw === null || raw === undefined || raw === "") return "unknown";

    if (key === "vibration") {
        if (typeof raw === "boolean") return raw ? "heat-warn" : "heat-normal";
        const n = Number(raw);
        if (!Number.isFinite(n)) return "unknown";
        return n >= 2.5 ? "heat-critical" : n >= 1.5 ? "heat-danger" :
            n >= 0.5 ? "heat-warn" : "heat-normal";
    }

    const n = Number(raw);
    if (!Number.isFinite(n)) return "unknown";

    if (key === "temperature") return n >= 45 ? "heat-critical" : n >= 40 ? "heat-danger" : n >= 35 ? "heat-warn" : "heat-normal";
    if (key === "humidity") return n >= 95 ? "heat-danger" : n >= 85 ? "heat-warn" : n < 20 ? "heat-danger" : n < 30 ? "heat-warn" : "heat-normal";
    if (key === "soil") return n < 15 || n > 85 ? "heat-danger" : n < 25 || n > 70 ? "heat-warn" : "heat-normal";
    if (key === "water") return n >= 100 ? "heat-critical" : n >= 80 ? "heat-danger" : n >= 50 ? "heat-warn" : "heat-normal";
    if (key === "rain") return n >= 100 ? "heat-critical" : n >= 50 ? "heat-danger" : n >= 20 ? "heat-warn" : "heat-normal";
    if (key === "wind") return n >= 30 ? "heat-critical" : n >= 20 ? "heat-danger" : n >= 12 ? "heat-warn" : "heat-normal";
    if (key === "tilt") {
        const a = Math.abs(n);
        return a >= 20 ? "heat-critical" : a > 10 ? "heat-danger" : a > 5 ? "heat-warn" : "heat-normal";
    }
    return "heat-normal";
}

function sensorCard(key, d) {
    const m = sensorMeta[key];
    const raw = d ? d[key] : undefined;
    const missing = raw === null || raw === undefined || raw === "";

    const value = key === "skyCondition" ?
        (raw || "--") :
        missing ?
        "--" :
        key === "vibration" ?
        vibrationLabel(raw) :
        fmt(raw, m[1]);

    const hasData = !missing;
    const explanation = key === "lux" ?
        (missing ? "BH1750 belum mengirim data" : "Tingkat terang lingkungan terukur") :
        key === "skyCondition" ?
        (raw ? "Perkiraan berdasarkan intensitas cahaya; dapat dipengaruhi lokasi dan waktu" : "Menunggu pembacaan BH1750") :
        sensorExplanation(key, raw, d);

    return `<article class="sensor-card ${sensorHeatLevel(key, raw)}">
        <div class="sensor-top">
            <div class="sensor-icon"><i data-lucide="${m[2]}"></i></div>
            <span class="dot"></span>
        </div>
        <small>${m[3]}</small>
        <label>${m[0]}</label>
        <strong>${esc(value)}</strong>
        <p class="sensor-explanation">${esc(explanation)}</p>
    </article>`;
}

function renderCards() {
    const keys = Object.keys(sensorMeta);

    document.getElementById("sensorCards").innerHTML =
        keys.map(k => sensorCard(k, latest)).join("");

    document.getElementById("monitorCards").innerHTML =
        keys.map(k => sensorCard(k, latest)).join("");

    lucide.createIcons();
}

function renderRisk() {
    const d = latest || {};

    const classify = (keys, check) => {
        const available = keys.some(k =>
            d[k] !== null && d[k] !== undefined && d[k] !== ""
        );

        return available ? check() : "unknown";
    };

    const items = [
        [
            "Kebakaran",
            "Suhu udara",
            classify(["temperature", "humidity"], () =>
                d.temperature > 40 ? "danger" :
                d.temperature > 35 ? "warn" :
                "normal"
            )
        ],
        [
            "Longsor",
            "Kelembapan tanah",
            classify(["soil"], () =>
                d.soil < 20 ? "danger" :
                d.soil < 30 ? "warn" :
                "normal"
            )
        ],
        [
            "Getaran / kemiringan",
            "Sensor MPU6050",
            classify(["vibration", "tilt"], () => {
                const vibration = vibrationLevel(d.vibration);
                const tilt = Math.abs(Number(d.tilt) || 0);

                if (vibration === "danger" || tilt > 10) return "danger";
                if (vibration === "warn" || tilt > 5) return "warn";

                return "normal";
            })
        ],
        [
            "Banjir",
            "Level air / curah hujan",
            classify(["water", "rain"], () =>
                d.water > 80 ? "danger" :
                d.water > 50 ? "warn" :
                "normal"
            )
        ]
    ];

    const labels = {
        normal: "NORMAL",
        warn: "WASPADA",
        danger: "DARURAT",
        unknown: "DATA KURANG"
    };

    document.getElementById("riskList").innerHTML =
        items.map(x => `
            <div class="risk">
                <span><b>${x[0]}</b><br>${x[1]}</span>
                <b class="${x[2]}">${labels[x[2]]}</b>
            </div>
        `).join("");
}

function updateStatus() {
    const d = latest || {};

    const hasAny = [
        "temperature", "humidity", "soil", "water",
        "rain", "wind", "vibration", "tilt"
    ].some(k => d[k] !== null && d[k] !== undefined && d[k] !== "");

    const vibration = vibrationLevel(d.vibration);
    const tilt = Math.abs(Number(d.tilt) || 0);

    const danger =
        d.temperature > 40 ||
        d.soil < 20 ||
        d.water > 80 ||
        vibration === "danger" ||
        tilt > 10;

    const warn =
        d.temperature > 35 ||
        d.soil < 30 ||
        d.water > 50 ||
        vibration === "warn" ||
        tilt > 5;

    const text = !hasAny ?
        "MENUNGGU DATA" :
        danger ?
        "DARURAT" :
        warn ?
        "WASPADA" :
        "NORMAL";

    document.getElementById("systemPill").textContent = `● ${text}`;
}

async function loadDevices() {
    devices = await api("/api/devices");

    if (!devices.length) {
        document.getElementById("deviceSelect").innerHTML =
            "<option>Tidak ada AWS</option>";
        return;
    }

    // Pertahankan AWS yang terakhir dipilih saat halaman di-refresh.
    const requestedDevice = new URLSearchParams(location.search).get("device");
    const savedDevice = localStorage.getItem("awsMonitorActiveDevice");
    const preferredDevice = requestedDevice || savedDevice || activeDevice;
    activeDevice = devices.some(d => d.id === preferredDevice) ?
        preferredDevice :
        devices[0].id;
    localStorage.setItem("awsMonitorActiveDevice", activeDevice);

    const s = document.getElementById("deviceSelect");

    s.innerHTML = devices.map(d =>
        `<option value="${esc(d.id)}">${esc(d.name)} — ${esc(d.location)}</option>`
    ).join("");

    s.value = activeDevice;

    await refreshData();
}

async function refreshData() {
    if (!activeDevice) return;

    latest = await api("/api/latest?device=" + encodeURIComponent(activeDevice));
    historyData = await api("/api/history?device=" + encodeURIComponent(activeDevice));

    const d = devices.find(x => x.id === activeDevice);

    document.getElementById("stationName").textContent =
        (d && d.name) || activeDevice;

    document.getElementById("stationLocation").textContent =
        (d && d.location) || "--";

    document.getElementById("lastUpdate").textContent =
        dateFmt(latest.timestamp);

    const dataTime = latest.timestamp ?
        new Date(latest.timestamp).getTime() :
        NaN;

    const receivedTime = latest.receivedAt ? new Date(latest.receivedAt).getTime() : dataTime;
    const stale = !Number.isFinite(receivedTime) ||
        Date.now() - receivedTime > 15 * 60 * 1000;

    const statusEl = document.getElementById("serverStatus");

    try {
        const status = await api("/api/status");

        const dot = document.getElementById("serverStatusDot");
        const serverOn = Boolean(status.serverOnline && status.mqttConnected);
        statusEl.textContent = serverOn ? "Server online" : "Server offline";
        if (dot) dot.className = "status-dot " + (serverOn ? "online" : "offline");
    } catch (err) {
        statusEl.textContent = "Server offline";
        const dot = document.getElementById("serverStatusDot");
        if (dot) dot.className = "status-dot offline";
    }

    renderCards();
    renderRisk();
    updateStatus();
    renderHistory();
    renderHistoryChart();
    renderMiniChart();
    renderMap();
    renderForecast();
}

function renderHistory() {
    const rows = historyData.slice().reverse().slice(0, 50);

    document.getElementById("historyTable").innerHTML = rows.length ?
        rows.map(d => `
            <tr>
                <td>${dateFmt(d.timestamp)}</td>
                <td>${fmt(d.temperature, "°")}</td>
                <td>${fmt(d.humidity, "%")}</td>
                <td>${fmt(d.soil, "%")}</td>
                <td>${fmt(d.water, " cm")}</td>
                <td>${fmt(d.rain, " mm")}</td>
                <td>${esc(vibrationLabel(d.vibration))}</td>
            </tr>
        `).join("") :
        `<tr><td colspan="7">Belum ada data 7 hari.</td></tr>`;

    const alerts = [];
    const d = latest || {};

    if (d.temperature > 35) {
        alerts.push(["Kebakaran", `Suhu ${fmt(d.temperature, "°C")} melewati ambang 35°C. Periksa sensor suhu dan kondisi sekitar.`]);
    }

    if (d.soil < 30) {
        alerts.push(["Potensi longsor", `Kelembapan tanah ${fmt(d.soil, "%")} berada di bawah ambang 30%. Periksa kondisi tanah dan tren beberapa pembacaan.`]);
    }

    if (d.water > 50) {
        alerts.push(["Potensi banjir", `Level air ${fmt(d.water, " cm")} melewati ambang 50 cm. Pantau apakah ketinggian terus naik.`]);
    }

    if (
        vibrationLevel(d.vibration) === "danger" ||
        Math.abs(Number(d.tilt) || 0) > 10
    ) {
        alerts.push([
            "Getaran kuat",
            "Nilai getaran melewati ambang tinggi atau kemiringan melebihi 10°. Periksa kondisi sensor dan lokasi."
        ]);
    } else if (
        vibrationLevel(d.vibration) === "warn" ||
        Math.abs(Number(d.tilt) || 0) > 5
    ) {
        alerts.push([
            "Pantau getaran",
            "Ada getaran yang perlu dipantau, tetapi belum masuk tingkat darurat."
        ]);
    }

    Object.entries(sensorMeta).forEach(([key, meta]) => {
        if (d[key] === null || d[key] === undefined || d[key] === "") {
            alerts.push([`Sensor ${meta[0]} tidak tersedia`, `Tidak ada nilai ${meta[0].toLowerCase()} pada data terakhir. Ini berbeda dari nilai berbahaya; periksa kabel, daya, dan komunikasi sensor.`]);
        }
    });

    document.getElementById("alertBox").innerHTML = alerts.length ?
        alerts.map(a => `
            <div class="alert">
                <b>⚠ ${a[0]}</b>
                <p>${a[1]}</p>
            </div>
        `).join("") :
        `<div class="alert">
            <b>✓ Tidak ada peringatan</b>
            <p>Data sensor belum melewati batas peringatan.</p>
        </div>`;
}

async function renderForecast() {
    const host = document.getElementById("forecastCards");
    const hourly = document.getElementById("forecastHourly");
    if (!host || !hourly) return;
    const selected = devices.find(d => d.id === activeDevice) || {};
    const place = document.getElementById("forecastPlace");
    const nowLabel = document.getElementById("forecastNow");
    const sourceStatus = document.getElementById("forecastSourceStatus");
    const updated = document.getElementById("forecastUpdated");
    if (place) place.textContent = selected.location || "Lokasi AWS belum diatur";
    if (nowLabel) nowLabel.textContent = "Waktu lokal: " + new Date().toLocaleString("id-ID", { dateStyle: "full", timeStyle: "short" });
    host.innerHTML = '<article class="panel"><b>Memuat prakiraan…</b><p class="muted">Menghubungi sumber meteorologi.</p></article>';
    hourly.innerHTML = "";
    try {
        const forecast = await api("/api/forecast?device=" + encodeURIComponent(activeDevice));
        const c = forecast.current || {};
        const num = (v, unit, digits=1) => v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toFixed(digits)}${unit}`;
        const cards = [
            ["Kondisi saat ini", forecast.currentLabel || "—", "Prakiraan meteorologi · Open-Meteo"],
            ["Suhu udara", num(c.temperature_2m, " °C"), "Nilai meteorologi saat ini"],
            ["Kelembapan udara", num(c.relative_humidity_2m, "%", 0), "Nilai meteorologi saat ini"],
            ["Peluang hujan", (() => { const h=forecast.hourly.find(x=>new Date(x.time)>=new Date() && x.precipitationProbability!==null); return h ? num(h.precipitationProbability,"%",0) : "—"; })(), "Jam mendatang terdekat; tidak tersedia jika sumber tidak menyediakan"],
            ["Curah hujan", num(c.precipitation, " mm"), "Presipitasi saat ini"],
            ["Kecepatan angin", num(c.wind_speed_10m, " km/jam"), "Arah angin: " + (c.wind_direction_10m == null ? "—" : `${Math.round(c.wind_direction_10m)}°`)]
        ];
        host.innerHTML = cards.map(c => `<article class="sensor-card forecast-card"><label>${esc(c[0])}</label><strong>${esc(c[1])}</strong><p>${esc(c[2])}</p></article>`).join("");
        const nextHours = forecast.hourly.filter(h => new Date(h.time).getTime() >= Date.now()).slice(0, 12);
        hourly.innerHTML = nextHours.length ? nextHours.map((h, i) => `<article class="hour-card"><span>${i===0?"Jam ini":new Date(h.time).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})}</span><div class="hour-icon">${h.weatherCode != null && [0,1,2].includes(Number(h.weatherCode))?"🌤️":h.weatherCode != null && Number(h.weatherCode)>=95?"⛈️":h.weatherCode != null && Number(h.weatherCode)>=51?"🌧️":h.weatherCode == null?"❔":"☁️"}</div><b>${esc(num(h.temperature,"°"))}</b><small>${esc(h.label || "—")}</small><small>Peluang hujan ${esc(num(h.precipitationProbability,"%",0))}</small></article>`).join("") : '<article class="panel">Data prakiraan per jam tidak tersedia.</article>';
        if (sourceStatus) sourceStatus.textContent = `Sumber: ${forecast.source} · lokasi ${Number(forecast.latitude).toFixed(3)}, ${Number(forecast.longitude).toFixed(3)} · data eksternal, bukan pengukuran sensor`;
        if (updated) updated.textContent = `Respons diterima: ${new Date(forecast.fetchedAt).toLocaleString("id-ID")} · cache dapat digunakan hingga 10 menit.`;
        const icon = document.querySelector(".forecast-illustration");
        if (icon) icon.textContent = c.weather_code == null ? "❔" : [0,1,2].includes(Number(c.weather_code)) ? "🌤️" : Number(c.weather_code)>=95 ? "⛈️" : Number(c.weather_code)>=51 ? "🌧️" : "☁️";
    } catch (error) {
        host.innerHTML = `<article class="panel"><b>Prakiraan eksternal tidak tersedia</b><p class="muted">${esc(error.message || "Layanan meteorologi gagal diakses.")}</p><p class="muted">Coba segarkan nanti. Tidak ditampilkan estimasi hujan buatan dari rata-rata sensor.</p></article>`;
        hourly.innerHTML = '<article class="panel"><b>Prakiraan per jam tidak tersedia</b><p class="muted">Periksa koneksi server dan konfigurasi koordinat AWS.</p></article>';
        if (sourceStatus) sourceStatus.textContent = "Status sumber: tidak dapat diakses";
        if (updated) updated.textContent = "Pembaruan terakhir: gagal mengambil data eksternal.";
    }
    if (window.lucide) lucide.createIcons();
}

function downloadCsv(rows, filename) {
    const keys = ["timestamp", "deviceId", "temperature", "humidity", "soil", "water", "rain", "wind", "tilt", "vibration"];
    const quote = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [keys.join(","), ...rows.map(r => keys.map(k => quote(k === "deviceId" ? activeDevice : r[k])).join(","))];
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderHistoryChart() {
    const sensor = document.getElementById("chartSensor");
    const period = document.getElementById("chartRange");
    const canvas = document.getElementById("historyChart");
    if (!sensor || !canvas || typeof Chart === "undefined") return;
    const key = sensor.value;
    const hours = Number(period && period.value) || 24;
    const cutoff = Date.now() - hours * 60 * 60 * 1000;
    const rows = historyData.filter(d => {
        const time = new Date(d.timestamp).getTime();
        const value = d[key] === null || d[key] === undefined || d[key] === "" ? NaN : Number(d[key]);
        return Number.isFinite(time) && time >= cutoff && Number.isFinite(value);
    }).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    const meta = sensorMeta[key] || [key, "", "", ""];
    const values = rows.map(d => Number(d[key]));
    const unit = meta[1] === "status" ? "" : meta[1];
    const summary = document.getElementById("chartSummary");
    const status = document.getElementById("chartStatus");
    if (status) status.textContent = values.length
        ? `${values.length} titik data · ${meta[0]} · rentang ${hours === 168 ? "7 hari" : `${hours} jam`}`
        : `Tidak ada data valid untuk ${meta[0]} pada rentang waktu ini.`;
    if (summary) {
        if (!values.length) summary.innerHTML = `<div class="summary-chip"><span>Jumlah data</span><b>0</b></div><div class="summary-chip"><span>Min / Maks / Rata-rata</span><b>—</b></div>`;
        else {
            const min = Math.min(...values), max = Math.max(...values);
            const avg = values.reduce((a, b) => a + b, 0) / values.length;
            summary.innerHTML = [
                ["Jumlah data", values.length],
                ["Minimum", `${min.toFixed(1)} ${esc(unit)}`],
                ["Maksimum", `${max.toFixed(1)} ${esc(unit)}`],
                ["Rata-rata", `${avg.toFixed(1)} ${esc(unit)}`]
            ].map(([label, value]) => `<div class="summary-chip"><span>${label}</span><b>${value}</b></div>`).join("");
        }
    }
    if (historyChart) historyChart.destroy();
    if (!values.length) { historyChart = null; canvas.style.display = "none"; return; }
    canvas.style.display = "block";
    historyChart = new Chart(canvas, {
        type: "line",
        data: {
            labels: rows.map(d => new Date(d.timestamp).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })),
            datasets: [{
                label: `${meta[0]} (${unit})`,
                data: values,
                borderColor: "#3b82f6",
                backgroundColor: "rgba(59,130,246,.12)",
                fill: true,
                tension: 0.25,
                borderWidth: 2,
                pointRadius: rows.length > 100 ? 0 : 2,
                pointHoverRadius: 5,
                spanGaps: false
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            normalized: true,
            animation: { duration: 180 },
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { display: true, labels: { usePointStyle: true, boxWidth: 8 } },
                tooltip: { callbacks: { label: ctx => `${meta[0]}: ${Number(ctx.parsed.y).toFixed(2)} ${unit}`, title: items => items.length ? new Date(rows[items[0].dataIndex].timestamp).toLocaleString("id-ID") : "" } }
            },
            scales: {
                x: { grid: { display: false }, title: { display: true, text: "Waktu" }, ticks: { maxTicksLimit: 8, maxRotation: 0 } },
                y: { title: { display: true, text: unit ? `${meta[0]} (${unit})` : meta[0] }, grid: { color: "rgba(148,163,184,.18)" } }
            }
        }
    });
}

function renderMiniChart() {
    const rows = historyData.slice(-24);

    const labels = rows.map(d =>
        new Date(d.timestamp).toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit"
        })
    );

    if (miniChart) miniChart.destroy();

    miniChart = new Chart(document.getElementById("miniChart"), {
        type: "line",
        data: {
            labels,
            datasets: [{
                label: "Suhu",
                data: rows.map(d => d.temperature),
                tension: 0.3,
                borderWidth: 2,
                pointRadius: 1
            }]
        },
        options: {
            plugins: {
                legend: { display: false }
            },
            responsive: true
        }
    });
}

function renderMap() {
    const d = devices.find(x => x.id === activeDevice);
    if (!d) return;
    let lat = Number(d.lat),
        lng = Number(d.lng);
    // Warga hanya melihat titik perkiraan; operator berwenang melihat koordinat rinci.
    if (!isOperator && Number.isFinite(lat) && Number.isFinite(lng)) {
        lat = Math.round(lat * 100) / 100;
        lng = Math.round(lng * 100) / 100;
    }
    const validCoordinates = Number.isFinite(lat) && Number.isFinite(lng) &&
        Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
    if (!validCoordinates) {
        const mapStatus = document.getElementById("mapStatus");
        if (mapStatus) mapStatus.textContent = "Lokasi belum ditemukan. Operator perlu mengatur kecamatan AWS.";
        return;
    }

    if (!map) {
        map = L.map("mapView").setView([lat, lng], 13);

        L.tileLayer(
            "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors" }
        ).addTo(map);
    }

    map.setView([lat, lng], 13);

    if (marker) marker.remove();

    marker = L.marker([lat, lng])
        .addTo(map)
        .bindPopup(`<b>${esc(d.name)}</b><br>${esc(d.location)}`)
        .openPopup();
}

function setOperator(v) {
    isOperator = v;

    document.body.classList.toggle("operator-mode", v);
    document.getElementById("roleBadge").textContent = v ? "OPERATOR" : "WARGA";
    document.getElementById("roleText").textContent =
        v ? "Akses teknis aktif" : "Mode informasi publik";
    document.getElementById("mobileRole").textContent = v ? "Operator" : "Warga";
    document.getElementById("logoutBtn").hidden = !v;
    document.getElementById("operatorBtn").hidden = v;
}

async function checkAuth() {
    const m = await api("/api/me");
    setOperator(m.loggedIn);
}

function showPage(id, updateHash = true) {
    const page = document.getElementById(id);
    const link = document.querySelector(`nav a[data-page="${id}"]`);

    if (!page || !link) return;

    document.querySelectorAll(".page").forEach(p =>
        p.classList.remove("active-page")
    );

    document.querySelectorAll("nav a[data-page]").forEach(a =>
        a.classList.remove("active")
    );

    page.classList.add("active-page");
    link.classList.add("active");

    const title = link.querySelector("span");

    if (title) {
        document.getElementById("pageTitle").textContent = title.textContent;
    }

    const sidebar = document.getElementById("sidebar");

    if (sidebar) sidebar.classList.remove("open");

    if (updateHash) {
        history.replaceState(null, "", "#" + id);
    }

    if (id === "devices" && isOperator) renderOperatorDevices();

    if (id === "map" && map) {
        setTimeout(() => map.invalidateSize(), 150);
    }
}

function setupNav() {
    document.querySelectorAll("nav a[data-page]").forEach(a => {
        a.addEventListener("click", e => {
            e.preventDefault();

            const id = a.dataset.page;

            if (["devices", "backup"].includes(id) && !isOperator) {
                appNotice("Menu Kelola Device dan Backup Data hanya tersedia untuk operator/admin. Silakan login operator terlebih dahulu untuk melanjutkan.", { title: "Akses khusus operator", icon: "🔒", okText: "Mengerti" });
                return;
            }

            showPage(id);
        });
    });

    window.addEventListener("hashchange", () => {
        const id = location.hash.replace("#", "") || "dashboard";

        if (["devices", "backup"].includes(id) && !isOperator) {
            showPage("dashboard", false);
            appNotice("Menu teknis hanya dapat dibuka oleh operator/admin. Kamu tetap berada di mode warga.", { title: "Akses dibatasi", icon: "🔒", okText: "Kembali ke Dashboard" });
            return;
        }

        showPage(id, false);
    });

    const initial = location.hash.replace("#", "") || "dashboard";

    if (["devices", "backup"].includes(initial) && !isOperator) {
        showPage("dashboard", false);
        appNotice("Menu teknis hanya dapat dibuka oleh operator/admin. Silakan login operator jika kamu memiliki akses.", { title: "Akses dibatasi", icon: "🔒", okText: "Mengerti" });
    } else {
        showPage(initial, false);
    }
}

async function renderOperatorDevices() {
    const ds = await api("/api/operator/devices");

    document.getElementById("deviceList").innerHTML = ds.map(d => `
        <div class="device-row">
            <div class="sensor-icon"><i data-lucide="cpu"></i></div>
            <div class="grow">
                <h3>${esc(d.name)} <small>${esc(d.id)}</small></h3>
                <p>${esc(d.location)} • topic teknis: ${esc(d.topic)}</p>
            </div>
            <button onclick="deleteDevice('${esc(d.id)}')">Hapus</button>
        </div>
    `).join("");

    lucide.createIcons();
}

async function deleteDevice(id) {
    if (!(await appConfirm("Hapus perangkat " + id + "? Data perangkat akan dihapus dari daftar AWS.", { title: "Hapus perangkat?", okText: "Hapus perangkat", danger: true }))) return;

    await api("/api/operator/devices/" + encodeURIComponent(id), {
        method: "DELETE"
    });

    await loadDevices();

    if (isOperator) renderOperatorDevices();
}

document.getElementById("deviceSelect").addEventListener("change", e => {
    activeDevice = e.target.value;
    localStorage.setItem("awsMonitorActiveDevice", activeDevice);
    const url = new URL(location.href);
    url.searchParams.set("device", activeDevice);
    history.replaceState(null, "", url);
    refreshData();
});

document.getElementById("chartSensor").addEventListener("change", renderHistoryChart);
document.getElementById("chartRange")?.addEventListener("change", renderHistoryChart);
document.getElementById("refreshChart")?.addEventListener("click", async () => { try { historyData = await api("/api/history?device=" + encodeURIComponent(activeDevice)); renderHistory(); renderHistoryChart(); renderMiniChart(); } catch (e) { const status=document.getElementById("chartStatus"); if(status) status.textContent="Gagal menyegarkan data: " + (e.message || "kesalahan jaringan"); } });

document.getElementById("operatorBtn").onclick = () => {
    const isLiveServer =
        location.port === "5500" ||
        location.port === "5501";

    if (isLiveServer) {
        window.location.href = "http://localhost:3000/loginpage.html";
    } else {
        window.location.href = "/loginpage.html";
    }
};

document.getElementById("logoutBtn").onclick = async() => {
    await api("/api/logout", { method: "POST" });
    setOperator(false);
    location.hash = "#dashboard";
    location.reload();
};

document.getElementById("menuBtn").onclick = () => {
    document.getElementById("sidebar").classList.toggle("open");
};

document.getElementById("closeModal").onclick = () => {
    document.getElementById("modal").classList.remove("show");
};

document.getElementById("addDeviceBtn").onclick = () => {
    document.getElementById("modal").classList.add("show");
};

document.getElementById("deviceForm").onsubmit = async e => {
    e.preventDefault();

    const submit = e.target.querySelector("button.primary");
    if (submit) {
        submit.disabled = true;
        submit.textContent = "Mencari lokasi...";
    }
    try {
        const locationName = document.getElementById("fLocation").value.trim();
        const coords = await locateKecamatan(locationName);
        await api("/api/operator/devices", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                id: document.getElementById("fId").value.trim(),
                name: document.getElementById("fName").value.trim(),
                location: locationName,
                lat: coords.lat,
                lng: coords.lng,
                topic: document.getElementById("fTopic").value.trim()
            })
        });
        document.getElementById("modal").classList.remove("show");
        e.target.reset();
        await loadDevices();
        await renderOperatorDevices();
    } catch (err) {
        alert(err.message);
    } finally {
        if (submit) {
            submit.disabled = false;
            submit.textContent = "Simpan Device";
        }
    }
};

document.getElementById("downloadBackup").onclick = async() => {
    const d = await api("/api/operator/backup");
    const blob = new Blob([JSON.stringify(d, null, 2)], {
        type: "application/json"
    });

    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "aws-backup-7-hari.json";
    a.click();
};

document.getElementById("exportCsv") ?.addEventListener("click", () => {
    downloadCsv(historyData || [], `aws-${activeDevice}-riwayat.csv`);
});

document.getElementById("exportPdf") ?.addEventListener("click", () => {
    window.print();
});

document.getElementById("downloadCsv") ?.addEventListener("click", async() => {
    try {
        const d = await api("/api/operator/backup");
        const rows = Array.isArray(d) ? d : (d.history || d.data || []);
        downloadCsv(rows, "aws-backup-7-hari.csv");
    } catch (e) {
        alert("CSV belum dapat dibuat: " + e.message);
    }
});

(async function init() {
    lucide.createIcons();
    setupNav();
    await checkAuth();
    await loadDevices();
    setInterval(refreshData, 30000);
})();