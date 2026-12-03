# MASTER DEVELOPMENT PLAN
## SYNERIX FTTH — Product Development, Architecture & Engineering Roadmap

**Dokumen:** Master Development Plan  
**Produk:** SYNERIX FTTH  
**Platform:** Web Application  
**Stack utama:** Next.js, React, TypeScript, Supabase  
**Tujuan:** Pengembangan platform operasional teknisi dan manajemen jaringan yang aman, terintegrasi, scalable, dan siap digunakan dalam operasional nyata.

---

# 1. PRODUCT VISION

SYNERIX FTTH dikembangkan sebagai platform operasional terpusat untuk mendukung aktivitas teknisi, pengelolaan pekerjaan lapangan, dokumentasi tiket, pencatatan aktivitas, GIS, dismantle, dan integrasi dengan sistem eksternal.

Platform ini bukan sekadar dashboard pencatatan. Sistem harus mampu menjadi sumber data operasional yang konsisten, memiliki kontrol akses yang jelas, dan menyediakan dokumentasi pekerjaan yang dapat dipertanggungjawabkan.

## 1.1 Tujuan Utama

1. Menyediakan sistem autentikasi multi-user untuk setiap teknisi.
2. Menghubungkan identitas pengguna dengan akun Billingnesia masing-masing.
3. Memisahkan data pekerjaan berdasarkan pemiliknya.
4. Menyediakan pengelolaan pengguna dan hak akses oleh Superadmin.
5. Mengintegrasikan aktivitas pekerjaan ke dalam satu sistem pelaporan.
6. Mendukung dokumentasi pekerjaan menggunakan banyak foto.
7. Mengirim laporan pekerjaan ke Billingnesia dan Telegram.
8. Mempertahankan modul operasional yang sudah tersedia.
9. Menyediakan pengalaman UI/UX yang konsisten, profesional, dan mudah digunakan di perangkat mobile maupun desktop.

## 1.2 Prinsip Pengembangan

- Security by design.
- Data integrity first.
- Server-side authorization.
- Single source of truth.
- Tidak mengandalkan data dummy untuk menyimulasikan keberhasilan operasi.
- Tidak menghapus fitur lama tanpa analisis dampak dan persetujuan.
- Tidak melakukan redesign besar tanpa kebutuhan yang jelas.
- Setiap perubahan harus memiliki alasan teknis dan dapat diuji.

---

# 2. KONDISI DAN MODUL PRODUK

Sebelum mengembangkan fitur baru, engineer wajib melakukan audit terhadap struktur repository dan implementasi yang sudah ada.

Modul yang perlu diperhatikan dan dipertahankan apabila masih relevan:

- Authentication dan user session.
- Work Logs.
- Mapping / GIS.
- Dismantles.
- Core Guide.
- Shift Management.
- Overtime.
- Notes.
- Ticket History.
- Admin Management.
- Integrasi Billingnesia.
- Integrasi Telegram atau WhatsApp apabila sudah tersedia.
- Pengaturan sistem dan feature flags.

Fitur yang sudah ada tidak otomatis dianggap selesai. Engineer harus memeriksa apakah fitur tersebut benar-benar terhubung ke database, memiliki validasi, dan berjalan sesuai kebutuhan operasional.

---

# 3. TARGET FITUR DAN KEPUTUSAN PRODUK

## 3.1 Multi-User Authentication

Setiap teknisi harus memiliki akun aplikasi sendiri.

Alur yang diharapkan:

1. Pengguna membuka halaman login SYNERIX FTTH.
2. Pengguna memasukkan username dan password Billingnesia.
3. Server memverifikasi kredensial melalui mekanisme Billingnesia yang sah.
4. Setelah validasi berhasil, sistem mengidentifikasi atau membuat relasi akun pengguna lokal.
5. Sistem membuat session aplikasi SYNERIX FTTH.
6. Pengguna diarahkan ke dashboard sesuai role dan permission.

Ketentuan:

