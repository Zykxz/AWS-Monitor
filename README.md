AWS Monitor — MQTT Topic & Payload
Dokumentasi ini menjelaskan topic MQTT dan format payload yang diterima oleh proyek AWS Monitor.


1. MQTT Broker
Konfigurasi default pada server.js:
mqtt://broker.emqx.io:1883
Broker tersebut bersifat publik. Untuk penggunaan nyata atau data penting, gunakan broker pribadi/terautentikasi dan TLS bila tersedia.


2. Topic MQTT
Server berlangganan (subscribe) ke topic yang tercantum pada data/devices.json. Topic harus sama persis dengan topic yang dipakai perangkat saat publish.

Topic yang tercantum pada konfigurasi proyek saat README ini dibuat:
Device ID	Topic MQTT
AWS-SDA-002	aws/SDA-002/weather
AWS-SDA-001	aws/SDA-001/weather

Topic bawaan yang didefinisikan sebagai fallback di server.js juga mencakup:
- aws/SDA-001/weather
- aws/NGW-001/weather
Penting: data/devices.json yang sudah ada biasanya menjadi konfigurasi aktif. Jika menambah perangkat, atur id dan topic melalui panel operator atau file konfigurasi tersebut, lalu publish ke topic yang sesuai.
3. Payload JSON
Publish data sebagai JSON. Contoh payload lengkap:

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
  "rssi": -67
}

Arti field
Field	Tipe	Keterangan	Contoh satuan
timestamp	string	Waktu pembacaan sensor; ISO 8601 disarankan	UTC
temperature	number	Suhu udara	°C
humidity	number	Kelembapan udara	%
soil	number	Kelembapan tanah	% atau skala sensor yang digunakan
water	number	Tinggi/level air	cm atau skala sensor
rain	number	Curah hujan	mm atau skala sensor
wind	number	Kecepatan angin	km/jam atau skala sensor
tilt	number	Sudut kemiringan	derajat
vibration	boolean/number/string	Indikator getaran; true berarti terdeteksi	—
voltage	number	Tegangan baterai/perangkat	V
rssi	number	Kekuatan sinyal	dBm, jika sumber sensor memakai satuan ini

Field yang belum tersedia boleh dihilangkan atau dikirim sebagai null. Server juga mengenali beberapa alias nama field, misalnya temp, suhu, rh, soilMoisture, waterLevel, rainfall, windSpeed, angle, gempa, dan tegangan.

Catatan: pastikan satuan yang dikirim perangkat konsisten dengan satuan yang dipakai dashboard. Angka contoh di atas hanya contoh format, bukan pembacaan sensor nyata.



4. Contoh Publish dari Windows CMD
Jika MQTTX atau MQTT CLI sudah tersedia, gunakan tool tersebut untuk publish payload JSON. Dengan MQTT CLI yang menyediakan perintah mqtt_pub, contoh berikut dapat digunakan dari folder proyek:
echo {"timestamp":"2026-10-25T12:00:00.000Z","temperature":29.4,"humidity":78.2,"soil":61,"water":24.5,"rain":2.4,"wind":8.1,"tilt":1.8,"vibration":false,"voltage":3.9,"rssi":-67} > payload.json
mqtt_pub -h broker.emqx.io -p 1883 -t aws/SDA-001/weather -m @payload.json
Sintaks opsi dapat berbeda menurut versi/alat MQTT CLI. Jika perintah mqtt_pub tidak dikenali, gunakan MQTTX atau klien MQTT yang sudah terpasang dan masukkan broker, topic, serta payload JSON yang sama.

Contoh untuk device kedua, ganti topic menjadi:
aws/SDA-002/weather


5. Menjalankan Dashboard
Dari folder proyek:
npm install
npm start
Server akan memakai broker default di atas, kecuali variabel lingkungan MQTT_URL diatur. Pastikan port aplikasi tidak sedang digunakan aplikasi lain.



6. Alur Data
1. Perangkat membaca sensor.
2. Perangkat mengirim payload JSON ke topic MQTT yang sesuai.
3. server.js menerima pesan dari topic yang sudah di-subscribe.
4. Server menormalisasi nama field, menyimpan data terbaru dan histori.
5. Dashboard menampilkan data yang diterima.



7. Troubleshooting
- Dashboard tidak menerima data: periksa status MQTT, koneksi internet, broker, dan apakah topic publish sama persis dengan topic pada konfigurasi perangkat.
- Perangkat terlihat offline: pastikan pesan benar-benar dipublish secara berkala dan payload JSON valid.
- Nilai sensor --/kosong: periksa nama field dan pastikan nilainya angka atau null.
- Nilai salah skala: samakan satuan dan kalibrasi sensor dengan satuan yang dipakai dashboard.
- Uji coba: gunakan perangkat dan broker yang memang Anda kelola. Jangan mengirim data palsu ke sistem pemantauan pihak lain.
7. Prakiraan meteorologi dan kualitas data
Prakiraan eksternal diambil oleh backend dari API Open-Meteo berdasarkan koordinat `publicLat`/`publicLng` pada `data/devices.json`. Endpoint internalnya adalah `/api/forecast?device=AWS-SDA-001`. Respons sukses menyertakan sumber, waktu pengambilan, kondisi saat ini, prakiraan per jam, dan prakiraan harian. Respons disimpan dalam cache selama maksimum 10 menit; jika sumber eksternal gagal, endpoint mengembalikan status gagal dan dashboard tidak membuat angka prakiraan pengganti. Data eksternal memerlukan koneksi internet dari server. Informasi API: https://open-meteo.com/.

Data MQTT yang timestamp-nya tidak valid diberi waktu penerimaan server dan ditandai pada `timestampQuality`. Nilai di luar rentang validasi konservatif ditandai dalam `qualityFlags` dan tidak digunakan sebagai nilai analisis; `rawPayload` tetap disimpan sebagai jejak audit. Pesan sensor yang identik dengan fingerprint sama diabaikan selama 10 menit untuk mengurangi duplikasi akibat reconnect. Tinjau batas validasi di `server.js` jika spesifikasi sensor berbeda (khususnya kelembapan tanah dan level air).

Menu Grafik menyediakan rentang 1 jam, 6 jam, 24 jam, dan 7 hari, ringkasan jumlah/minimum/maksimum/rata-rata, tooltip timestamp, serta tombol segarkan. Grafik menggunakan histori backend yang sudah tersedia; data yang tidak ada tidak diisi dengan nilai sintetis.


## Catatan versi gabungan

Versi ini menggabungkan fondasi backend yang lebih lengkap (validasi kualitas payload, penanganan timestamp, pencegahan duplikasi MQTT, serta endpoint prakiraan `/api/forecast`) dengan penyempurnaan grafik historis (filter nilai numerik yang lebih aman, ringkasan statistik, status data kosong, dan tooltip waktu pengukuran).

- Port server: `3124`
- Prakiraan eksternal: Open-Meteo melalui endpoint internal `/api/forecast`
- Grafik historis: periode 1 jam, 6 jam, 24 jam, dan 7 hari
- Data historis: disimpan lokal sesuai kebijakan retensi aplikasi

Jalankan `npm install` jika dependensi belum tersedia, lalu `npm start`.
