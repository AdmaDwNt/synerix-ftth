# PHASE 2 — MULTI-USER AUTHENTICATION & RBAC
## SYNERIX FTTH

Berdasarkan hasil Phase 1 yang telah disetujui, implementasikan sistem autentikasi multi-user dan Role-Based Access Control.

**Tujuan:** Setiap teknisi dapat login menggunakan akun Billingnesia masing-masing dan menggunakan aplikasi dengan identitas serta hak akses yang sesuai.

## 1. LOGIN MULTI-USER

Implementasikan alur:

1. Pengguna membuka halaman login SYNERIX FTTH.
2. Memasukkan username dan password Billingnesia.
3. Server memverifikasi kredensial menggunakan mekanisme yang sah dan sudah diverifikasi.
4. Sistem mencari identitas lokal pengguna.
5. Jika pengguna belum terdaftar, jalankan mekanisme onboarding sesuai kebijakan administrator.
6. Sistem membuat session SYNERIX.
7. Pengguna diarahkan ke dashboard sesuai role dan permission.

Ketentuan:

- Jangan memverifikasi password hanya di frontend.
- Jangan menyimpan password Billingnesia sebagai plaintext.
- Jangan mengekspos credential pada log.
- Jangan menyimpan cookie eksternal secara tidak aman.
- Jika Billingnesia tidak menyediakan mekanisme autentikasi resmi yang dapat digunakan, dokumentasikan keterbatasannya dan ajukan alternatif sebelum membuat workaround.

## 2. USER IDENTITY

Setiap pengguna harus memiliki identitas lokal yang stabil.

Gunakan ID database sebagai identitas utama.

Jangan menggunakan username sebagai pengganti primary key.

Relasikan akun lokal dengan username Billingnesia.

Tangani perubahan username, akun tidak aktif, dan akun yang belum memiliki relasi lokal secara aman.

## 3. ROLE DAN PERMISSION

Implementasikan role awal:

- Superadmin.
- Technician.
- Viewer.

Permission harus dapat dikembangkan.

Contoh permission:

- `dashboard.view`
- `work_logs.view_own`
- `work_logs.view_all`
- `work_logs.create`
- `work_logs.update_own`
- `work_logs.delete_own`
- `gis.view`
- `gis.create`
- `gis.update`
- `gis.delete`
- `dismantle.view`
- `dismantle.create`
- `dismantle.update`
- `dismantle.delete`
- `ticket_reports.view_own`
- `ticket_reports.view_all`
- `ticket_reports.create`
- `ticket_reports.update_own`
- `ticket_reports.delete_own`
- `users.view`
- `users.manage`
- `settings.manage`
- `audit_logs.view`

Daftar tersebut merupakan contoh awal. Sesuaikan dengan modul dan kebutuhan aktual.

## 4. USER MANAGEMENT

Buat atau sempurnakan halaman Admin User Management.

Fitur:

- Daftar pengguna.
- Pencarian.
- Filter role.
- Filter status.
- Tambah pengguna.
- Edit pengguna.
- Ubah role.
- Atur permission.
- Aktifkan akun.
- Nonaktifkan akun.
- Cabut session.
- Lihat aktivitas pengguna.

Setiap aksi administratif harus divalidasi server-side dan dicatat dalam audit log.

## 5. BOOTSTRAP SUPERADMIN

Jangan menggunakan username tertentu atau urutan login sebagai mekanisme otomatis pemberian Superadmin.

Buat mekanisme bootstrap administrator yang aman dan terdokumentasi.

Pastikan:

- Hanya pihak yang berwenang dapat menetapkan Superadmin.
- Tidak ada privilege escalation.
- Superadmin terakhir tidak dapat dinonaktifkan atau diturunkan role-nya tanpa mekanisme pemulihan yang aman.
- Semua perubahan role dicatat.

## 6. SESSION MANAGEMENT

Implementasikan:

- Masa berlaku session.
- Logout.
- Revoke session.
- Penanganan session kedaluwarsa.
- Penanganan akun nonaktif.
- Validasi session pada API.
- Pembatasan akses setelah session dicabut.

## 7. FRONTEND DAN NAVIGASI

Navigasi harus menyesuaikan permission pengguna.

Namun, menyembunyikan menu bukan pengamanan utama.

Setiap route dan API tetap harus memvalidasi permission di server.

Tampilkan halaman unauthorized atau forbidden yang jelas ketika pengguna tidak memiliki akses.

Pertahankan desain visual SYNERIX FTTH yang sudah disepakati.

## 8. TESTING

Uji minimal skenario:

1. Login pengguna valid.
2. Login pengguna tidak valid.
3. Login akun nonaktif.
4. Session kedaluwarsa.
5. Logout.
6. Session revoke.
7. Technician mengakses halaman Superadmin.
8. Viewer mencoba mengubah data.
9. Superadmin mengelola pengguna.
10. Perubahan role.
11. Perubahan permission.
12. Akses API tanpa session.
13. Akses API dengan permission yang tidak sesuai.
14. Upaya privilege escalation.

Uji menggunakan beberapa akun berbeda.

## 9. OUTPUT WAJIB

- Authentication flow documentation.
- Permission matrix.
- User management implementation.
- Database migration.
- API changes.
- Environment variable changes.
- Test report.
- File changes.
- Deployment instructions.
- Known limitations.

## 10. ACCEPTANCE CRITERIA

Phase 2 selesai apabila:

- Setiap teknisi memiliki identitas sendiri.
- Login terhubung dengan mekanisme Billingnesia yang benar-benar terverifikasi.
- Session aplikasi aman.
- Role dan permission bekerja.
- Admin dapat mengelola pengguna.
- API memvalidasi permission.
- Tidak ada privilege escalation yang diketahui dan belum ditangani.
- Test multi-user berhasil.

Jangan lanjut ke Phase 3 secara otomatis.

Laporkan hasil dan tunggu persetujuan saya.