- Password Billingnesia tidak boleh disimpan sebagai plaintext.
- Jangan menyimpan kredensial eksternal secara permanen apabila tidak diperlukan.
- Jika session atau cookie Billingnesia memang harus disimpan, simpan secara terenkripsi dan hanya dapat diakses server.
- Session aplikasi harus memiliki masa berlaku dan mekanisme pencabutan.
- Jangan menjadikan username tertentu sebagai Superadmin secara otomatis.
- Jangan memberikan role Superadmin hanya karena pengguna merupakan akun pertama yang login tanpa proses bootstrap yang aman.

## 3.2 User Management

Sediakan halaman pengelolaan pengguna untuk Superadmin.

Informasi pengguna minimal:

- Nama pengguna.
- Username Billingnesia.
- Role.
- Status akun.
- Status aktivasi.
- Tanggal dibuat.
- Terakhir login.
- Permission.
- Informasi audit perubahan.

Role awal:

| Role | Hak akses |
|---|---|
| Superadmin | Pengelolaan sistem dan seluruh data sesuai kebijakan |
| Technician | Mengelola pekerjaan dan laporan miliknya |
| Viewer | Melihat data yang diizinkan tanpa melakukan perubahan |

Role harus dapat diperluas tanpa mengubah seluruh struktur aplikasi.

Superadmin dapat:

- Menambahkan pengguna.
- Mengaktifkan atau menonaktifkan pengguna.
- Mengubah role.
- Mengatur permission.
- Melihat aktivitas pengguna.
- Mencabut session pengguna.

Jangan izinkan penghapusan atau penurunan hak akses Superadmin terakhir sehingga sistem kehilangan seluruh administrator.

## 3.3 Data Isolation

Data pekerjaan pribadi harus memiliki identitas pemilik yang jelas.

Contoh:

- Teknisi A hanya dapat melihat dan mengelola Work Logs miliknya.
- Teknisi B hanya dapat melihat dan mengelola Work Logs miliknya.
- Superadmin dapat melihat data lintas pengguna sesuai permission.
- Data GIS atau resource bersama dapat digunakan beberapa pengguna berdasarkan permission.
- Dismantle dapat menjadi resource bersama apabila memang ditetapkan demikian.

Aturan ini wajib diterapkan di server dan database, bukan hanya dengan menyembunyikan data melalui filter frontend.

## 3.4 Unified Ticket Activity Reporting

Buat satu sistem pelaporan aktivitas pekerjaan yang menjadi pusat dokumentasi pekerjaan teknisi.

Form laporan minimal memiliki:

### A. Informasi Tiket

- Ticket ID.
- Customer ID jika tersedia.
- Nama pelanggan.
- Alamat atau lokasi.
- Tanggal dan waktu pekerjaan.
- Jenis pekerjaan.
- Status atau progres pekerjaan.

### B. Aktivitas Pekerjaan

- Tindakan yang dilakukan.
- Deskripsi pekerjaan.
- Hasil pekerjaan.
- Kendala.
- Catatan tambahan.
- Persentase progres 0–100%.

### C. Personel

- PIC utama: otomatis pengguna yang sedang login.
- Personel tambahan: dapat memilih lebih dari satu karyawan.
- Setiap personel memiliki identitas yang tersimpan secara konsisten.

### D. Material

Dukung beberapa material dalam satu laporan.

Daftar awal:

- ONT.
- Kabel (meter).
- Fastkon.
- PS besar.
- PS kecil.
- Barrel.
- Splitter.
- Cable ties.
- Paku klip.
- Lainnya.

Setiap item memiliki:

- Nama material.
- Jumlah.
- Satuan.
- Keterangan opsional.

Tambahkan opsi alasan apabila pekerjaan tidak menggunakan material.

**Batasan fase awal:** fitur material hanya mencatat pemakaian pada laporan. Jangan melakukan pengurangan stok gudang atau integrasi AT-IN sebelum ada keputusan pengembangan terpisah.

### E. NTP

Sediakan pencatatan NTP sesuai kebutuhan operasional, termasuk nomor atau referensi NTP dan keterangan pendukung jika diperlukan.

### F. Dokumentasi Foto

Satu laporan harus dapat memiliki banyak foto.

Kategori awal:

