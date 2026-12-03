# PHASE 3 — DATA ISOLATION & WORK LOGS
## SYNERIX FTTH

Berdasarkan hasil Phase 2 yang telah disetujui, implementasikan data isolation dan perbaikan ownership Work Logs.

**Tujuan:** Memastikan seluruh data pekerjaan memiliki pemilik yang benar dan tidak tercampur antar pengguna.

## 1. DATA OWNERSHIP

Audit seluruh tabel dan modul yang menyimpan data pekerjaan.

Identifikasi:

- Data milik pengguna.
- Data bersama.
- Data administratif.
- Data referensi.
- Data yang harus dapat dilihat lintas pengguna.

Setiap data privat harus memiliki relasi ownership yang konsisten.

Gunakan user ID database sebagai identitas pemilik.

Jangan hanya menggunakan username atau nama tampilan.

## 2. WORK LOGS

Perbaiki modul Work Logs agar:

- Setiap Work Log terhubung ke pengguna yang membuatnya.
- Pengguna dapat melihat Work Logs miliknya.
- Pengguna dapat membuat Work Log baru.
- Pengguna dapat mengubah atau menghapus Work Log miliknya sesuai permission.
- Superadmin dapat melihat data lintas pengguna sesuai hak akses.
- Data dari modul lain dapat terhubung dengan Work Logs secara konsisten.

Pastikan seluruh proses create, update, dan delete mengisi serta mempertahankan ownership dengan benar.

## 3. DATA ISOLATION

Terapkan isolasi di:

- API.
- Server-side query.
- Database RLS.
- Storage jika berkaitan dengan dokumen atau foto.

Jangan mengandalkan filter frontend.

Uji kemungkinan pengguna mengubah ID pada URL atau request untuk mengakses data milik pengguna lain.

Pastikan pengguna tidak dapat:

- Membaca data privat pengguna lain.
- Mengubah data privat pengguna lain.
- Menghapus data privat pengguna lain.
- Mengakses file milik pengguna lain tanpa permission.

## 4. SHARED RESOURCES

Tentukan kebijakan resource bersama.

Modul yang perlu dievaluasi:

- GIS / Mapping.
- Dismantle.
- Core Guide.
- Data referensi jaringan.
- Modul lain yang digunakan bersama.

Resource bersama harus memiliki permission yang eksplisit.

Jangan membuat seluruh data dapat diakses semua pengguna hanya karena beberapa modul memang perlu digunakan bersama.

## 5. DISMANTLE DAN WORK LOG SYNC

Audit sinkronisasi Dismantle dengan Work Logs.

Perbaiki:

- Pencocokan data.
- Pencegahan duplikasi.
- Ownership.
- Penanganan kegagalan.
- Konsistensi data.
- Relasi antar tabel.

Jangan menggunakan pencarian teks yang terlalu luas sebagai satu-satunya cara mencocokkan record.

Jika satu operasi memperbarui beberapa tabel, gunakan transaksi atau strategi kompensasi yang jelas agar tidak terjadi kondisi setengah berhasil.

Pastikan data yang dihasilkan dapat muncul pada halaman Work Logs sesuai hak akses.

## 6. MIGRATION DATA LAMA

Jika data lama belum memiliki user ID:

1. Audit record lama.
2. Tentukan aturan pemetaan pemilik.
3. Identifikasi data yang tidak dapat dipetakan.
4. Buat strategi migrasi.
5. Simpan backup sebelum perubahan.
6. Jalankan migration secara bertahap.
7. Verifikasi hasil.

Jangan menebak pemilik data lama.

Jika pemilik tidak dapat diketahui, tandai sebagai data legacy atau unassigned sesuai keputusan yang disetujui.

## 7. TESTING

Uji dengan minimal:

- Dua akun Technician.
- Satu Superadmin.
- Satu Viewer.

Skenario:

1. Technician A membuat Work Log.
2. Technician B tidak dapat melihat Work Log A.
3. Technician B tidak dapat mengubah Work Log A.
4. Technician B tidak dapat menghapus Work Log A.
5. Technician A dapat mengelola Work Log miliknya sesuai permission.
6. Superadmin dapat melihat data lintas pengguna.
7. Viewer hanya dapat melihat data yang diizinkan.
8. Resource bersama bekerja sesuai permission.
9. Dismantle sync tidak membuat duplikasi.
10. Data lama tidak hilang setelah migration.

## 8. OUTPUT WAJIB

- Data ownership matrix.
- Shared resource permission matrix.
- Database migration.
- API changes.
- Perbaikan Work Logs.
- Perbaikan Dismantle sync.
- Data migration report.
- Isolation test report.
- Regression test report.
- Daftar file yang diubah.
- Risiko yang masih tersisa.

## 9. ACCEPTANCE CRITERIA

Phase 3 selesai apabila:

- Data privat memiliki ownership yang benar.
- Data antar teknisi terisolasi.
- Superadmin memiliki akses sesuai kebijakan.
- Resource bersama memiliki permission jelas.
- Work Logs bekerja dengan benar.
- Sinkronisasi Dismantle konsisten.
- Tidak ada kehilangan data akibat migration.
- Test isolasi berhasil.

Jangan lanjut ke Phase 4 secara otomatis.

Laporkan hasil dan tunggu persetujuan saya.