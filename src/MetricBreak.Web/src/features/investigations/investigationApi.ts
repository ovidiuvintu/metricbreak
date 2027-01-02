import type { RecordingMetadataValue } from "../recordings/recordingTypes";
import { readEngineeringDomain } from "../../presentation/domainPresentation";
import type { EngineeringDomain } from "../../presentation/domainPresentation";
import { ApiError, apiRequest } from "../../shared/api/httpClient";
import { downloadReportFile, type ReportFile } from "../../shared/reportFile";
import type {
    CreateBookmarkRequest,
    ExportInvestigationRequest,
    ExportInvestigationResponse,
    InvestigationBookmark,
    InvestigationSummary,
    OpenInvestigationResponse,
    UpdateBookmarkRequest,
} from "./investigationTypes";

export interface SavedInvestigationBreakpoint {
    breakpointId: string;
    channelName: string;
    operator: string;
    threshold: number;
    value?: string | null;
    isEnabled: boolean;
    conditions?: { channelName: string; operator: string; threshold: number; value?: string | null }[] | null;
}

export const investigationApi = {
    listWorkspaceInvestigations(): Promise<{ investigations: InvestigationSummary[] }> {
        return apiRequest<{ investigations: InvestigationSummary[] }>("/api/investigations");
    },

    listProjectInvestigations(
        projectId: string,
    ): Promise<{ investigations: InvestigationSummary[] }> {
        return apiRequest<{ investigations: InvestigationSummary[] }>(
            `/api/projects/${encodeURIComponent(projectId)}/investigations`,
        );
    },

    deleteProjectInvestigation(
        investigationId: string,
        projectId: string,
    ): Promise<void> {
        const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
        return apiRequest<void>(
            `/api/investigations/${encodeURIComponent(investigationId)}${query}`,
            { method: "DELETE" },
        );
    },

    exportSession(
        sessionId: string,
        request?: ExportInvestigationRequest | null,
    ): Promise<ExportInvestigationResponse> {
        const projectId = request?.projectId?.trim();
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";

        return apiRequest<ExportInvestigationResponse>(
            `/api/sessions/${encodeURIComponent(sessionId)}/export${query}`,
            {
                method: "POST",
                body: JSON.stringify(request?.uiState ? { ...request, uiState: { ...request.uiState, presentation: request.uiState.presentation ?? readEngineeringDomain() } } : request ?? {}),
            },
        );
    },

    openInvestigation(
        investigationId: string,
        options?: {
            projectId?: string | null;
            closeSessionId?: string | null;
        },
    ): Promise<OpenInvestigationResponse> {
        const params = new URLSearchParams();
        if (options?.projectId?.trim()) {
            params.set("projectId", options.projectId.trim());
        }
        if (options?.closeSessionId?.trim()) {
            params.set("closeSessionId", options.closeSessionId.trim());
        }
        const query = params.size > 0 ? `?${params.toString()}` : "";

        return apiRequest<OpenInvestigationResponse>(
            `/api/investigations/${encodeURIComponent(investigationId)}/open${query}`,
            { method: "POST" },
        );
    },

    getInvestigation(
        investigationId: string,
        projectId?: string | null,
    ): Promise<{
        schemaVersion: number;
        investigationId: string;
        breakpoints?: SavedInvestigationBreakpoint[];
        metadata?: {
            name?: string | null;
            description?: string | null;
        };
        recording?: {
            recordingId: string;
            recordingName: string;
            sampleCount: number;
            metadata?: RecordingMetadataValue[] | null;
        };
        uiState?: {
            presentation?: EngineeringDomain | null;
            selectedChannelIds: string[];
            rightAxisChannelIds: string[];
            axisPins?: Partial<Record<string, "left" | "right">>;
            chartViewport?: {
                pageStart: number;
                dataZoomStartPercent: number;
                dataZoomEndPercent: number;
            } | null;
            selectedChannelNames?: string[] | null;
            rightAxisChannelNames?: string[] | null;
        } | null;
        session: {
            sequenceNumber: number;
            breakpointHit?: {
                sequenceNumber: number;
                breakpointId?: string | null;
                label?: string | null;
            } | null;
        };
    }> {
        const query = projectId?.trim()
            ? `?projectId=${encodeURIComponent(projectId.trim())}`
            : "";

        return apiRequest(
            `/api/investigations/${encodeURIComponent(investigationId)}${query}`,
        );
    },

    listBookmarks(
        investigationId: string,
        projectId?: string | null,
    ): Promise<{ bookmarks: InvestigationBookmark[] }> {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";

        return apiRequest<{ bookmarks: InvestigationBookmark[] }>(
            `/api/investigations/${encodeURIComponent(investigationId)}/bookmarks${query}`,
        );
    },

    createBookmark(
        investigationId: string,
        request: CreateBookmarkRequest,
        projectId?: string | null,
    ): Promise<InvestigationBookmark> {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";

        return apiRequest<InvestigationBookmark>(
            `/api/investigations/${encodeURIComponent(investigationId)}/bookmarks${query}`,
            {
                method: "POST",
                body: JSON.stringify(request),
            },
        );
    },

    updateBookmark(
        investigationId: string,
        bookmarkId: string,
        request: UpdateBookmarkRequest,
        projectId?: string | null,
    ): Promise<InvestigationBookmark> {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";

        return apiRequest<InvestigationBookmark>(
            `/api/investigations/${encodeURIComponent(investigationId)}/bookmarks/${encodeURIComponent(bookmarkId)}${query}`,
            {
                method: "PUT",
                body: JSON.stringify(request),
            },
        );
    },

    deleteBookmark(
        investigationId: string,
        bookmarkId: string,
        projectId?: string | null,
    ): Promise<void> {
        const query = projectId
            ? `?projectId=${encodeURIComponent(projectId)}`
            : "";

        return apiRequest<void>(
            `/api/investigations/${encodeURIComponent(investigationId)}/bookmarks/${encodeURIComponent(bookmarkId)}${query}`,
            { method: "DELETE" },
        );
    },

    importZip(file: File, projectId: string | null): Promise<{
        investigationId: string;
        projectId: string | null;
        investigationName: string;
    }> {
        const form = new FormData();
        form.append("file", file);
        if (projectId) form.append("projectId", projectId);
        return apiRequest("/api/investigations/import-zip", { method: "POST", body: form });
    },

    async downloadZip(investigationId: string, projectId?: string | null): Promise<void> {
        const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
        await downloadInvestigationFile(
            `/api/investigations/${encodeURIComponent(investigationId)}/investigation.zip${query}`,
            "investigation.zip",
        );
    },

    getHtmlReport(investigationId: string, projectId?: string | null): Promise<ReportFile> {
        return fetchHtmlReport(investigationId, projectId);
    },

    async downloadHtmlReport(
        investigationId: string,
        projectId?: string | null,
    ): Promise<void> {
        downloadReportFile(await fetchHtmlReport(investigationId, projectId));
    },

    async downloadJson(
        investigationId: string,
        projectId?: string | null,
    ): Promise<void> {
        const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
        await downloadInvestigationFile(
            `/api/investigations/${encodeURIComponent(investigationId)}/investigation.json${query}`,
            "investigation.json",
        );
    },

    getBookmarkWorkbook(investigationId: string, projectId?: string | null): Promise<ReportFile> {
        return fetchBookmarkWorkbook(investigationId, projectId);
    },

    async downloadBookmarkWorkbook(
        investigationId: string,
        projectId?: string | null,
    ): Promise<void> {
        downloadReportFile(await fetchBookmarkWorkbook(investigationId, projectId));
    },
};