- Rumah pelanggan.
- ODP.
- OPM / redaman.
- Jalur kabel.
- ONT.
- Speedtest.
- Berita Acara (BA).
- Lainnya.

Fitur foto:

- Upload banyak foto.
- Mengambil foto langsung melalui kamera perangkat.
- Preview.
- Menghapus foto sebelum laporan dikirim.
- Mengganti foto.
- Mengatur urutan.
- Menampilkan kategori.
- Retry upload ketika gagal.
- Kompresi gambar dengan kualitas yang tetap layak untuk dokumentasi.

Foto laporan harus menggunakan penyimpanan privat. Jangan membuat dokumentasi pekerjaan dapat diakses publik tanpa otorisasi.

## 3.5 Integrasi Billingnesia

Laporan yang sudah disiapkan dapat dikirim ke Billingnesia melalui mekanisme integrasi yang telah diverifikasi.

Ketentuan:

- Jangan menganggap integrasi berhasil hanya karena request dikirim.
- Catat respons dan status aktual dari Billingnesia.
- Gunakan validasi payload.
- Tangani timeout dan error.
- Hindari pengiriman ganda.
- Simpan riwayat pengiriman.
- Sediakan retry yang aman.

**Batasan:** pembuatan tiket maintenance baru di Billingnesia belum termasuk ruang lingkup fase ini.

## 3.6 Integrasi Telegram

Laporan pekerjaan dapat dikirim ke Telegram.

Konten dapat mencakup:

- Informasi tiket.
- Nama pelanggan.
- Aktivitas pekerjaan.
- Personel.
- Material.
- NTP.
- Dokumentasi foto.

Gunakan Telegram Bot API yang sah.

Untuk beberapa foto, gunakan mekanisme pengiriman media group jika sesuai dengan batasan API Telegram.

Integrasi Telegram harus memiliki status pengiriman tersendiri dan tidak boleh dianggap berhasil hanya karena integrasi Billingnesia berhasil.

## 3.7 Integrasi yang Andal

Gunakan pola asynchronous delivery melalui tabel outbox.

Entitas yang direkomendasikan:

- `integration_outbox`
- `integration_attempts`

Status minimal:

- pending
- processing
- success
- failed
- retrying

Setiap pengiriman perlu memiliki:

- Referensi laporan.
- Tujuan integrasi.
- Payload atau referensi payload yang aman.
- Idempotency key.
- Jumlah percobaan.
- Waktu percobaan terakhir.
- Respons atau error yang relevan.
- Waktu berhasil.

Jangan menyimpan token rahasia atau password di log.

---

# 4. TARGET ARSITEKTUR

## 4.1 Gambaran Arsitektur

Frontend:
- Next.js.
- React.
- TypeScript.
- Tailwind CSS.
- Komponen UI yang konsisten.

Application Layer:
- Authentication service.
- Authorization / RBAC service.
- Work log service.
- Ticket activity service.
- GIS service.
- Dismantle service.
- Integration service.

Backend dan Data:
- Supabase PostgreSQL.
- Supabase Auth jika sesuai dengan desain autentikasi final.
- Supabase Storage.
- Row Level Security.
- API routes / server-side handlers.

External Services:
- Billingnesia.
- Telegram Bot API.

## 4.2 Prinsip Arsitektur

1. Frontend tidak boleh menjadi satu-satunya lapisan keamanan.
2. Semua API harus memvalidasi session.
3. Semua operasi sensitif harus memvalidasi permission.
4. Database harus memiliki kebijakan RLS yang benar.
5. Operasi lintas tabel yang harus konsisten sebaiknya menggunakan transaksi atau mekanisme kompensasi yang jelas.
6. Integrasi eksternal harus memiliki timeout, retry, idempotency, dan pencatatan hasil.
7. Secret hanya berada di server environment.
8. Jangan mengirim service role key ke browser.

---

# 5. TARGET RANCANGAN DATABASE

Rancangan berikut merupakan target konseptual. Engineer wajib memeriksa schema aktual dan melakukan penyesuaian sebelum menulis migration.

## 5.1 Identitas dan Akses

### `synerix_users`

Kolom konseptual:

