AWS MONITOR — ROAD TO KSTI '26
==============================

Dashboard pemantauan stasiun cuaca otomatis (AWS) berbasis web. Perangkat
(ESP32) mengirim data sensor lewat MQTT, server Node.js menyimpan dan
menormalisasi data, lalu dashboard menampilkannya secara hampir real-time.


1. FITUR
--------
- Dashboard publik (mode warga): data terbaru, peta lokasi, grafik historis,
  prakiraan cuaca, status perangkat online/offline.
- Dashboard operator (login): kelola perangkat (tambah/hapus, atur topic MQTT
  dan koordinat), serta unduh backup data.
- Validasi kualitas data: nilai di luar rentang fisik ditandai dan tidak
  dipakai untuk analisis; payload asli tetap disimpan sebagai jejak audit.
- Pencegahan duplikasi: pesan identik diabaikan selama 10 menit.
- Prakiraan cuaca eksternal dari Open-Meteo lewat endpoint internal.
- Grafik historis: rentang 1 jam, 6 jam, 24 jam, dan 7 hari.
- Tampilan responsif untuk perangkat mobile.


2. TEKNOLOGI
------------
- Backend   : Node.js, Express 5, MQTT.js
- Frontend  : HTML, CSS, JavaScript (tanpa framework)
- Library   : Chart.js (grafik), Leaflet (peta), Lucide (ikon) — dimuat dari CDN
- Broker    : MQTT (EMQX)
- Penyimpanan: file JSON lokal (folder data/)


3. STRUKTUR PROYEK
------------------
server.js            Server Express, klien MQTT, API, autentikasi operator
index.html           Dashboard publik
script.js            Logika dashboard publik
style.css, mobile.css, mobile.js
                     Tampilan dan perilaku versi mobile
loginpage.html       Halaman login operator (login.js, login.css)
operator.html        Dashboard operator (operator.js, operator.css)
ui-notifications.js  Notifikasi UI
data/devices.json    Daftar perangkat dan topic MQTT
data/history.json    Histori data sensor (maks. 7 hari)
package.json         Dependensi dan skrip npm


4. MENJALANKAN
--------------
Prasyarat: Node.js (disarankan versi LTS terbaru) dan koneksi internet.

    npm install
    npm start

Server berjalan di http://localhost:3124 (ubah dengan variabel PORT).

Contoh dengan konfigurasi sendiri (Linux/macOS):

    PORT=3124 \
    MQTT_URL="mqtts://alamat-broker:8883" \
    MQTT_USERNAME="username-mqtt" \
    MQTT_PASSWORD="password-mqtt" \
    ADMIN_EMAIL="email-operator" \
    ADMIN_PASSWORD="password-operator-yang-kuat" \
    npm start

Di Windows (CMD), atur dengan "set NAMA=nilai" sebelum "npm start".


5. VARIABEL LINGKUNGAN
----------------------
PORT            Port server (default 3124)
MQTT_URL        URL broker MQTT, mis. mqtts://host:8883 atau mqtt://host:1883
MQTT_USERNAME   Username broker MQTT
MQTT_PASSWORD   Password broker MQTT
ADMIN_EMAIL     Email login operator
ADMIN_PASSWORD  Password login operator

Jangan menyimpan kredensial asli di dalam kode atau di repositori publik.
Atur lewat variabel lingkungan (atau file .env / konfigurasi PM2/systemd).


6. KONFIGURASI PERANGKAT DAN TOPIC MQTT
---------------------------------------
Server subscribe ke topic yang tercantum di data/devices.json. Topic yang
dipublish perangkat harus SAMA PERSIS dengan topic di file ini.

Contoh isi data/devices.json:

    [
      {
        "id": "AWS-SDA-001",
        "name": "AWS Sidoarjo 1",
        "location": "Kecamatan Sidoarjo, Sidoarjo",
        "publicLat": -7.4460408,
        "publicLng": 112.7178614,
        "exactLat": -7.4460408,
        "exactLng": 112.7178614,
        "topic": "aws/SDA-001/weather",
        "enabled": true
      }
    ]

