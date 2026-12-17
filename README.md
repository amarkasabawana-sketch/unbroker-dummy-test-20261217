# Nadia — dummy uji Unbroker Cloud

Aplikasi dummy kecil untuk menguji Unbroker Cloud sebagai calon server cadangan Nadia.
**Tanpa API key, tanpa audio pribadi, tanpa data Nadia.** Blitz tetap server utama.

## Isi
- `server.mjs` — HTTP `GET /health` + `GET /`, WebSocket echo/ping di `/ws`,
  log koneksi/putus/durasi/byte, ping server tiap 30 dtk, statistik tiap 5 mnt.
  Nol dependensi (WebSocket RFC6455 minimal), dengar di `0.0.0.0:$PORT`.
- `package.json` — `npm start` → `node server.mjs` (syarat preset Node.js Unbroker).
- `probe.mjs` — klien uji dari luar: tahan WS berjam-jam, ukur RTT, catat putus.

## Deploy (resmi Unbroker, plan Free)
Sumber: https://docs.unbroker.cloud/guides/deploy-nodejs dan https://unbroker.cloud/deploy
- Free: 1 proyek, maks 2 service, 3 deploy/hari UTC, 250m CPU + 256 MiB/service,
  tanpa metode pembayaran; repo harus **publik** (repo privat = Pro), tanpa Dockerfile.
- Langkah: buat repo GitHub publik berisi folder ini → di console Unbroker buat proyek →
  tambah service dari repo → branch `main` → preset **Node.js** → start command `npm start`
  (tanpa build command, tanpa variabel apa pun) → Deploy → buka URL service + `/health`.
- Alternatif CLI (setelah punya akun + API token):
  `ubctl apps services create <projectId> --name nadia-dummy --repo https://github.com/<user>/<repo> --framework node`
  lalu `ubctl apps deploy <serviceId> --wait`.

## Yang diukur
1. **WS tahan lama**: `node probe.mjs wss://<host>/ws 4 idle` — target 2–4 jam tanpa putus
   (changelog resmi: "WebSockets and streaming responses keep it awake").
2. **Beban mirip audio**: `node probe.mjs wss://<host>/ws 1 audio` — biner 3,2 KB/100 ms
   (~115 MiB/jam naik + echo turun); cek tidak putus dan meter outbound (jatah 10 GB/bln).
3. **Bangun dari tidur**: biarkan idle (tanpa koneksi) beberapa jam, lalu `GET /health`
   dan sambung WS pertama — catat berapa lama bangun dan apakah koneksi pertama gagal.
4. **Latensi**: RTT median dari probe (dari jaringan HP Chandra bila bisa).
5. **Meter**: CPU/RAM/outbound di console sesudah uji; log server menunjukkan durasi tiap koneksi.
6. **Idle berhari-hari**: apakah service tetap ada / bisa bangun lagi (Free tidur saat idle,
   bukan dihapus; versi lama pause 7 hari sudah diganti on-demand sleep).

Lulus = WS 2–4 jam tanpa putus, bangun dari tidur berhasil, RTT wajar, meter di dalam jatah.
Baru sesudah itu pertimbangkan API key asli — dan itu pun keputusan Chandra.
