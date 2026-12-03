/**
 * ============================================================================
 * MODUL       : Autentikasi Pengguna (UI)
 * FILE        : src/app/login/page.tsx
 * DESKRIPSI   : Halaman login modern Synerix-FTTH selaras dengan Asterix Clean Light Theme.
 *               Dilengkapi Progressive Lockout, Server-Side CAPTCHA Challenge,
 *               dan verifikasi 2FA TOTP Authenticator.
 * ============================================================================
 */

"use client";

import { useState, useEffect, useTransition, Suspense, useCallback } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
    Lock,
    User,
    Eye,
    EyeOff,
    ShieldCheck,
    AlertCircle,
    Loader2,
    ArrowRight,
    CheckCircle2,
    Server,
    ShieldAlert,
    KeyRound,
    RefreshCw,
} from "lucide-react";

interface LoginResponse {
    success: boolean;
    error?: string;
    lockedOut?: boolean;
    rateLimited?: boolean;
    remainingSeconds?: number;
    requiresCaptcha?: boolean;
    requires2faChallenge?: boolean;
    user?: {
        id: string;
        username: string;
        full_name: string;
        role: "superadmin" | "technician" | "viewer";
        allowed_routes: string[];
    };
}

const AUTH_STEPS = [
    "Menghubungkan ke server Billingnesia...",
    "Memverifikasi kredensial akun...",
    "Mempersiapkan sesi kerja terisolasi...",
    "Berhasil! Mengalihkan ke sistem...",
];

function LoginFormContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const rawFrom = searchParams.get("from") || "/work-logs";
    const destination = rawFrom.startsWith("/") && !rawFrom.startsWith("//") ? rawFrom : "/work-logs";

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    // Server-Side CAPTCHA State
    const [requiresCaptcha, setRequiresCaptcha] = useState(false);
    const [captchaChallengeId, setCaptchaChallengeId] = useState("");
    const [captchaQuestion, setCaptchaQuestion] = useState("");
    const [captchaInput, setCaptchaInput] = useState("");
    const [loadingCaptcha, setLoadingCaptcha] = useState(false);

    // 2FA TOTP State (hanya jika akun telah mengaktifkan 2FA Authenticator)
    const [requires2fa, setRequires2fa] = useState(false);
    const [otpCode, setOtpCode] = useState("");

    const [lockoutSeconds, setLockoutSeconds] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [authStepIndex, setAuthStepIndex] = useState(0);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isSuccess, setIsSuccess] = useState(false);
    const [, startTransition] = useTransition();

    const loadServerCaptcha = useCallback(async () => {
        setLoadingCaptcha(true);
        setCaptchaInput("");
        try {
            const res = await fetch("/api/auth/captcha", { cache: "no-store" });
            const json = await res.json();
            if (json.success && json.challengeId) {
                setCaptchaChallengeId(json.challengeId);
                setCaptchaQuestion(json.question);
            }
        } catch {
            setErrorMessage("Gagal memuat tantangan CAPTCHA dari server.");
        } finally {
            setLoadingCaptcha(false);
        }
    }, []);

    useEffect(() => {
        if (lockoutSeconds <= 0) return;
        const timer = setInterval(() => {
            setLockoutSeconds((prev) => {
                if (prev <= 1) {
                    clearInterval(timer);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [lockoutSeconds]);

    const handleLoginSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMessage(null);

        if (lockoutSeconds > 0) {
            setErrorMessage(`Akun atau IP Anda terkunci sementara. Silakan tunggu ${lockoutSeconds} detik.`);
            return;
        }

        const cleanUsername = username.trim();
        const cleanPassword = password.trim();

        if (!cleanUsername || !cleanPassword) {
            setErrorMessage("Silakan masukkan username dan password Billingnesia Anda.");
            return;
        }

        if (requiresCaptcha && (!captchaChallengeId || !captchaInput.trim())) {
            setErrorMessage("Silakan lengkapi jawaban verifikasi CAPTCHA.");
            return;
        }

        if (requires2fa && !/^\d{6}$/.test(otpCode.trim())) {
            setErrorMessage("Masukkan 6 digit kode TOTP Authenticator Anda.");
            return;
        }

        setIsLoading(true);
        setAuthStepIndex(0);

        const timer1 = setTimeout(() => setAuthStepIndex(1), 500);
        const timer2 = setTimeout(() => setAuthStepIndex(2), 1200);

        try {
            const res = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    username: cleanUsername,
                    password: cleanPassword,
                    captchaChallengeId: requiresCaptcha ? captchaChallengeId : undefined,
                    captchaAnswer: requiresCaptcha ? captchaInput.trim() : undefined,
                    twoFactorOtp: requires2fa ? otpCode.trim() : undefined,
                }),
            });

            clearTimeout(timer1);
            clearTimeout(timer2);

            const json: LoginResponse = await res.json();

            if (!res.ok || !json.success) {
                if ((json.lockedOut || json.rateLimited) && json.remainingSeconds) {
                    setLockoutSeconds(json.remainingSeconds);
                }

                if (json.requiresCaptcha) {
                    setRequiresCaptcha(true);
                    await loadServerCaptcha();
                }

                if (json.requires2faChallenge) {
                    setRequires2fa(true);
                }

                throw new Error(json.error || "Email atau password salah.");
            }

            setAuthStepIndex(3);
            setIsSuccess(true);

            setTimeout(() => {
                startTransition(() => {
                    router.push(destination);
                    router.refresh();
                });
            }, 800);
        } catch (err) {
            clearTimeout(timer1);
            clearTimeout(timer2);
            setIsLoading(false);
            setAuthStepIndex(0);
            setErrorMessage(err instanceof Error ? err.message : "Terjadi kesalahan saat menghubungi server.");
        }
    };

    const formatLockoutTime = (secs: number) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}:${s < 10 ? "0" : ""}${s}`;
    };

    return (
        <div className="min-h-screen w-full flex items-center justify-center p-4 sm:p-6 lg:p-8 bg-[#F8FAFC] text-slate-900 relative overflow-hidden select-none">
            <div className="w-full max-w-md relative z-10">
                <div className="flex flex-col items-center text-center mb-6">
                    <div className="mb-4 px-6 py-3 rounded-2xl bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 shadow-lg shadow-slate-900/20 border border-slate-700/50">
                        <Image
                            src="/images/logo-synerix.png"
                            alt="Synerix FTTH"
                            width={180}
                            height={45}
                            className="h-9 sm:h-11 w-auto object-contain"
                            priority
                        />
                    </div>

                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-50 border border-teal-200/80 text-teal-800 text-xs font-semibold tracking-wide mb-2">
                        <Server className="w-3.5 h-3.5 text-teal-600" />
                        <span>FTTH Field Operations &amp; NOC Console</span>
                    </div>

                    <h1 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">
                        Masuk ke Sesi Kerja
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-xs">
                        Gunakan akun Billingnesia resmi untuk sinkronisasi otomatis tiket &amp; jadwal.
                    </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xl shadow-slate-200/50 p-6 sm:p-8 backdrop-blur-md">
                    {lockoutSeconds > 0 && (
                        <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
                            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-bold">Keamanan Akun Terkunci Sementara</p>
                                <p className="text-[11px] text-rose-700 mt-0.5">
                                    Terlalu banyak percobaan gagal. Silakan tunggu:{" "}
                                    <span className="font-mono font-bold text-rose-900 text-sm">
                                        {formatLockoutTime(lockoutSeconds)}
                                    </span>
                                </p>
                            </div>
                        </div>
                    )}

                    {errorMessage && lockoutSeconds === 0 && (
                        <div className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div className="leading-relaxed">
                                <span className="font-bold">Akses Ditolak: </span>
                                {errorMessage}
                            </div>
                        </div>
                    )}

                    {isLoading && (
                        <div className="mb-5 p-3.5 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-900 text-xs flex items-center gap-3">
                            <Loader2 className="w-4 h-4 text-teal-600 animate-spin shrink-0" />
                            <span className="font-medium">{AUTH_STEPS[authStepIndex]}</span>
                        </div>
                    )}

                    <form onSubmit={handleLoginSubmit} className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                                Username Billingnesia
                            </label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                                    <User className="h-4 w-4" />
                                </div>
                                <input
                                    type="text"
                                    value={username}
                                    onChange={(e) => setUsername(e.target.value)}
                                    placeholder="Contoh: teknisi_01"
                                    disabled={isLoading || isSuccess || lockoutSeconds > 0}
                                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 transition-all disabled:opacity-50"
                                    required
                                    autoComplete="username"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                                Password
                            </label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                                    <Lock className="h-4 w-4" />
                                </div>
                                <input
                                    type={showPassword ? "text" : "password"}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••••••"
                                    disabled={isLoading || isSuccess || lockoutSeconds > 0}
                                    className="w-full pl-10 pr-11 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 transition-all disabled:opacity-50"
                                    required
                                    autoComplete="current-password"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    tabIndex={-1}
                                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 transition-colors"
                                >
                                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                            </div>
                        </div>

                        {requiresCaptcha && (
                            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                                <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                                    <span className="flex items-center gap-1.5">
                                        <ShieldCheck className="w-4 h-4 text-amber-700" />
                                        Verifikasi Keamanan (CAPTCHA)
                                    </span>
                                    <button
                                        type="button"
                                        onClick={loadServerCaptcha}
                                        disabled={loadingCaptcha}
                                        className="text-amber-700 hover:text-amber-900 inline-flex items-center gap-1 text-[11px]"
                                    >
                                        <RefreshCw className={`w-3 h-3 ${loadingCaptcha ? "animate-spin" : ""}`} /> Ganti
                                    </button>
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className="px-3 py-1.5 bg-white border border-amber-300 rounded-lg font-mono font-black text-amber-900 tracking-widest text-sm shadow-2xs select-none shrink-0">
                                        {loadingCaptcha ? "..." : captchaQuestion || "Memuat..."}
                                    </div>
                                    <input
                                        type="number"
                                        value={captchaInput}
                                        onChange={(e) => setCaptchaInput(e.target.value)}
                                        placeholder="Jawaban angka"
                                        disabled={isLoading || isSuccess || lockoutSeconds > 0}
                                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500"
                                        required
                                    />
                                </div>
                            </div>
                        )}

                        {requires2fa && (
                            <div className="p-3.5 rounded-xl bg-teal-50/80 border border-teal-200 space-y-2">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900">
                                    <KeyRound className="w-4 h-4 text-teal-700" />
                                    Verifikasi 2FA Authenticator (TOTP)
                                </div>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                                    placeholder="Masukkan 6 Digit Kode"
                                    disabled={isLoading || isSuccess || lockoutSeconds > 0}
                                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-center font-mono font-bold tracking-widest text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    required
                                />
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={isLoading || isSuccess || lockoutSeconds > 0}
                            className={`w-full mt-2 py-2.5 px-4 rounded-xl font-bold text-sm text-white shadow-md transition-all flex items-center justify-center gap-2 ${
                                isSuccess
                                    ? "bg-emerald-600 hover:bg-emerald-600"
                                    : lockoutSeconds > 0
                                    ? "bg-slate-400 cursor-not-allowed"
                                    : "bg-teal-700 hover:bg-teal-800 active:scale-[0.99] shadow-teal-700/20"
                            } disabled:opacity-70 disabled:cursor-not-allowed`}
                        >
                            {isSuccess ? (
                                <>
                                    <CheckCircle2 className="w-4 h-4" />
                                    <span>Berhasil Masuk</span>
                                </>
                            ) : lockoutSeconds > 0 ? (
                                <>
                                    <Lock className="w-4 h-4" />
                                    <span>Terkunci ({formatLockoutTime(lockoutSeconds)})</span>
                                </>
                            ) : isLoading ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Memproses...</span>
                                </>
                            ) : (
                                <>
                                    <span>Masuk ke Konsol</span>
                                    <ArrowRight className="w-4 h-4" />
                                </>
                            )}
                        </button>
                    </form>

                    <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-medium">
                        <span className="flex items-center gap-1 text-slate-500">
                            <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                            Sesi Terisolasi &amp; Anti-Intrusi
                        </span>
                        <span>Synerix v2.0</span>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function LoginPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen w-full flex items-center justify-center bg-[#F8FAFC]">
                    <div className="flex flex-col items-center gap-3">
                        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
                        <p className="text-xs font-semibold text-slate-500">Memuat Gerbang Autentikasi...</p>
                    </div>
                </div>
            }
        >
            <LoginFormContent />
        </Suspense>
    );
}
