-- ============================================================================
-- SYNERIX FTTH — PHASE 1 MIGRATION: SECURITY & DATABASE FOUNDATION
-- FILE        : supabase/migrations/20261204_phase1_security_and_schema_fix.sql
-- KETENTUAN   : NON-DESTRUKTIF (Tanpa DROP TABLE / TRUNCATE / DELETE data lama)
-- TARGET      : Uji di Supabase STAGING terlebih dahulu sebelum produksi!
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. BASELINE TABEL OPERASIONAL YANG BELUM MEMILIKI MIGRATION
-- ----------------------------------------------------------------------------

-- 1A. Tabel WORK_LOGS (Private per teknisi; Superadmin akses penuh via Server API)
CREATE TABLE IF NOT EXISTS public.work_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'MAINTENANCE_RETAIL',
    case_description TEXT NOT NULL DEFAULT '',
    resolution TEXT DEFAULT '',
    optical_power_in DOUBLE PRECISION,
    optical_power_out DOUBLE PRECISION,
    status VARCHAR(30) NOT NULL DEFAULT 'DONE',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    user_id UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL,
    created_by_username VARCHAR(100),
    related_dismantle_id UUID,
    related_ticket_id VARCHAR(100),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.work_logs
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS created_by_username VARCHAR(100),
    ADD COLUMN IF NOT EXISTS related_dismantle_id UUID,
    ADD COLUMN IF NOT EXISTS related_ticket_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_work_logs_user_id ON public.work_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_work_logs_created_by ON public.work_logs(created_by_username);
CREATE INDEX IF NOT EXISTS idx_work_logs_dismantle_id ON public.work_logs(related_dismantle_id);
CREATE INDEX IF NOT EXISTS idx_work_logs_created_at ON public.work_logs(created_at DESC);

-- 1B. Tabel OVERTIME_LOGS (Private per teknisi; Superadmin lihat & kelola semua)
CREATE TABLE IF NOT EXISTS public.overtime_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL,
    created_by_username VARCHAR(100) NOT NULL,
    ticket_number VARCHAR(100) DEFAULT 'LAINNYA',
    overtime_date DATE NOT NULL,
    start_time VARCHAR(30) NOT NULL,
    end_time VARCHAR(30) NOT NULL,
    total_hours NUMERIC(5,2) NOT NULL CHECK (total_hours > 0 AND total_hours <= 24),
    work_description TEXT NOT NULL,
    incentive_estimate NUMERIC(12,2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_overtime_logs_user_id ON public.overtime_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_overtime_logs_date ON public.overtime_logs(overtime_date DESC);

-- ----------------------------------------------------------------------------
-- 2. PENGUATAN AUTENTIKASI, SESSION HASH, TOTP, CAPTCHA, RATE LIMIT, & INGEST
-- ----------------------------------------------------------------------------

-- 2A. TOTP 2FA pada synerix_users & izinkan tidak menyimpan password eksternal permanen
ALTER TABLE public.synerix_users
    ADD COLUMN IF NOT EXISTS totp_secret_encrypted TEXT,
    ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'synerix_users'
        AND column_name = 'encrypted_billing_password' AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE public.synerix_users ALTER COLUMN encrypted_billing_password DROP NOT NULL;
    END IF;
END $$;

-- 2B. Session Token Hash, Expiry, Revocation, & Encrypted Scraper Cookie pada user_sessions
ALTER TABLE public.user_sessions
    ADD COLUMN IF NOT EXISTS token_hash TEXT,
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS revoked_reason TEXT,
    ADD COLUMN IF NOT EXISTS billingnesia_cookie_encrypted TEXT;

-- Izinkan session_token plaintext nullable setelah migrasi ke token_hash
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_sessions'
        AND column_name = 'session_token' AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE public.user_sessions ALTER COLUMN session_token DROP NOT NULL;
    END IF;
END $$;

-- Backfill aman token_hash dan expires_at dari data lama (mendukung pgcrypto di schema public atau extensions)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'digest') THEN
        SET LOCAL search_path = public, extensions;
        UPDATE public.user_sessions
        SET
            token_hash = COALESCE(token_hash, encode(digest(convert_to(session_token, 'UTF8'), 'sha256'), 'hex')),
            expires_at = COALESCE(expires_at, cookie_expires_at, created_at + INTERVAL '24 hours')
        WHERE (token_hash IS NULL AND session_token IS NOT NULL)
           OR expires_at IS NULL;
    ELSE
        UPDATE public.user_sessions
        SET expires_at = COALESCE(expires_at, cookie_expires_at, created_at + INTERVAL '24 hours')
        WHERE expires_at IS NULL;
    END IF;
