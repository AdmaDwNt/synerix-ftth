// ====================================================================
// GIS BULK INGEST & LAYER MANAGEMENT CLIENT (via Server API /api/gis)
// ====================================================================

import { ParsedGisPayload, KmlLayer } from "@/lib/types/gis";

export interface IngestProgress {
    percent: number;
    message: string;
    stage: "LAYER" | "NODES" | "LINES" | "DONE" | "ERROR";
}

export interface IngestResult {
    success: boolean;
    layer: KmlLayer;
    totalNodesInserted: number;
    totalLinesInserted: number;
}

/**
 * Mengirim data hasil parse KML/KMZ ke Server API /api/gis agar diproses dengan admin privilege & audit trail
 */
export async function bulkIngestGisData(
    payload: ParsedGisPayload,
    onProgress?: (progress: IngestProgress) => void
): Promise<IngestResult> {
    const updateProgress = (percent: number, message: string, stage: IngestProgress["stage"]) => {
        if (onProgress) {
            onProgress({ percent, message, stage });
        }
    };

    try {
        updateProgress(15, "Mengirim layer, node, dan jalur kabel ke server...", "LAYER");

        const res = await fetch("/api/gis", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action: "bulk_ingest",
                payload,
            }),
        });

        const json = await res.json();
        if (!res.ok || !json.success || !json.layer) {
            throw new Error(json.error || "Gagal menyimpan data KML/KMZ ke server.");
        }

        updateProgress(100, "Import GIS Infrastruktur Berhasil!", "DONE");

        return {
            success: true,
            layer: json.layer as KmlLayer,
            totalNodesInserted: Number(json.totalNodesInserted) || 0,
            totalLinesInserted: Number(json.totalLinesInserted) || 0,
        };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Terjadi kesalahan saat menyimpan data";
        updateProgress(0, msg, "ERROR");
        throw err;
    }
}

/**
 * Menghapus layer beserta seluruh nodes dan kabelnya melalui Server API
 */
export async function deleteGisLayer(layerId: string): Promise<boolean> {
    const res = await fetch(`/api/gis?entity=layer&id=${encodeURIComponent(layerId)}`, {
        method: "DELETE",
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
        throw new Error(json.error || "Gagal menghapus layer GIS.");
    }
    return true;
}

/**
 * Mengubah visibilitas layer (ON / OFF) melalui Server API
 */
export async function toggleGisLayerVisibility(
    layerId: string,
    isVisible: boolean
): Promise<boolean> {
    const res = await fetch("/api/gis", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            action: "toggle_layer",
            id: layerId,
            payload: { is_visible: isVisible },
        }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
        throw new Error(json.error || "Gagal memperbarui status visibilitas layer.");
    }
    return true;
}
