# PHASE 1 — SECURITY & DATABASE FOUNDATION
## SYNERIX FTTH

Berdasarkan hasil Phase 0 yang telah ditinjau dan disetujui, kerjakan Phase 1.

**Tujuan:** Memperbaiki fondasi keamanan, database, API, dan integritas data sebelum implementasi multi-user secara penuh.

## 1. PRASYARAT

Sebelum coding:

1. Baca laporan Phase 0.
2. Gunakan daftar temuan yang telah disetujui.
3. Periksa ulang file yang akan diubah.
4. Periksa status Git.
5. Identifikasi dependency dan risiko regresi.
6. Buat urutan implementasi.
7. Jangan memperluas scope tanpa persetujuan.

## 2. AUTHENTICATION DAN SESSION SECURITY

Perbaiki:

- Validasi session di server.
- Session expiration.
- Session revocation.
- Cookie flags.
- Token generation.
- Token storage.
- Secret management.

Ketentuan:

- Gunakan token aplikasi yang kuat.
- Simpan hash token, bukan token plaintext.
- Gunakan secret server-side yang kuat.
- Jangan fallback ke anon key atau string hardcoded.
- Jangan mempercayai keberadaan cookie sebagai bukti session valid.
- Jangan mengirim informasi session sensitif ke browser.

Periksa kompatibilitas dengan autentikasi yang sudah ada. Jangan mengganti sistem secara menyeluruh sebelum desain transisi disetujui.

## 3. OTP, CAPTCHA, DAN RATE LIMITING

- Hapus hardcoded master OTP.
- Pastikan OTP diverifikasi di server.
- Tambahkan masa berlaku dan batas percobaan.
- Perbaiki CAPTCHA agar tidak mempercayai jawaban dari client.
- Perbaiki rate limiting agar tetap bekerja pada lingkungan multi-instance/serverless.
- Pastikan response API dan frontend memiliki format yang konsisten.

## 4. API SECURITY

Audit dan perbaiki seluruh endpoint sensitif.

Setiap endpoint harus memiliki:

- Authentication.
- Authorization.
- Input validation.
- Ownership validation.
- Error handling.
- Response yang konsisten.

Pastikan endpoint administratif tidak dapat dipanggil oleh pengguna biasa.

Jangan hanya mengandalkan middleware yang memeriksa keberadaan cookie.

## 5. SUPABASE RLS

Perbaiki kebijakan RLS berdasarkan kategori data:

### Data privat
Hanya dapat diakses pemilik dan administrator yang memiliki permission.

### Data bersama
Dapat diakses pengguna yang memiliki permission terhadap resource tersebut.

### Data administratif
Hanya dapat diakses role yang berwenang.

Ketentuan:

- Hapus policy terbuka yang tidak sesuai kebutuhan.
- Pastikan operasi SELECT, INSERT, UPDATE, DELETE memiliki kebijakan masing-masing.
- Validasi ownership.
- Uji dengan beberapa akun.
- Jangan menganggap filter frontend sudah cukup.

Perhatikan tabel session, audit log, laporan, Work Logs, dan tabel operasional lain.

## 6. DATABASE MIGRATION

Perbaiki ketidaksesuaian schema yang ditemukan pada Phase 0.

Pastikan:

- Semua tabel memiliki struktur yang sesuai.
- Nama kolom konsisten dengan API.
- Foreign key benar.
- Index sesuai kebutuhan.
- Unique constraint tersedia.
- Migration dapat dijalankan.
- Tidak ada migration yang merusak data lama.
- RLS diterapkan secara benar.

Jangan melakukan reset database production.

Jika perubahan memerlukan migrasi data, buat strategi migrasi yang aman.

## 7. EXTERNAL REQUEST SECURITY

Perbaiki risiko pada scraper dan integrasi eksternal:

- Jangan menonaktifkan TLS verification.
- Batasi URL dan hostname.
- Cegah SSRF.
- Validasi redirect.
- Jangan meneruskan cookie ke host yang berbeda.
- Gunakan timeout.
- Batasi ukuran response.
- Validasi content type.

Pastikan konfigurasi scraper tidak dapat digunakan untuk mengakses jaringan internal secara tidak sah.

## 8. STORAGE SECURITY

Periksa bucket dokumentasi pekerjaan.

Pastikan:

- Foto privat.
- Akses berdasarkan authorization.
- Signed URL memiliki masa berlaku.
- Upload dibatasi ukuran dan MIME type.
- Nama file aman.
- Pengguna tidak dapat mengakses foto laporan milik orang lain tanpa permission.

## 9. AUDIT LOGGING

Pastikan aktivitas kritis tercatat.

Perbaiki mekanisme yang menelan error tanpa memberikan informasi yang dapat ditindaklanjuti.

Jangan mencatat secret atau credential.

## 10. TESTING

Wajib jalankan:

- Authentication test.
- Session test.
- Authorization test.
- RLS test.
- API security test.
- Upload security test.
- Migration test.
- Regression test.
- TypeScript check.
- Lint.
- Production build.

Jangan mengklaim test berhasil jika belum dijalankan.

## 11. OUTPUT WAJIB

Berikan:

1. Security remediation report.
2. Daftar file yang diubah.
3. Daftar migration.
4. Perubahan RLS.
5. Perubahan API.
6. Environment variable baru.
7. Test yang dijalankan.
8. Hasil test.
9. Risiko tersisa.
10. Instruksi deployment.

## 12. ACCEPTANCE CRITERIA

Phase 1 selesai apabila:

- Session tidak hanya bergantung pada keberadaan cookie.
- Secret tidak hardcoded.
- Endpoint sensitif memiliki validasi.
- RLS tidak terbuka secara tidak semestinya.
- Schema dan API konsisten.
- Upload aman.
- External request lebih aman.
- Migration berhasil.
- Test relevan berhasil.

Jangan lanjut ke Phase 2 secara otomatis.

Laporkan hasil dan tunggu persetujuan saya.