END $$;

-- Validasi pasca-backfill: tidak boleh ada session aktif tanpa expires_at
DO $$
DECLARE
    missing_expiry INT;
BEGIN
    SELECT COUNT(*) INTO missing_expiry FROM public.user_sessions WHERE expires_at IS NULL;
    IF missing_expiry > 0 THEN
        RAISE EXCEPTION 'Backfill validation failed: % user_sessions still have NULL expires_at', missing_expiry;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_token_hash_unique
    ON public.user_sessions(token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires ON public.user_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_user_sessions_revoked ON public.user_sessions(revoked_at);

-- 2C. Tabel Token Ingest Bookmarklet Per-User (Hash only, scoped dismantle:ingest)
CREATE TABLE IF NOT EXISTS public.user_ingest_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.synerix_users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    token_prefix VARCHAR(16) NOT NULL,
    label VARCHAR(100) NOT NULL DEFAULT 'Bookmarklet HP',
    scopes TEXT[] NOT NULL DEFAULT ARRAY['dismantle:ingest'],
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    revoked_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ,
    created_by UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingest_tokens_user_id ON public.user_ingest_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_ingest_tokens_hash ON public.user_ingest_tokens(token_hash);

-- 2D. Tabel Tantangan Server-Side (CAPTCHA Challenge dengan TTL & Single-Use)
CREATE TABLE IF NOT EXISTS public.auth_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    challenge_type VARCHAR(30) NOT NULL DEFAULT 'CAPTCHA',
    identifier VARCHAR(150),
    ip_address VARCHAR(50),
    answer_hash TEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_expires ON public.auth_challenges(expires_at);

-- 2E. Tabel & RPC Rate Limiting Persisten (Serverless-Safe)
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    bucket_key VARCHAR(200) PRIMARY KEY,
    request_count INT NOT NULL DEFAULT 1,
    window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.fn_check_rate_limit(
    p_bucket_key TEXT,
    p_limit INT,
    p_window_seconds INT
)
RETURNS TABLE(allowed BOOLEAN, current_count INT, reset_after_seconds INT)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_count INT;
    v_window_start TIMESTAMPTZ;
    v_reset INT;
BEGIN
    INSERT INTO public.rate_limit_buckets(bucket_key, request_count, window_start, updated_at)
    VALUES (p_bucket_key, 1, v_now, v_now)
    ON CONFLICT (bucket_key) DO UPDATE
    SET
        request_count = CASE
            WHEN public.rate_limit_buckets.window_start + (p_window_seconds || ' seconds')::INTERVAL <= v_now
            THEN 1
            ELSE public.rate_limit_buckets.request_count + 1
        END,
        window_start = CASE
            WHEN public.rate_limit_buckets.window_start + (p_window_seconds || ' seconds')::INTERVAL <= v_now
            THEN v_now
            ELSE public.rate_limit_buckets.window_start
        END,
        updated_at = v_now
    RETURNING rate_limit_buckets.request_count, rate_limit_buckets.window_start
    INTO v_count, v_window_start;

    v_reset := GREATEST(0, CEIL(EXTRACT(EPOCH FROM (v_window_start + (p_window_seconds || ' seconds')::INTERVAL - v_now)))::INT);
    allowed := (v_count <= p_limit);
    current_count := v_count;
    reset_after_seconds := v_reset;
    RETURN NEXT;
END;
$$;

-- 2F. Audit Log: Ubah FK user_id agar log TIDAK terhapus saat user dihapus
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_schema = 'public'
          AND table_name = 'user_activity_audit_logs'
          AND constraint_name = 'user_activity_audit_logs_user_id_fkey'
    ) THEN
        ALTER TABLE public.user_activity_audit_logs
            DROP CONSTRAINT user_activity_audit_logs_user_id_fkey;
    END IF;
    ALTER TABLE public.user_activity_audit_logs
        ADD CONSTRAINT user_activity_audit_logs_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES public.synerix_users(id) ON DELETE SET NULL;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 3. PENYELARASAN SCHEMA TABEL OPERASIONAL V2 (NON-DESTRUKTIF)