- id
- auth_user_id
- billingnesia_username
- display_name
- role
- status
- created_at
- updated_at
- last_login_at

### `user_permissions`

- id
- user_id
- permission_key
- granted
- created_at
- updated_at

### `user_sessions`

- id
- user_id
- token_hash
- billingnesia_session_encrypted (nullable, jika benar-benar diperlukan)
- expires_at
- revoked_at
- created_at
- last_activity_at

Token aplikasi sebaiknya disimpan dalam bentuk hash, bukan plaintext.

### `user_activity_audit_logs`

- id
- actor_user_id
- action
- resource_type
- resource_id
- metadata
- ip_address (jika sesuai kebijakan privasi)
- created_at

## 5.2 Work Logs

### `work_logs`

- id
- user_id
- created_by_username
- title
- description
- work_date
- status
- source
- related_ticket_id
- created_at
- updated_at

Sesuaikan dengan struktur yang sudah digunakan modul Work Logs. Jangan menghapus kolom lama tanpa migrasi dan analisis dampak.

## 5.3 Ticket Activity Reporting

### `ticket_activity_reports`

- id
- ticket_id
- customer_id
- customer_name
- customer_address
- work_type
- activity_description
- result_description
- obstacle_description
- progress
- ntp_reference
- no_material_reason
- created_by
- status
- created_at
- updated_at

### `ticket_activity_personnel`

- id
- report_id
- user_id (nullable jika personel eksternal)
- personnel_name
- is_primary_pic
- created_at

### `ticket_activity_materials`

- id
- report_id
- material_name
- quantity
- unit
- notes
- created_at

### `ticket_activity_photos`

- id
- report_id
- storage_path
- category
- original_filename
- mime_type
- file_size
- sort_order
- uploaded_by
- created_at

Gunakan private bucket dan akses melalui signed URL atau mekanisme server yang tervalidasi.

## 5.4 Integration Outbox

### `integration_outbox`

- id
- report_id
- destination
- idempotency_key
- payload_reference
- status
- attempts
- next_retry_at
- created_at
- updated_at

### `integration_attempts`

- id
- outbox_id
- attempt_number
- status
- response_summary
- error_code
- attempted_at

Hindari menyimpan kredensial dan data sensitif di payload atau log yang tidak diperlukan.

## 5.5 Aturan Database

- Gunakan foreign key yang sesuai.
- Gunakan index untuk kolom pencarian dan relasi.
- Gunakan unique constraint untuk identitas yang memang harus unik.
- Gunakan check constraint untuk nilai yang dibatasi, seperti progres 0–100.
- Buat migration yang aman dan dapat dilacak.
- Jangan mengandalkan `CREATE TABLE IF NOT EXISTS` untuk memperbaiki schema lama.
- Pastikan kebijakan RLS diuji dengan beberapa role.
- Jangan gunakan policy terbuka seperti `USING (true)` untuk data privat.
- Pertimbangkan strategi backup dan rollback.

---

# 6. UI/UX DIRECTION

Pertahankan karakter desain SYNERIX FTTH yang sudah ada.

Arah visual:

- Modern enterprise.
- Minimalis.
- Profesional.
- Bersih.
- Mudah dipahami.
- Konsisten antara halaman.
- Responsif untuk penggunaan teknisi di lapangan.

Hindari:

- Tampilan futuristik berlebihan.
- Glow berlebihan.
- Gradient yang tidak perlu.
- Terlalu banyak warna aksen.
- Card berlapis-lapis tanpa fungsi.
- Tabel padat yang sulit digunakan di perangkat mobile.
- Alert browser bawaan untuk notifikasi utama.

Gunakan design tokens yang sudah tersedia di `DESIGN.md` apabila masih menjadi acuan aktif:

- Deep Teal: `#0F766E`
- Bright Teal: `#14B8A6`
- Emerald: `#10B981`
- Cyan: `#06B6D4`
- Background: `#F8FAFC`
- Surface: `#FFFFFF`
- Border: `#E2E8F0`
- Text: `#0F172A`

Jangan mengubah palet warna secara sepihak. Jika implementasi saat ini memiliki token yang lebih baru, audit dan dokumentasikan sebelum memutuskan.

