
import type { CsvChannelMapping } from "./channelMappings";
import type { CsvMappingProfile } from "./csvMappingApi";
import { ApiError, apiRequest } from "../../shared/api/httpClient";
import type { CreateSessionResponse, RecordingMetadataValue, WellMatchResult } from "./recordingTypes";
import type { SessionState } from "./sessionTypes";
import type { CalculatedChannel } from "./calculatedChannels";
import type { ChannelMetadata } from "./channelMetadata";
import type { SampleRangeResponse } from "./sampleTypes";

export interface TimestampPreview {
  columns: { index: number; name: string; unit?: string | null }[];
  suggestedColumnIndex: number;
  suggestedColumnName: string;
  suggestedFormat: string;
  ambiguous: boolean;
  appliedColumnIndex: number;
  suggestedTimeColumnIndex?: number | null;
  appliedTimeColumnIndex?: number | null;
  appliedFormat: string;
  timestampOrigin: "Unix" | "Elapsed" | null;
  preview: { sampleIndex: number; raw: string; normalized: string }[];
  note: string | null;
  savedMapping?: CsvMappingProfile | null;
  savedMappingRejected?: boolean;
  mappingWarning?: string | null;
  metadata?: RecordingMetadataValue[] | null;
  wellMatch?: WellMatchResult | null;
}

export function isCsvFile(file: File): boolean {
  const csvName = file.name.toLowerCase().endsWith(".csv");
  const csvType = file.type === "text/csv" || file.type === "application/vnd.ms-excel";
  return csvName || csvType;
}

export interface TimestampMapping {
  columnIndex: number;
  format: string;
  timeColumnIndex?: number;
}

export function makeTimestampMapping(columnIndex: number, format: string, timeColumnIndex?: number | "" | null): TimestampMapping {
  return { columnIndex, format, ...(typeof timeColumnIndex === "number" ? { timeColumnIndex } : {}) };
}

export const TIMESTAMP_FORMATS = [
  { value: "Iso8601", label: "ISO-8601" },
  { value: "CalendarYearFirst", label: "Year-first date/time (YYYY-MM-DD)" },
  { value: "CalendarMonthFirst", label: "Month-first date/time (MM/DD/YYYY)" },
  { value: "CalendarDayFirst", label: "Day-first date/time (DD/MM/YYYY)" },
  { value: "CalendarNamedMonth", label: "Named month date/time (DD-MMM-YYYY)" },
  { value: "ExcelSerial1900", label: "Excel serial date (1900 system)" },
  { value: "ExcelSerial1904", label: "Excel serial date (1904 system)" },
  { value: "UnixEpochSeconds", label: "Unix epoch seconds" },
  { value: "UnixEpochMilliseconds", label: "Unix epoch milliseconds" },
  { value: "UnixEpochMicroseconds", label: "Unix epoch microseconds" },
  { value: "UnixEpochNanoseconds", label: "Unix epoch nanoseconds" },
  { value: "RelativeElapsedSeconds", label: "Relative elapsed seconds" },
] as const;

async function postCsv(
  path: string,
  file: File,
  mapping?: TimestampMapping,
  calculations?: CalculatedChannel[],
  channelMappings?: CsvChannelMapping[],
): Promise<Response> {
  const formData = new FormData();
  formData.append("file", file);
  if (mapping) {
    formData.append("timestampColumn", String(mapping.columnIndex));
    formData.append("timestampFormat", mapping.format);
    if (mapping.timeColumnIndex !== undefined) formData.append("timestampTimeColumn", String(mapping.timeColumnIndex));
  }

  if (calculations?.length) formData.append("calculatedChannels", JSON.stringify(calculations));
  if (channelMappings?.length) formData.append("channelMappings", JSON.stringify(channelMappings));
  try {
    return await fetch(path, { method: "POST", body: formData, headers: { "X-MetricBreak-Browser-Session": "1" } });
  } catch {
    throw new ApiError(
      0,
      "NetworkError",
      "Cannot connect to the MetricBreak API.",
    );
  }
}

async function readError(response: Response, fallback: string): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const error =
    body !== null && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};

  return typeof error.error === "string"
    ? error.error
    : typeof error.message === "string"
      ? error.message
      : typeof error.detail === "string"
        ? error.detail
        : fallback;
}

export const recordingApi = {
  /**
   * Imports a CSV recording and creates a replay session.
   *
   * POST /api/sessions
   */
  async importCsv(
    file: File,
    mapping?: TimestampMapping,
    calculations?: CalculatedChannel[],
    channelMappings?: CsvChannelMapping[],
  ): Promise<CreateSessionResponse> {
    const response = await postCsv("/api/sessions", file, mapping, calculations, channelMappings);

    if (!response.ok) {
      throw new ApiError(
        response.status,
        "ImportFailed",
        await readError(response, `CSV import failed (${response.status}).`),
      );
    }

    return (await response.json()) as CreateSessionResponse;
  },

  async previewTimestamp(
    file: File,
    mapping?: TimestampMapping,
  ): Promise<TimestampPreview> {
    const response = await postCsv(
      "/api/sessions/timestamp-preview",
      file,
      mapping,
    );

    if (!response.ok) {
      throw new ApiError(
        response.status,
        "PreviewFailed",
        await readError(response, `Timestamp preview failed (${response.status}).`),
      );
    }

    return (await response.json()) as TimestampPreview;
  },

  getSamples(
    sessionId: string,
    start: number,
    count: number,
): Promise<SampleRangeResponse> {
    if (
        !Number.isSafeInteger(start) ||
        start < 0 ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 5000
    ) {
        throw new Error("Invalid sample range.");
    }

    return apiRequest<SampleRangeResponse>(
        `/api/sessions/${encodeURIComponent(sessionId)}/samples` +
        `?start=${start}&count=${count}`,
    );
},


  /**
   * Retrieves the current state of an existing replay session.
   *
   * GET /api/sessions/{sessionId}
   */
  getSession(sessionId: string): Promise<SessionState> {
    return apiRequest<SessionState>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
    );
  },

  getChannels(sessionId: string): Promise<ChannelMetadata[]> {
  return apiRequest<ChannelMetadata[]>(
    `/api/sessions/${encodeURIComponent(sessionId)}/channels`
  );
},

  renewSessionLease(sessionId: string): Promise<void> {
    return apiRequest<void>(
      `/api/sessions/${encodeURIComponent(sessionId)}/lease`,
      { method: "POST" },
    );
  },

  closeSession(sessionId: string, keepalive = false): Promise<void> {
    return apiRequest<void>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE", keepalive },
    );
  },
};