--    Menjamin tabel dasar ada bila staging belum menjalankan schema_update_v2
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.scraper_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_name VARCHAR(50) NOT NULL UNIQUE DEFAULT 'BILLINGNESIA',
    base_url TEXT NOT NULL DEFAULT 'https://billing.at-in.net',
    search_endpoint TEXT DEFAULT '/admin/pelanggan/tablePelanggan',
    dismantle_endpoint TEXT DEFAULT '/admin/tiket/tableTiket',
    detail_endpoint TEXT DEFAULT '/admin/pelanggan/detail',
    ticket_detail_endpoint TEXT DEFAULT '/admin/tiket/detailtiket',
    timeout_ms INT NOT NULL DEFAULT 30000,
    request_interval_ms INT NOT NULL DEFAULT 500,
    auth_credentials JSONB DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_tested_at TIMESTAMPTZ,
    last_test_status VARCHAR(20),
    last_test_message TEXT,
    updated_by VARCHAR(100),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.scraper_staging (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id VARCHAR(100),
    customer_id VARCHAR(100) NOT NULL,
    customer_name VARCHAR(150) NOT NULL,
    phone_number VARCHAR(50),
    address TEXT,
    cluster_name VARCHAR(100) DEFAULT 'AREA-OPERASIONAL',
    device_type VARCHAR(100) DEFAULT 'ONT + Adaptor',
    notes TEXT,
    staging_status VARCHAR(20) NOT NULL DEFAULT 'NEW',
    target_destination VARCHAR(20),
    is_dispatched BOOLEAN NOT NULL DEFAULT FALSE,
    dispatched_at TIMESTAMPTZ,
    raw_payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.feature_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key VARCHAR(80) NOT NULL UNIQUE,
    label VARCHAR(150) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'LAYANAN',
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    description TEXT,
    updated_by VARCHAR(100),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.login_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    identifier VARCHAR(150) NOT NULL,
    ip_address VARCHAR(50) NOT NULL,
    failed_count INT NOT NULL DEFAULT 1,
    locked_until TIMESTAMPTZ,
    requires_captcha BOOLEAN NOT NULL DEFAULT FALSE,
    requires_2fa BOOLEAN NOT NULL DEFAULT FALSE,
    last_attempt_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.blocked_ips (
    ip_address VARCHAR(50) PRIMARY KEY,
    reason TEXT NOT NULL,
    risk_level VARCHAR(20) NOT NULL DEFAULT 'WARNING',
    blocked_by VARCHAR(100) DEFAULT 'SYSTEM_FIREWALL',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.noc_sheets (
    id VARCHAR(100) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name VARCHAR(150) NOT NULL,
    columns JSONB NOT NULL DEFAULT '["ID Tiket", "Pelanggan", "Keterangan"]'::jsonb,
    rows JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notion_notes (
    id VARCHAR(100) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    title VARCHAR(200) NOT NULL,
    category VARCHAR(50) DEFAULT 'UMUM',
    blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
    tags TEXT[] DEFAULT ARRAY[]::TEXT[],
    is_pinned BOOLEAN DEFAULT FALSE,
    updated_by VARCHAR(100),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.wa_templates (
    id VARCHAR(100) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    category VARCHAR(50) NOT NULL DEFAULT 'KONFIRMASI PELANGGAN',
    title VARCHAR(150) NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.shift_ticket_reports (
    id VARCHAR(100) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    staff_name VARCHAR(150) NOT NULL,
    shift VARCHAR(50) NOT NULL,
    date_str VARCHAR(100) NOT NULL DEFAULT '',
    date_raw DATE NOT NULL DEFAULT CURRENT_DATE,
    tickets_received INT NOT NULL DEFAULT 0,
    tickets_handled INT NOT NULL DEFAULT 0,
    notes TEXT,
    ticket_list JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3A. noc_sheets: Shared resource berizin
ALTER TABLE public.noc_sheets
    ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(100) DEFAULT 'Staff NOC',
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL;

-- 3B. notion_notes: Private per user + opsi is_shared
ALTER TABLE public.notion_notes
    ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
    ADD COLUMN IF NOT EXISTS content_blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS author VARCHAR(100) DEFAULT 'Staff NOC',
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_shared BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.notion_notes
SET content_blocks = blocks
WHERE (content_blocks IS NULL OR content_blocks = '[]'::jsonb)
  AND blocks IS NOT NULL AND blocks <> '[]'::jsonb;

UPDATE public.notion_notes
SET author = updated_by
WHERE (author IS NULL OR author = 'Staff NOC') AND updated_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notion_notes_user_id ON public.notion_notes(user_id);
CREATE INDEX IF NOT EXISTS idx_notion_notes_shared ON public.notion_notes(is_shared);

-- 3C. shift_ticket_reports (/tickets/history): Shared resource tim berizin
ALTER TABLE public.shift_ticket_reports
    ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
    ALTER COLUMN date_str SET DEFAULT '',
    ADD COLUMN IF NOT EXISTS report_date DATE DEFAULT CURRENT_DATE,
    ADD COLUMN IF NOT EXISTS report_time VARCHAR(30) DEFAULT '',
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.synerix_users(id) ON DELETE SET NULL;

UPDATE public.shift_ticket_reports
SET report_date = date_raw
WHERE report_date IS NULL AND date_raw IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shift_ticket_reports_date ON public.shift_ticket_reports(report_date DESC);

-- 3D. wa_templates: Shared resource berizin
ALTER TABLE public.wa_templates
    ALTER COLUMN id SET DEFAULT gen_random_uuid()::text,
    ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(100) DEFAULT 'Staff NOC';

-- 3E. feature_flags: Tambah kolom is_beta agar konsisten dengan UI Settings
ALTER TABLE public.feature_flags
    ADD COLUMN IF NOT EXISTS is_beta BOOLEAN NOT NULL DEFAULT TRUE;

-- 3F. scraper_staging: Tambah staged_at & duplication_reason agar selaras dengan API
ALTER TABLE public.scraper_staging
    ADD COLUMN IF NOT EXISTS staged_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS duplication_reason TEXT;

UPDATE public.scraper_staging
SET staged_at = COALESCE(staged_at, created_at, NOW())
WHERE staged_at IS NULL;

-- ----------------------------------------------------------------------------
-- 4. SUPABASE STORAGE: PRIVATE BUCKET UNTUK DOKUMENTASI FOTO PEKERJAAN
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('ticket-activities', 'ticket-activities', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- ----------------------------------------------------------------------------
-- 5. PENUTUPAN SELURUH POLICY RLS TERBUKA (FAIL-CLOSED UNTUK ANON/PUBLIC)
--    Catatan: Seluruh akses aplikasi menggunakan Server API dengan
--    SUPABASE_SERVICE_ROLE_KEY dan memvalidasi session + permission + ownership
--    secara eksplisit sebelum membaca/menulis ke tabel.
-- ----------------------------------------------------------------------------

-- Aktifkan RLS pada semua tabel
ALTER TABLE public.synerix_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_ingest_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_ips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scraper_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scraper_staging ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.overtime_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_activity_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notion_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.noc_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_ticket_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dismantle_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.joint_boxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.joint_box_splices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kml_layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.odp_ports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gis_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_leave_requests ENABLE ROW LEVEL SECURITY;

-- Hapus seluruh policy terbuka USING (true) dari migrasi lama
DROP POLICY IF EXISTS "Server Access Users" ON public.synerix_users;
DROP POLICY IF EXISTS "Server Access Sessions" ON public.user_sessions;
DROP POLICY IF EXISTS "Server Access Reports" ON public.ticket_activity_reports;
DROP POLICY IF EXISTS "Server Access Audit" ON public.user_activity_audit_logs;
DROP POLICY IF EXISTS "Allow server access to scraper_configs" ON public.scraper_configs;
DROP POLICY IF EXISTS "Allow server access to scraper_staging" ON public.scraper_staging;
DROP POLICY IF EXISTS "Allow server access to feature_flags" ON public.feature_flags;
DROP POLICY IF EXISTS "Allow server access to login_attempts" ON public.login_attempts;
DROP POLICY IF EXISTS "Allow server access to blocked_ips" ON public.blocked_ips;
DROP POLICY IF EXISTS "Allow server access to noc_sheets" ON public.noc_sheets;
DROP POLICY IF EXISTS "Allow server access to notion_notes" ON public.notion_notes;
DROP POLICY IF EXISTS "Allow server access to wa_templates" ON public.wa_templates;
DROP POLICY IF EXISTS "Allow server access to shift_ticket_reports" ON public.shift_ticket_reports;

DROP POLICY IF EXISTS "Public Read Dismantle Tasks" ON public.dismantle_tasks;
DROP POLICY IF EXISTS "Public Insert Dismantle Tasks" ON public.dismantle_tasks;
DROP POLICY IF EXISTS "Public Update Dismantle Tasks" ON public.dismantle_tasks;
DROP POLICY IF EXISTS "Public Delete Dismantle Tasks" ON public.dismantle_tasks;

DROP POLICY IF EXISTS "Public Read Joint Boxes" ON public.joint_boxes;
DROP POLICY IF EXISTS "Public Insert Joint Boxes" ON public.joint_boxes;
DROP POLICY IF EXISTS "Public Update Joint Boxes" ON public.joint_boxes;
DROP POLICY IF EXISTS "Public Delete Joint Boxes" ON public.joint_boxes;

DROP POLICY IF EXISTS "Public Read Splices" ON public.joint_box_splices;
DROP POLICY IF EXISTS "Public Insert Splices" ON public.joint_box_splices;
DROP POLICY IF EXISTS "Public Update Splices" ON public.joint_box_splices;
DROP POLICY IF EXISTS "Public Delete Splices" ON public.joint_box_splices;

DROP POLICY IF EXISTS "Public Read Kml Layers" ON public.kml_layers;
DROP POLICY IF EXISTS "Public Insert Kml Layers" ON public.kml_layers;
DROP POLICY IF EXISTS "Public Update Kml Layers" ON public.kml_layers;
DROP POLICY IF EXISTS "Public Delete Kml Layers" ON public.kml_layers;

DROP POLICY IF EXISTS "Public Read Network Nodes" ON public.network_nodes;
DROP POLICY IF EXISTS "Public Insert Network Nodes" ON public.network_nodes;
DROP POLICY IF EXISTS "Public Update Network Nodes" ON public.network_nodes;
DROP POLICY IF EXISTS "Public Delete Network Nodes" ON public.network_nodes;

DROP POLICY IF EXISTS "Public Read Network Lines" ON public.network_lines;
DROP POLICY IF EXISTS "Public Insert Network Lines" ON public.network_lines;
DROP POLICY IF EXISTS "Public Update Network Lines" ON public.network_lines;
DROP POLICY IF EXISTS "Public Delete Network Lines" ON public.network_lines;

DROP POLICY IF EXISTS "Public Read ODP Ports" ON public.odp_ports;
DROP POLICY IF EXISTS "Public Insert ODP Ports" ON public.odp_ports;
DROP POLICY IF EXISTS "Public Update ODP Ports" ON public.odp_ports;
DROP POLICY IF EXISTS "Public Delete ODP Ports" ON public.odp_ports;

DROP POLICY IF EXISTS "Public Read GIS Audit" ON public.gis_audit_logs;
DROP POLICY IF EXISTS "Public Insert GIS Audit" ON public.gis_audit_logs;

DROP POLICY IF EXISTS "Public Read Shift Rosters" ON public.shift_rosters;
DROP POLICY IF EXISTS "Public Insert Shift Rosters" ON public.shift_rosters;
DROP POLICY IF EXISTS "Public Update Shift Rosters" ON public.shift_rosters;
DROP POLICY IF EXISTS "Public Delete Shift Rosters" ON public.shift_rosters;

DROP POLICY IF EXISTS "Public Read Shift Leaves" ON public.shift_leave_requests;
DROP POLICY IF EXISTS "Public Insert Shift Leaves" ON public.shift_leave_requests;
DROP POLICY IF EXISTS "Public Update Shift Leaves" ON public.shift_leave_requests;
DROP POLICY IF EXISTS "Public Delete Shift Leaves" ON public.shift_leave_requests;

-- Juga hapus policy anon pada work_logs jika pernah dibuat manual di dashboard
DROP POLICY IF EXISTS "Public Read Work Logs" ON public.work_logs;
DROP POLICY IF EXISTS "Public Insert Work Logs" ON public.work_logs;
DROP POLICY IF EXISTS "Public Update Work Logs" ON public.work_logs;
DROP POLICY IF EXISTS "Public Delete Work Logs" ON public.work_logs;
DROP POLICY IF EXISTS "Enable read access for all users" ON public.work_logs;
DROP POLICY IF EXISTS "Enable insert for all users" ON public.work_logs;
DROP POLICY IF EXISTS "Enable update for all users" ON public.work_logs;
DROP POLICY IF EXISTS "Enable delete for all users" ON public.work_logs;

-- Dengan RLS aktif dan tanpa policy permisif untuk role `anon` / `authenticated`,
-- seluruh akses langsung dari browser menggunakan ANON_KEY ditolak secara default (fail-closed).
-- Tambahkan policy eksplisit deny untuk dokumentasi & kejelasan audit:
DO $$
DECLARE
    tbl TEXT;
    tables TEXT[] := ARRAY[
        'synerix_users', 'user_sessions', 'user_activity_audit_logs', 'user_ingest_tokens',
        'auth_challenges', 'rate_limit_buckets', 'login_attempts', 'blocked_ips',
        'scraper_configs', 'scraper_staging', 'feature_flags',
        'work_logs', 'overtime_logs', 'ticket_activity_reports', 'notion_notes',
        'noc_sheets', 'wa_templates', 'shift_ticket_reports',
        'dismantle_tasks', 'joint_boxes', 'joint_box_splices',
        'kml_layers', 'network_nodes', 'network_lines', 'odp_ports', 'gis_audit_logs',
        'shift_rosters', 'shift_leave_requests'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Deny direct client access" ON public.%I;', tbl);
        EXECUTE format('CREATE POLICY "Deny direct client access" ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);', tbl);
    END LOOP;
END $$;
