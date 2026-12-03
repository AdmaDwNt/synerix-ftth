-- ============================================================================
-- SYNERIX FTTH — PHASE 1 SAFE ROLLBACK / FORWARD-FIX GUIDE
-- FILE        : supabase/migrations/20261204_phase1_rollback.sql
-- DESKRIPSI   : Skrip pemulihan aman TANPA menghapus data operasional baru.
--               Catatan: Jika terjadi kegagalan serius pasca deploy, prioritas
--               utama adalah memulihkan snapshot backup staging/produksi yang
--               telah teruji atau melakukan forward-fix. Skrip ini hanya melepas
--               fungsi/index baru yang mungkin memblokir kompatibilitas sementara.
-- ============================================================================

-- 1. Jangan pernah melakukan DROP TABLE pada work_logs, overtime_logs, atau tabel data baru
--    agar data yang terlanjur ditulis pasca-migrasi tidak hilang.

-- 2. Jika kode aplikasi lama sementara perlu di-rollback di staging sambil mempertahankan data,
--    hapus hanya constraint/function tambahan yang bersifat non-data:
DROP FUNCTION IF EXISTS public.fn_check_rate_limit(TEXT, INT, INT);

-- 3. JANGAN membuka kembali policy USING (true) pada tabel sensitif
--    (synerix_users, user_sessions, user_activity_audit_logs, auth_challenges, user_ingest_tokens).
--    Gunakan pemulihan snapshot backup Supabase atau forward-fix migration.