Keterangan:
- publicLat/publicLng : koordinat yang ditampilkan ke publik dan dipakai untuk
                        prakiraan cuaca.
- exactLat/exactLng   : koordinat sebenarnya (tidak ditampilkan ke publik).
- enabled             : false = perangkat tidak di-subscribe.

Perangkat juga bisa ditambah atau dihapus lewat dashboard operator.
Jika data/devices.json belum ada, server membuat file dengan perangkat bawaan.


7. FORMAT PAYLOAD (JSON)
------------------------
Publish ke topic perangkat dalam format JSON:

    {
      "timestamp": "2026-10-25T12:00:00.000Z",
      "temperature": 29.4,
      "humidity": 78.2,
      "soil": 61,
      "water": 24.5,
      "rain": 2.4,
      "wind": 8.1,
      "tilt": 1.8,
      "vibration": false,
      "voltage": 3.9,
      "rssi": -67,
      "lux": 18000
    }

Field          Keterangan                         Satuan / rentang valid
-----          ----------                         ----------------------
timestamp      Waktu baca sensor (ISO 8601)       UTC
temperature    Suhu udara                         °C  (-50 s.d. 80)
humidity       Kelembapan udara                   %   (0 s.d. 100)
soil           Kelembapan tanah                   %   (0 s.d. 100)
water          Tinggi/level air                   cm  (0 s.d. 10000)
rain           Curah hujan                        mm  (0 s.d. 1000)
wind           Kecepatan angin                    km/jam (0 s.d. 300)
tilt           Sudut kemiringan                   derajat (-360 s.d. 360)
vibration      Getaran/gempa terdeteksi           true/false (angka/teks juga
                                                  dikenali)
voltage        Tegangan baterai                   V
rssi           Kekuatan sinyal                    dBm
lux            Intensitas cahaya (BH1750)         lux (0 s.d. 200000)

Catatan:
- Field yang belum tersedia boleh dihilangkan atau dikirim null.
- Nilai di luar rentang valid dijadikan null dan dicatat di qualityFlags.
- Jika timestamp hilang/tidak valid, server memakai waktu penerimaan dan
  menandainya pada timestampQuality.
- Koma desimal pada nilai string (mis. "29,4") otomatis dikonversi.
- Dari nilai lux, server memperkirakan kondisi langit (Cerah, Cenderung cerah,
  Berawan, Mendung, Gelap). Ini perkiraan, bukan prakiraan meteorologi.

Alias nama field yang juga dikenali:
  temperature : temp, temperature_c, tempC, suhu, suhu_udara, temperatureC
  humidity    : humidity_air, airHumidity, kelembapan, kelembapan_udara, rh
  soil        : soilMoisture, soil_moisture, soil_moisture_percent,
                soilHumidity, kelembapan_tanah
  water       : waterLevel, water_level, water_level_cm, level, tinggi_air,
                ketinggian_air
  rain        : rainfall, rain_mm, rainfall_mm, rainGauge, curah_hujan,
                curahHujan
  wind        : windSpeed, wind_speed, wind_speed_kmh, windSpeedKmh,
                kecepatan_angin, angin
  tilt        : angle, inclination, kemiringan, sudut
  vibration   : vibrationDetected, earthquake, gempa, getaran
  voltage     : batteryVoltage, battery_voltage, tegangan
  rssi        : signal, signalStrength
  lux         : light, lightLux, bh1750, illuminance
  timestamp   : datetime, dateTime, rtc, time, waktu

Pastikan satuan yang dikirim perangkat konsisten dengan yang dipakai dashboard.


8. CONTOH PUBLISH UNTUK UJI COBA
--------------------------------
Dengan mosquitto_pub (broker tanpa TLS):

    mosquitto_pub -h alamat-broker -p 1883 -t aws/SDA-001/weather \
      -m '{"temperature":29.4,"humidity":78.2,"soil":61,"water":24.5,"rain":2.4,"wind":8.1,"tilt":1.8,"vibration":false,"voltage":3.9,"rssi":-67}'