## 6.1 UX Priorities

- Form input mudah digunakan dengan satu tangan.
- Tombol utama mudah dijangkau.
- Validasi langsung dan jelas.
- Loading state.
- Empty state.
- Error state.
- Success state.
- Konfirmasi tindakan destruktif.
- Autosave atau draft jika sesuai.
- Tidak kehilangan data ketika upload gagal.
- Navigasi konsisten.
- Dukungan light/dark mode jika sudah tersedia.

---

# 7. DEVELOPMENT ROADMAP

Pengembangan wajib dilakukan secara bertahap.

## PHASE 0 — Technical Audit & Preparation

Tujuan:
Memastikan kondisi aktual repository sebelum perubahan.

Aktivitas:
- Audit struktur folder dan arsitektur.
- Audit seluruh halaman dan API.
- Audit authentication dan authorization.
- Audit database schema dan RLS.
- Audit integrasi Billingnesia dan Telegram.
- Audit storage.
- Audit UI/UX.
- Audit dependency dan environment.
- Identifikasi bug, duplikasi, dan technical debt.
- Verifikasi dokumentasi.

Output:
- Technical Audit Report.
- Security Findings.
- Database Gap Analysis.
- API Gap Analysis.
- UI/UX Findings.
- Risk Register.
- Prioritized Backlog.
- Rekomendasi implementasi.

Tidak boleh melakukan perubahan besar sebelum hasil audit ditinjau.

## PHASE 1 — Security & Database Foundation

Tujuan:
Menutup celah keamanan dan memperbaiki fondasi data.

Aktivitas:
- Memperbaiki RLS.
- Mengamankan session.
- Menghapus hardcoded OTP.
- Memperbaiki CAPTCHA.
- Memperbaiki validasi API.
- Mengamankan secret.
- Mengamankan integrasi scraper.
- Mengamankan upload.
- Memperbaiki migration.
- Menyamakan API dengan database.
- Memastikan seluruh endpoint sensitif memiliki autentikasi dan authorization.

Output:
- Security remediation.
- Database migration.
- RLS test.
- API authorization test.
- Migration report.

## PHASE 2 — Multi-User Authentication & RBAC

Tujuan:
Mengimplementasikan autentikasi multi-user dan kontrol akses.

Aktivitas:
- Login menggunakan akun Billingnesia masing-masing.
- Membuat relasi pengguna lokal.
- Membuat session SYNERIX.
- Implementasi role.
- Implementasi permission.
- Admin user management.
- Session revocation.
- Audit aktivitas pengguna.
- Validasi akses pada setiap endpoint.

Output:
- Multi-user login.
- User management.
- RBAC.
- Permission matrix.
- Authentication test.

## PHASE 3 — Data Isolation & Work Logs

Tujuan:
Memastikan data pekerjaan terhubung dengan pengguna yang benar.

Aktivitas:
- Memperbaiki ownership data.
- Mengimplementasikan filter berdasarkan pemilik di server dan RLS.
- Memastikan Work Logs tidak tercampur antar pengguna.
- Memastikan Superadmin dapat melihat data sesuai hak akses.
- Menentukan resource bersama.
- Memperbaiki sinkronisasi Work Logs dengan Dismantle.
- Menambahkan test isolasi data.

Output:
- Data isolation.
- Work Logs ownership.
- Shared resource policy.
- Data integrity test.

## PHASE 4 — Unified Ticket Activity Reporting & Integrations

Tujuan:
Membangun sistem pelaporan pekerjaan terpusat.

Aktivitas:
- Form laporan aktivitas.
- Multi-personel.
- Multi-material.
- NTP.
- Multi-photo.
- Private storage.
- Draft dan validasi.
- Status laporan.
- Pengiriman Billingnesia.
- Pengiriman Telegram.
- Integration outbox.
- Retry dan idempotency.
- Riwayat pengiriman.

Output:
- Ticket Activity Reporting.
- Photo documentation.
- Billingnesia dispatcher.
- Telegram dispatcher.
- Integration history.
- Integration test.

Batasan:
Pembuatan tiket maintenance baru di Billingnesia tidak termasuk fase ini.

