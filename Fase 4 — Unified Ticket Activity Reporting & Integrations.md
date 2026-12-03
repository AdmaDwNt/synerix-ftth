# PHASE 4 — UNIFIED TICKET ACTIVITY REPORTING & INTEGRATIONS
## SYNERIX FTTH

Berdasarkan hasil Phase 3 yang telah disetujui, implementasikan sistem pelaporan aktivitas pekerjaan terpusat.

**Tujuan:** Teknisi dapat membuat satu laporan aktivitas pekerjaan yang lengkap, terdokumentasi, dan dapat dikirim ke Billingnesia serta Telegram.

## 1. ANALISIS SEBELUM IMPLEMENTASI

Sebelum coding:

- Periksa mekanisme Ticket History yang sudah ada.
- Periksa struktur data tiket.
- Periksa integrasi Billingnesia.
- Periksa integrasi Telegram.
- Periksa penyimpanan foto.
- Periksa modul Work Logs.
- Identifikasi komponen yang dapat digunakan kembali.

Jangan membuat sistem pelaporan baru yang menduplikasi fungsi lama tanpa alasan.

## 2. FORM LAPORAN AKTIVITAS

Buat form pelaporan yang mudah digunakan melalui perangkat mobile.

### A. Informasi Tiket

Field:

- Ticket ID.
- Customer ID jika tersedia.
- Nama pelanggan.
- Alamat.
- Jenis pekerjaan.
- Tanggal pekerjaan.
- Waktu pekerjaan.

Jika data tiket tersedia dari sumber yang dapat dipercaya, manfaatkan untuk mengisi informasi secara otomatis.

Jangan mengarang informasi pelanggan atau tiket.

### B. Aktivitas Pekerjaan

Field:

- Tindakan yang dilakukan.
- Deskripsi aktivitas.
- Hasil pekerjaan.
- Kendala.
- Catatan tambahan.
- Progres pekerjaan 0–100%.

Validasi progres dan field wajib di server.

### C. Personel

- PIC utama otomatis pengguna yang login.
- Dapat menambahkan beberapa personel.
- Setiap personel memiliki nama dan identitas yang konsisten.
- Hindari duplikasi personel.
- Tampilkan personel yang terlibat pada ringkasan laporan.

### D. Material

Dukung banyak item material.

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

Setiap material memiliki:

- Nama.
- Jumlah.
- Satuan.
- Catatan opsional.

Sediakan pilihan apabila pekerjaan tidak menggunakan material beserta alasannya.

**Batasan:** Material hanya dicatat pada laporan. Jangan mengurangi stok gudang dan jangan mengintegrasikan AT-IN pada fase ini.

### E. NTP

Sediakan field NTP atau referensi NTP sesuai format operasional yang telah diverifikasi.

Jangan membuat aturan format NTP sendiri apabila belum tersedia dalam dokumentasi.

## 3. MULTI-PHOTO DOCUMENTATION

Satu laporan harus mendukung banyak foto.

Kategori:

- Rumah pelanggan.
- ODP.
- OPM / redaman.
- Jalur kabel.
- ONT.
- Speedtest.
- Berita Acara.
- Lainnya.

Fitur:

- Upload multiple images.
- Capture langsung dari kamera.
- Preview.
- Hapus foto.
- Ganti foto.
- Atur urutan.
- Kategori foto.
- Progress upload.
- Retry jika gagal.
- Validasi ukuran dan format.
- Kompresi gambar yang sesuai.

Setiap foto harus terhubung ke laporan dan pemilik yang benar.

Gunakan private storage.

Pastikan foto tidak hilang ketika upload gagal atau ketika laporan belum selesai disimpan.

## 4. DRAFT DAN STATUS LAPORAN

Rancang alur status yang jelas.

Status yang dapat dipertimbangkan:

- draft.
- ready_to_submit.
- submitted.
- partially_sent.
- failed.

Sesuaikan status akhir dengan kebutuhan bisnis yang telah disetujui.

Pastikan pengguna dapat membedakan:

- Laporan belum selesai.
- Laporan tersimpan.
- Laporan berhasil dikirim.
- Laporan gagal dikirim.
- Salah satu integrasi berhasil dan integrasi lainnya gagal.

Jangan menggunakan satu status umum yang menyembunyikan kondisi integrasi.

## 5. BILLINGNESIA INTEGRATION

