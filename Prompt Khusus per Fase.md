# PHASE 0 — TECHNICAL AUDIT & PREPARATION
## SYNERIX FTTH

Kamu sudah menerima Master Development Plan dan Master Prompt AI Coding Engineer. Sekarang kerjakan Phase 0: Technical Audit & Preparation.

**Tujuan utama:** Memahami kondisi aktual repository SYNERIX FTTH secara menyeluruh sebelum melakukan perubahan kode.

Repository:
https://github.com/AdmaDwNt/synerix-ftth.git

## 1. ATURAN

- Jangan melakukan implementasi fitur baru.
- Jangan melakukan redesign.
- Jangan menghapus file.
- Jangan melakukan refactor besar.
- Jangan mengubah schema database.
- Jangan memperbaiki masalah secara diam-diam.
- Fokus pada audit, verifikasi, dan dokumentasi.
- Jika menemukan masalah kritis, jelaskan risikonya dan rekomendasikan perbaikan.

## 2. AUDIT REPOSITORY

Periksa:

1. Struktur folder dan file.
2. Framework dan dependency.
3. Arsitektur frontend dan backend.
4. Routing halaman.
5. API routes.
6. Komponen bersama.
7. State management.
8. Supabase client.
9. Authentication.
10. Authorization.
11. Database schema.
12. RLS policies.
13. Storage.
14. Billingnesia integration.
15. Telegram integration.
16. GIS dan Mapping.
17. Dismantle.
18. Work Logs.
19. Shift Management.
20. Overtime.
21. Notes.
22. Ticket History.
23. Admin Management.
24. Environment variables.
25. Dokumentasi.

Periksa implementasi aktual, bukan hanya nama file atau dokumentasi.

## 3. SECURITY AUDIT

Periksa secara khusus:

- Session validation.
- Cookie security.
- Session expiration.
- Token storage.
- Password handling.
- Hardcoded secrets.
- OTP implementation.
- CAPTCHA implementation.
- Rate limiting.
- API authentication.
- API authorization.
- Supabase RLS.
- Service role key exposure.
- Public storage.
- File upload validation.
- SSRF.
- TLS validation.
- Redirect handling.
- CORS.
- Audit logging.
- Privilege escalation.
- Data ownership.

Setiap temuan harus menyertakan:
- Lokasi file atau tabel.
- Bukti implementasi.
- Risiko.
- Dampak.
- Tingkat prioritas.
- Rekomendasi.

Jangan menyatakan suatu celah pasti ada apabila belum diverifikasi dari kode aktual.

## 4. DATABASE DAN API GAP ANALYSIS

Bandingkan:

- Nama tabel.
- Nama kolom.
- Tipe data.
- Foreign key.
- Unique constraint.
- Index.
- RLS.
- Query API.
- Payload request.
- Response API.

Identifikasi ketidaksesuaian antara database dan implementasi.

Periksa apakah migration dapat dijalankan secara berurutan dan aman.

Periksa apakah ada API yang:
- Mengembalikan dummy data.
- Mengembalikan sukses palsu.
- Mengabaikan error database.
- Tidak memiliki validasi.
- Tidak memiliki authorization.

## 5. DATA FLOW AUDIT

Petakan alur data untuk:

- Login.
- User session.
- Work Logs.
- Dismantle.
- GIS.
- Ticket History.
- Upload foto.
- Billingnesia.
- Telegram.

Identifikasi sumber data, proses transformasi, penyimpanan, dan tujuan akhirnya.

Periksa potensi duplikasi, kehilangan data, dan inkonsistensi.

## 6. UI/UX AUDIT

Periksa:

- Konsistensi desain.
- Responsivitas.
- Navigasi.
- Form.
- Tabel.
- Modal.
- Notification.
- Loading state.
- Empty state.
- Error state.
- Success state.
- Aksesibilitas.
- Pengalaman mobile teknisi.

Pertahankan identitas desain yang sudah ada. Jangan melakukan redesign pada fase ini.

## 7. OUTPUT WAJIB

Buat laporan dengan struktur:

### A. Executive Summary
Gambaran kondisi aplikasi dan kesiapan pengembangan.

### B. Repository Inventory
Daftar modul, halaman, API, layanan, dan database.

### C. Architecture Assessment
Arsitektur saat ini, kelebihan, kekurangan, dan risiko.

### D. Security Findings
Daftar seluruh temuan keamanan berdasarkan prioritas.

### E. Database Gap Analysis
Ketidaksesuaian schema, migration, dan RLS.

### F. API Gap Analysis
Daftar endpoint, status autentikasi, authorization, validasi, dan error handling.

### G. Data Flow Analysis
Alur data antar modul.

### H. UI/UX Findings
Masalah usability, konsistensi, dan responsivitas.

### I. Technical Debt
Daftar technical debt dan dampaknya.

### J. Risk Register
Klasifikasi:
- Critical.
- High.
- Medium.
- Low.

### K. Prioritized Backlog
Urutkan pekerjaan berdasarkan dampak, risiko, dan dependensi.

### L. Recommended Architecture
Rekomendasi arsitektur target berdasarkan kondisi aktual.

### M. Implementation Roadmap
Rencana implementasi Phase 1 sampai Phase 6.

### N. Estimated Effort
Estimasi waktu dan tingkat kesulitan berdasarkan audit aktual.

## 8. ACCEPTANCE CRITERIA

Phase 0 selesai apabila:

- Repository telah dipetakan.
- Modul utama telah diperiksa.
- Security audit tersedia.
- Database gap analysis tersedia.
- API gap analysis tersedia.
- Risiko terdokumentasi.
- Prioritas perbaikan jelas.
- Tidak ada perubahan kode yang tidak disetujui.

**Jangan lanjut ke Phase 1 secara otomatis.**

Setelah menyelesaikan audit, berikan laporan lengkap dan tunggu persetujuan saya.