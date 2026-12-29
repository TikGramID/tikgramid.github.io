# Deploy Proxy TikGram (Cloudflare Worker) — 3 menit, gratis — OPSIONAL

> **Catatan:** proxy ini SUDAH TIDAK WAJIB. Terverifikasi Des 2026, CDN
> Instagram & TikTok mengizinkan fetch langsung dari browser
> (`Access-Control-Allow-Origin: *`), sehingga tombol «Download» → menu
> «Save Video»/«Save Image» di iPhone sudah berfungsi tanpa backend.
>
> Deploy worker ini HANYA bila someday fetch langsung mulai diblokir CDN
> (gejala: tombol Download selalu gagal/muncul "media dibuka di tab").

## Langkah deploy (lewat browser, tanpa install apa pun)

1. Buka **https://dash.cloudflare.com** → daftar/login (gratis, tidak perlu kartu).
2. Menu kiri: **Workers & Pages** → **Create** → **Create Worker**.
3. Beri nama misal `tikgram-proxy` → klik **Deploy** (lewati langkah deploy cepat).
4. Klik **Edit Code** → hapus isi editor → tempel seluruh isi file
   **`worker.js`** di folder ini → klik **Deploy**.
5. salin URL worker kamu, bentuknya:
   `https://tikgram-proxy.<nama-akun-cloudflare>.workers.dev`
6. Buka file **`dl.js`** di root repo, baris paling atas blok KONFIGURASI:

   ```js
   const PROXY = "https://tikgram-proxy.<nama-akun-cloudflare>.workers.dev";
   ```

   (ganti `<nama-akun-cloudflare>` dengan subdomain-mu yang asli)
7. Upload `dl.js` yang sudah diubah ke GitHub (replace file lama).

Selesai. Sekarang di iPhone: ketuk **Download** → menu share muncul →
pilih **Save Video / Save Image** → langsung masuk ke Photos.

## Catatan

- Free plan Cloudflare Workers: **100.000 request/hari** — lebih dari cukup.
- Worker hanya meneruskan host media IG/TikTok (ada allow-list di `worker.js`)
  supaya tidak disalahgunakan sebagai open proxy.
- Jika nanti ada media dari host lain (mis. CDN baru TikTok), tambahkan
  suffix host-nya ke array `ALLOWED_HOST_SUFFIXES` di `worker.js`, lalu
  Deploy ulang.