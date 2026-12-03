/**
 * ============================================================================
 * MODUL       : Next.js Security Middleware & Route Guard
 * FILE        : src/middleware.ts
 * DESKRIPSI   : Menjaga akses halaman UI dan meneruskan otorisasi server-side
 *               pada setiap API route. Dilengkapi Open-Redirect protection.
 * ============================================================================
 */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const SESSION_COOKIE_NAME = "synerix_session";

// Daftar rute publik yang memang boleh diakses tanpa cookie sesi browser
const PUBLIC_PATHS = [
    "/login",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/captcha",
    // Endpoint bookmarklet HP memverifikasi token ingest scoped per-user di dalam route handler
    "/api/dismantles/ingest",
    "/api/dismantle/ingest",
    "/favicon.ico",
    "/icon.png",
    "/apple-icon.png",
];

export function middleware(req: NextRequest) {
    const { pathname, search } = req.nextUrl;

    if (
        pathname.startsWith("/_next") ||
        pathname.startsWith("/images") ||
        pathname.startsWith("/static") ||
        pathname.includes(".")
    ) {
        return NextResponse.next();
    }

    const isPublicPath = PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
    const sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const hasCookieToken = Boolean(sessionToken && sessionToken.trim().length >= 16);

    if (hasCookieToken && pathname === "/login") {
        const rawFrom = req.nextUrl.searchParams.get("from") || "/";
        const safeDest = rawFrom.startsWith("/") && !rawFrom.startsWith("//") ? rawFrom : "/";
        return NextResponse.redirect(new URL(safeDest, req.url));
    }

    if (!hasCookieToken && !isPublicPath) {
        if (pathname.startsWith("/api/")) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Sesi login tidak ditemukan. Silakan login terlebih dahulu.",
                },
                { status: 401 }
            );
        }

        const loginUrl = new URL("/login", req.url);
        const safeFrom = `${pathname}${search}`;
        if (safeFrom.startsWith("/") && !safeFrom.startsWith("//")) {
            loginUrl.searchParams.set("from", safeFrom);
        }
        return NextResponse.redirect(loginUrl);
    }

    return NextResponse.next();
}

export const config = {
    matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