function fetchHtmlReport(investigationId: string, projectId?: string | null): Promise<ReportFile> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return fetchInvestigationFile(`/api/investigations/${encodeURIComponent(investigationId)}/report.html${query}`, "investigation.html");
}

function fetchBookmarkWorkbook(investigationId: string, projectId?: string | null): Promise<ReportFile> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return fetchInvestigationFile(`/api/investigations/${encodeURIComponent(investigationId)}/bookmarks.xlsx${query}`, "bookmarks.xlsx");
}

async function downloadInvestigationFile(path: string, fallbackName: string): Promise<void> {
    downloadReportFile(await fetchInvestigationFile(path, fallbackName));
}

async function fetchInvestigationFile(path: string, fallbackName: string): Promise<ReportFile> {
    let response: Response;
    try {
        response = await fetch(path, { headers: { "X-MetricBreak-Browser-Session": "1" } });
    } catch {
        throw new ApiError(0, "NetworkError", "Cannot connect to the MetricBreak API.");
    }

    if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const error =
            body !== null &&
            typeof body === "object" &&
            !Array.isArray(body)
                ? (body as Record<string, unknown>)
                : {};
        const message =
            typeof error.message === "string"
                ? error.message
                : typeof error.Error === "string"
                    ? error.Error
                    : typeof error.error === "string"
                        ? error.error
                        : `Request failed (${response.status}).`;
        const code =
            typeof error.code === "string"
                ? error.code
                : typeof error.ErrorCode === "string"
                    ? error.ErrorCode
                    : "RequestFailed";
        throw new ApiError(response.status, code, message);
    }

    return { blob: await response.blob(), fileName: downloadFileName(response, fallbackName) };
}

function downloadFileName(response: Response, fallbackName: string): string {
    const header = response.headers.get("Content-Disposition") ?? "";
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
    if (encoded?.[1]) {
        try {
            return decodeURIComponent(encoded[1]);
        } catch {
            return encoded[1];
        }
    }

    const plain = /filename="([^"]+)"/i.exec(header);
    return plain?.[1] ?? fallbackName;
}