Untuk broker dengan TLS dan autentikasi, tambahkan opsi -u, -P, dan --cafile
(atau gunakan MQTTX / klien MQTT lain). Gunakan hanya perangkat dan broker yang
Anda kelola; jangan mengirim data palsu ke sistem pihak lain.


9. API
------
Publik:
  GET  /api/status              Status server, koneksi MQTT, jumlah perangkat
  GET  /api/devices             Daftar perangkat aktif (koordinat publik)
  GET  /api/latest?device=ID    Data terbaru perangkat
  GET  /api/history?device=ID   Histori 7 hari terakhir
  GET  /api/forecast?device=ID  Prakiraan cuaca (Open-Meteo, cache maks. 10 menit)
  GET  /api/me                  Status login
  POST /api/login               Login operator
  POST /api/logout              Logout

Operator (wajib login):
  GET    /api/operator/devices       Daftar semua perangkat
  POST   /api/operator/devices       Tambah/ubah perangkat
  DELETE /api/operator/devices/:id   Hapus perangkat
  GET    /api/operator/backup        Unduh backup perangkat dan histori (JSON)

Sesi operator memakai cookie HttpOnly dan berlaku 8 jam.
File internal (server.js, package.json, data/, node_modules/) diblokir dari
akses browser.


10. ALUR DATA
-------------
1. Perangkat membaca sensor.
2. Perangkat mengirim payload JSON ke topic MQTT miliknya.
3. server.js menerima pesan, menormalisasi nama field, memvalidasi nilai, dan
   membuang duplikat.
4. Data terbaru disimpan di memori, histori ditulis ke data/history.json
   (retensi 7 hari).
5. Dashboard mengambil data lewat API dan menyegarkan tampilan setiap 30 detik.
6. Perangkat dianggap offline bila tidak ada data baru selama 15 menit.


11. DEPLOY KE VPS (UBUNTU)
--------------------------
Garis besar:
1. Pasang Node.js LTS, salin proyek ke server, jalankan "npm install".
2. Atur variabel lingkungan (bagian 5), terutama kredensial MQTT dan operator.
3. Jalankan dengan process manager (PM2 atau systemd) agar otomatis hidup
   kembali.
4. Pasang reverse proxy (Nginx) ke port 3124 dan aktifkan HTTPS (Let's Encrypt).
   Server sudah memakai "trust proxy", sehingga cocok di belakang Nginx.
5. Pastikan folder data/ dapat ditulis oleh user yang menjalankan aplikasi dan
   lakukan backup berkala (endpoint backup atau salin folder data/).


12. TROUBLESHOOTING
-------------------
- Dashboard kosong / tidak ada data:
  cek /api/status (mqttConnected harus true), kredensial dan URL broker, serta
  apakah topic publish sama persis dengan topic di devices.json.
- Perangkat tampak offline:
  pastikan perangkat publish berkala (kurang dari 15 menit sekali) dan payload
  berupa JSON yang valid.
- Nilai sensor kosong ("--"):
  periksa nama field (lihat alias) dan pastikan nilainya angka atau null.
- Nilai salah skala atau jadi null:
  periksa satuan dan kalibrasi sensor terhadap rentang valid di bagian 7.
- Prakiraan cuaca tidak muncul:
  server perlu akses internet ke Open-Meteo; dashboard tidak membuat angka
  pengganti bila sumber gagal.
- Tidak bisa login operator:
  pastikan ADMIN_EMAIL dan ADMIN_PASSWORD sudah diatur.


13. KEAMANAN
------------
- Ganti semua kredensial bawaan dan atur lewat variabel lingkungan.
- Gunakan broker MQTT dengan autentikasi dan TLS untuk data penting.
- Gunakan HTTPS saat di-deploy agar cookie sesi operator terlindungi.
- Jangan membagikan file backup atau folder data/ ke publik.


14. SUMBER DATA DAN LISENSI
---------------------------
Prakiraan cuaca: Open-Meteo (https://open-meteo.com/).
Proyek bersifat privat (private: true pada package.json).
