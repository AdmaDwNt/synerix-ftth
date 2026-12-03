# PHASE 5 — UI/UX REFINEMENT
## SYNERIX FTTH

Berdasarkan hasil Phase 4 yang telah disetujui, lakukan penyempurnaan UI/UX seluruh aplikasi.

**Tujuan:** Menghasilkan pengalaman penggunaan yang profesional, konsisten, intuitif, dan nyaman untuk operasional teknisi maupun administrator.

## 1. PRINSIP DESAIN

Pertahankan identitas visual SYNERIX FTTH.

Karakter:

- Enterprise.
- Modern.
- Minimalis.
- Profesional.
- Clean.
- Konsisten.
- Responsif.

Hindari:

- Futuristic berlebihan.
- Neon dan glow berlebihan.
- Gradient yang tidak diperlukan.
- Shadow terlalu tebal.
- Card berlebihan.
- Dekorasi tanpa fungsi.
- Tampilan seperti template dashboard generik.

Periksa `DESIGN.md` dan implementasi design token sebelum melakukan perubahan.

## 2. UI/UX AUDIT

Audit seluruh halaman:

- Dashboard.
- Work Logs.
- Mapping / GIS.
- Dismantles.
- Core Guide.
- Shift Management.
- Overtime.
- Notes.
- Ticket History.
- Ticket Activity Reporting.
- Admin Management.
- Settings.
- Halaman lain yang masih aktif.

Identifikasi:

- Layout tidak konsisten.
- Komponen duplikat.
- Navigasi membingungkan.
- Form terlalu padat.
- Tabel sulit dibaca.
- Hierarki informasi buruk.
- Tombol tidak jelas.
- Modal tidak konsisten.
- Responsivitas buruk.
- Loading dan error state tidak jelas.

## 3. COMPONENT CONSISTENCY

Periksa dan rapikan komponen bersama:

- Button.
- Input.
- Select.
- Textarea.
- Modal.
- Dialog.
- Dropdown.
- Table.
- Badge.
- Tooltip.
- Toast / notification.
- Pagination.
- Search.
- Filter.
- Date picker.

Gunakan komponen yang sudah tersedia apabila memungkinkan.

Jangan membuat komponen baru yang menduplikasi fungsi komponen lama.

## 4. FORM EXPERIENCE

Semua form penting harus memiliki:

- Label yang jelas.
- Validasi yang mudah dipahami.
- Error message dekat dengan field.
- Required indicator.
- Loading state.
- Submit state.
- Pencegahan double submit.
- Konfirmasi untuk aksi destruktif.
- Penanganan kegagalan.

Form teknisi harus nyaman digunakan di perangkat mobile.

## 5. TABLE DAN DATA PRESENTATION

Perbaiki:

- Hierarki informasi.
- Alignment.
- Spacing.
- Density.
- Search.
- Filter.
- Pagination.
- Empty state.
- Loading state.
- Mobile layout.

Jangan memaksakan tabel desktop pada layar kecil apabila lebih baik menggunakan layout alternatif.

## 6. NOTIFICATION SYSTEM

Gunakan sistem notifikasi aplikasi yang konsisten.

Minimal mendukung:

- Success.
- Error.
- Warning.
- Information.
- Loading / processing.

Kurangi `alert()`, `confirm()`, dan `prompt()` bawaan browser.

Untuk tindakan destruktif, gunakan confirmation dialog yang informatif.

Jangan menampilkan notifikasi sukses sebelum operasi benar-benar berhasil.

## 7. LIGHT DAN DARK MODE

Jika aplikasi sudah mendukung light dan dark mode:

- Pastikan seluruh halaman konsisten.
- Periksa kontras teks.
- Periksa border dan surface.
- Periksa modal.
- Periksa tabel.
- Periksa dropdown.
- Periksa toast.
- Periksa status badge.

Jangan membuat dark mode hanya dengan membalik warna secara otomatis tanpa memperhatikan keterbacaan.

## 8. RESPONSIVE DESIGN

Uji minimal:

- Mobile kecil.
- Mobile standar.
- Tablet.
- Desktop.

Prioritaskan kebutuhan teknisi yang mengakses aplikasi melalui smartphone.

Pastikan:

- Tidak ada horizontal overflow yang tidak diperlukan.
- Navigasi mudah digunakan.
- Form tidak terpotong.
- Modal dapat diakses.
- Tombol cukup besar.
- Tabel memiliki strategi tampilan mobile.
- Foto dapat dilihat dengan baik.

## 9. ACCESSIBILITY

Perhatikan:

- Semantic HTML.
- Label input.
- Keyboard navigation.
- Focus state.
- Kontras warna.
- Accessible dialog.
- Alt text.
- Screen reader labels.

## 10. REGRESSION

Jangan sampai perubahan UI merusak:

- API.
- Business logic.
- Authentication.
- Permission.
- Data isolation.
- Upload.
- Integrasi.
- Navigasi.
- Fitur operasional.

Periksa seluruh interaksi utama setelah perubahan.

## 11. OUTPUT WAJIB

- UI/UX audit report.
- Daftar halaman yang diperbaiki.
- Daftar komponen yang diperbaiki.
- Screenshot before/after jika memungkinkan.
- Responsive test report.
- Accessibility findings.
- Regression test report.
- Daftar file yang berubah.

## 12. ACCEPTANCE CRITERIA

Phase 5 selesai apabila:

- Desain konsisten.
- Navigasi jelas.
- Form mudah digunakan.
- Tabel mudah dibaca.
- Notifikasi konsisten.
- Mobile responsive.
- Light/dark mode konsisten jika tersedia.
- Tidak ada regresi fungsional.
- Test relevan berhasil.

Jangan lanjut ke Phase 6 secara otomatis.

Laporkan hasil dan tunggu persetujuan saya.