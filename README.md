# WalkieLoka 📻

Prototype aplikasi **walkie-talkie + live location** untuk Android & iOS, dibuat dengan Expo (React Native).

## Fitur
- **Push-to-talk**: tahan tombol oranye untuk bicara (maks. 30 detik), lepas untuk mengirim. Semua anggota channel langsung mendengar suaranya.
- **Live location**: posisi setiap anggota tampil di peta (OpenStreetMap, tanpa API key) dan diperbarui tiap ±5 detik.
- **Channel dengan kode**: siapa pun yang memasukkan kode channel yang sama masuk ke grup yang sama.

## Cara kerja (singkat)
Backend memakai **Supabase Realtime** (gratis), tanpa login dan tanpa tabel database:
- *Presence* → daftar anggota online + lokasi terakhir mereka.
- *Broadcast* → pesan suara pendek (audio AAC kecil) dikirim ke anggota lain dan diputar otomatis.

## Menyiapkan Supabase (sekali saja, ±3 menit)
1. Daftar gratis di https://supabase.com lalu klik **New project**.
2. Setelah project jadi, buka **Project Settings → API**.
3. Salin **Project URL** dan **Publishable key** (`sb_publishable_...`, atau anon key lama).
4. Di folder proyek ini, salin `.env.example` menjadi `.env`, lalu isi:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
   ```

## Mencoba di HP (Expo Go)
Butuh komputer dengan [Node.js](https://nodejs.org) (versi 20 ke atas).
1. Install aplikasi **Expo Go** di HP (Play Store / App Store).
2. Di komputer:
   ```bash
   npm install
   npx expo start --tunnel
   ```
3. Scan QR code yang muncul:
   - Android: scan dari dalam aplikasi Expo Go.
   - iPhone: scan dengan aplikasi Kamera.
4. Isi nama dan kode channel (misal `tim-lapangan`). Lakukan hal yang sama di HP kedua dengan kode channel yang sama, lalu coba tahan tombol untuk bicara.

## Membuat APK Android (tanpa Expo Go)
Butuh akun Expo gratis (https://expo.dev).
```bash
npx expo login
npx eas-cli@latest init
npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value https://xxxx.supabase.co --visibility plaintext
npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value sb_publishable_... --visibility plaintext
npx eas-cli@latest build -p android --profile preview
```
Setelah selesai (±10–20 menit), EAS memberi link untuk mengunduh file `.apk` yang bisa dibagikan ke teman.

## Keterbatasan prototype
- Suara dikirim per pesan (rekam → kirim → diputar), bukan streaming langsung seperti telepon. Jeda ±1 detik.
- Suara & lokasi tetap jalan saat layar mati / aplikasi di background (Android menampilkan notifikasi "WalkieLoka aktif"), tapi berhenti jika aplikasi ditutup paksa (di-swipe).
- Belum ada login; siapa pun yang tahu kode channel bisa ikut.

## Langkah berikutnya (versi produksi)
- Suara streaming real-time (WebRTC / LiveKit) dan tetap aktif di background.
- Login & channel privat, riwayat pesan suara.
- Build ke Play Store / App Store dengan EAS Build.