## PHASE 5 — UI/UX Refinement

Tujuan:
Menyempurnakan pengalaman penggunaan tanpa merusak fitur yang telah stabil.

Aktivitas:
- Audit konsistensi visual.
- Perbaikan form.
- Perbaikan tabel.
- Perbaikan navigasi.
- Loading, empty, error, success states.
- Responsivitas mobile.
- Konsistensi komponen.
- Mengurangi alert/confirm/prompt bawaan browser.
- Perbaikan aksesibilitas.

Output:
- UI/UX refinement.
- Component consistency.
- Responsive validation.
- Usability report.

## PHASE 6 — QA, Deployment & Stabilization

Tujuan:
Memastikan seluruh sistem siap digunakan.

Aktivitas:
- TypeScript check.
- Lint.
- Production build.
- Unit test.
- Integration test.
- E2E test.
- Security test.
- Role-based test.
- Data isolation test.
- Mobile test.
- Regression test.
- Deployment verification.
- Monitoring dan rollback plan.

Output:
- QA report.
- Deployment checklist.
- Known issues.
- Rollback plan.
- Final documentation.

---

# 8. DEFINITION OF DONE

Sebuah fase tidak boleh dianggap selesai hanya karena kode berhasil ditulis.

Fase dinyatakan selesai jika:

1. Implementasi sesuai kebutuhan.
2. Tidak merusak fitur yang sudah ada.
3. Tidak ada dummy success.
4. Validasi frontend dan backend tersedia.
5. Authorization dan RLS sesuai.
6. Database migration berhasil.
7. TypeScript check berhasil.
8. Lint berhasil atau seluruh error yang tersisa didokumentasikan.
9. Build berhasil.
10. Test yang relevan berhasil.
11. Dokumentasi diperbarui.
12. Risiko dan keterbatasan dilaporkan.
13. Perubahan dapat ditinjau dan diuji.

---

# 9. PRIORITAS PENGEMBANGAN

Urutan prioritas:

| Prioritas | Pekerjaan |
|---|---|
| P0 | Security, authentication, RLS, database integrity |
| P1 | Multi-user authentication dan RBAC |
| P2 | Data isolation dan Work Logs |
| P3 | Ticket Activity Reporting dan integrasi |
| P4 | UI/UX refinement |
| P5 | QA, deployment, stabilization |

Jangan mendahulukan kosmetik UI dibandingkan masalah keamanan dan integritas data.

---

# 10. BATASAN SCOPE

Tidak termasuk dalam scope fase awal:

- Membuat tiket maintenance baru di Billingnesia.
- Mengembangkan sistem inventaris gudang lengkap.
- Pengurangan stok otomatis.
- Integrasi AT-IN.
- Mengganti seluruh desain aplikasi tanpa alasan.
- Menghapus modul lama tanpa persetujuan.
- Mengganti stack teknologi tanpa analisis dan persetujuan.

Fitur tambahan harus diajukan sebagai change request dan dinilai dampaknya.

---

# 11. ESTIMASI

Estimasi awal keseluruhan: sekitar 19–35 hari kerja.

Angka ini bukan tenggat yang dijamin. Estimasi final harus dibuat setelah Phase 0 berdasarkan kompleksitas aktual repository, kualitas schema, integrasi eksternal, dan kondisi deployment.

---

# 12. HASIL AKHIR YANG DIHARAPKAN

SYNERIX FTTH harus menjadi platform operasional yang:

- Aman.
- Multi-user.
- Memiliki RBAC.
- Memiliki data isolation.
- Memiliki Work Logs yang konsisten.
- Memiliki pelaporan aktivitas pekerjaan.
- Mendukung dokumentasi multi-foto.
- Terintegrasi dengan Billingnesia dan Telegram.
- Memiliki audit trail.
- Responsif.
- Mudah digunakan teknisi.
- Mudah dikembangkan.
- Memiliki dokumentasi dan pengujian yang memadai.

**Prinsip akhir: Jangan sekadar membuat fitur terlihat bekerja. Pastikan fitur benar-benar bekerja, aman, dan dapat dipertanggungjawabkan.**