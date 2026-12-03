import type { SynerixUser } from "@/lib/auth/session";

export type ResourceKey =
    | "work_logs"
    | "overtime"
    | "gis"
    | "dismantles"
    | "shifts"
    | "core_guide"
    | "noc_sheets"
    | "notion_notes"
    | "ticket_history"
    | "wa_templates"
    | "ticket_activity_reports"
    | "scraper_read"
    | "admin_users"
    | "audit_logs"
    | "settings"
    | "feature_flags_write";

export type ActionType = "read" | "write" | "delete" | "manage";

const RESOURCE_ROUTE_MAP: Record<ResourceKey, string | null> = {
    work_logs: "/work-logs",
    overtime: "/overtime",
    gis: "/mapping",
    dismantles: "/dismantles",
    shifts: "/shifts",
    core_guide: "/core-guide",
    noc_sheets: "/notes",
    notion_notes: "/notes",
    ticket_history: "/tickets/history",
    wa_templates: null, // tersedia untuk seluruh pengguna aktif terautentikasi
    ticket_activity_reports: "/work-logs",
    scraper_read: null, // dipakai pada modal work-logs / dismantles / customers
    admin_users: "/admin/users",
    audit_logs: "/admin/audit-logs",
    settings: "/settings",
    feature_flags_write: "/settings",
};

const ADMIN_ONLY_RESOURCES = new Set<ResourceKey>([
    "admin_users",
    "audit_logs",
    "settings",
    "feature_flags_write",
]);

/**
 * Memeriksa apakah user memiliki izin rute untuk halaman atau modul tertentu.
 */
export function hasRoutePermission(user: SynerixUser, routePath: string): boolean {
    if (!user.is_active) return false;
    if (user.role === "superadmin") return true;

    const cleanTarget = routePath.replace(/\/+$/, "") || "/";
    if (cleanTarget === "/" || cleanTarget === "/login") return true;

    // Rute admin selalu ditolak untuk non-superadmin
    if (cleanTarget.startsWith("/admin") || cleanTarget.startsWith("/settings")) {
        return false;
    }

    const allowed = user.allowed_routes || [];
    return allowed.some((r) => {
        const cleanAllowed = r.replace(/\/+$/, "");
        return cleanTarget === cleanAllowed || cleanTarget.startsWith(`${cleanAllowed}/`);
    });
}

/**
 * Matriks otorisasi resource + action:
 * - Superadmin: akses penuh
 * - Technician: read/write/delete resource yang diizinkan (private dibatasi ownership di query/handler)
 * - Viewer: read-only untuk resource yang diizinkan (ditolak untuk write/delete/manage)
 */
export function canAccessResource(
    user: SynerixUser,
    resource: ResourceKey,
    action: ActionType = "read"
): boolean {
    if (!user.is_active) return false;
    if (user.role === "superadmin") return true;

    if (ADMIN_ONLY_RESOURCES.has(resource) || action === "manage") {
        return false;
    }

    // Viewer hanya boleh membaca, tidak boleh menulis/menghapus
    if (user.role === "viewer" && action !== "read") {
        return false;
    }

    if (resource === "scraper_read") {
        // Scraper read hanya boleh jika user punya akses ke work-logs, dismantles, atau customers
        return (
            hasRoutePermission(user, "/work-logs") ||
            hasRoutePermission(user, "/dismantles")
        );
    }

    const requiredRoute = RESOURCE_ROUTE_MAP[resource];
    if (!requiredRoute) {
        return true;
    }

    return hasRoutePermission(user, requiredRoute);
}