Audit terlebih dahulu API atau mekanisme Billingnesia yang tersedia.

Implementasikan pengiriman laporan berdasarkan format yang benar-benar diterima sistem eksternal.

Ketentuan:

- Validasi payload.
- Timeout.
- Error handling.
- Retry.
- Idempotency.
- Attempt history.
- Response tracking.

Jangan menganggap request berhasil hanya karena tidak terjadi exception.

Gunakan respons aktual untuk menentukan status.

Jika API Billingnesia tidak mendukung field tertentu, dokumentasikan keterbatasan dan jangan mengarang endpoint atau parameter.

## 6. TELEGRAM INTEGRATION

Kirim laporan ke Telegram melalui Bot API.

Konten dapat mencakup:

- Ticket ID.
- Informasi pelanggan.
- Aktivitas.
- Hasil pekerjaan.
- Personel.
- Material.
- NTP.
- Foto dokumentasi.

Gunakan `sendMessage` dan mekanisme media yang sesuai, termasuk `sendMediaGroup` apabila diperlukan.

Pastikan:

- Bot token hanya berada di server.
- Chat ID divalidasi.
- Request memiliki timeout.
- Error dicatat.
- Retry aman.
- Status Telegram terpisah dari Billingnesia.

Jangan menampilkan token dalam log atau response.

## 7. INTEGRATION OUTBOX

Implementasikan mekanisme outbox untuk pengiriman asynchronous.

Gunakan tabel:

- `integration_outbox`
- `integration_attempts`

Setiap integrasi memiliki status dan riwayat sendiri.

Contoh:

- Billingnesia: success.
- Telegram: failed.

Dalam kondisi tersebut, jangan mengirim ulang ke Billingnesia hanya karena Telegram gagal.

Gunakan idempotency key agar retry tidak menghasilkan pengiriman ganda.

Pastikan ada strategi untuk record yang stuck dalam status processing.

## 8. UI/UX

Desain harus:

- Mobile-first.
- Mudah digunakan teknisi.
- Form tidak terlalu padat.
- Field dikelompokkan dengan logis.
- Input material mudah ditambah.
- Personel mudah dipilih.
- Foto mudah diperiksa.
- Error mudah dipahami.
- Draft tidak mudah hilang.

Pertahankan design system SYNERIX FTTH.

Jangan membuat tampilan futuristik atau dekorasi yang tidak diperlukan.

## 9. TESTING

Uji:

1. Membuat laporan valid.
2. Validasi field wajib.
3. Menambahkan banyak personel.
4. Menambahkan banyak material.
5. Tidak menggunakan material.
6. Menambahkan banyak foto.
7. Upload foto gagal.
8. Mengganti foto.
9. Menghapus foto.
10. Menyimpan draft.
11. Mengirim ke Billingnesia.
12. Mengirim ke Telegram.
13. Billingnesia gagal, Telegram berhasil.
14. Telegram gagal, Billingnesia berhasil.
15. Kedua integrasi gagal.
16. Retry.
17. Idempotency.
18. Pengiriman ganda.
19. Akses laporan milik pengguna lain.
20. Regression test modul lama.

Gunakan test environment atau mock yang terisolasi untuk menguji integrasi eksternal. Jangan mengirim data uji ke sistem operasional nyata tanpa izin.

## 10. OUTPUT WAJIB

- Reporting workflow.
- Database migration.
- API documentation.
- UI implementation.
- Photo storage implementation.
- Billingnesia integration report.
- Telegram integration report.
- Outbox implementation.
- Test report.
- File changes.
- Environment variable changes.
- Deployment instructions.
- Known limitations.

## 11. ACCEPTANCE CRITERIA

Phase 4 selesai apabila:

- Laporan dapat dibuat dan disimpan.
- Multi-personel bekerja.
- Multi-material bekerja.
- NTP tercatat.
- Multi-photo bekerja.
- Storage privat.
- Status laporan akurat.
- Billingnesia memiliki status pengiriman sendiri.
- Telegram memiliki status pengiriman sendiri.
- Retry dan idempotency bekerja.
- Tidak ada dummy success.
- Test relevan berhasil.

**Jangan mengimplementasikan pembuatan tiket maintenance baru di Billingnesia.**

Jangan lanjut ke Phase 5 secara otomatis.

Laporkan hasil dan tunggu persetujuan saya.