import type { RecordingMetadataValue } from "../recordings/recordingTypes.js";
import type { EngineeringDomain } from "../../presentation/domainPresentation.js";
export interface InvestigationSummary {
    investigationId: string;
    investigationName?: string;
    recordingName: string;
    recordingId?: string;
    relativePath: string;
    exportedAtUtc: string;
    lastOpenedAtUtc?: string;
    sourceContentHash: string;
    sourceSizeInBytes: number;
}

export type AxisPin = "left" | "right";

export interface InvestigationUiState {
    presentation?: EngineeringDomain | null;
    selectedChannelIds: string[];
    rightAxisChannelIds: string[];
    selectedChannelNames?: string[];
    rightAxisChannelNames?: string[];
    axisPins?: Partial<Record<string, AxisPin>>;
    chartViewport?: {
        pageStart: number;
        dataZoomStartPercent: number;
        dataZoomEndPercent: number;
    } | null;
}

export interface InvestigationHit {
    sequenceNumber: number;
    breakpointId?: string | null;
    label?: string | null;
}

export interface ExportBookmarkChange {
    bookmarkId: string;
    sampleSequence: number;
    timestampNanoseconds: number;
    title?: string | null;
    annotation?: string | null;
    chart?: BookmarkChartState | null;
}

export interface ExportInvestigationRequest {
    investigationId?: string | null;
    name?: string | null;
    description?: string | null;
    projectId?: string | null;
    uiState?: InvestigationUiState | null;
    breakpointHit?: InvestigationHit | null;
    bookmarks?: ExportBookmarkChange[];
    deletedBookmarkIds?: string[];
}

export interface TimelineEntrySnapshot {
    timestampNanoseconds: number;
    sampleSequence: number;
    name: string;
    description: string | null;
}

export interface RecordingTimelineSnapshot {
    events: TimelineEntrySnapshot[];
    stages: TimelineEntrySnapshot[];
}

export interface OpenInvestigationResponse {
    sessionId: string;
    investigationId: string;
    recordingId: string;
    recordingName: string;
    investigationName: string | null;
    sampleCount: number;
    sequenceNumber: number;
    status: string;
    metadata?: RecordingMetadataValue[] | null;
}

export interface BookmarkAxisPinState {
    channelName: string;
    side: "left" | "right";
}

export interface BookmarkChartState {
    windowStart: number;
    windowCount: number;
    channelNames: string[];
    rightAxisNames?: string[];
    axisPins?: BookmarkAxisPinState[];
}

export interface InvestigationBookmark {
    bookmarkId: string;
    investigationId: string;
    sampleSequence: number;
    timestampNanoseconds: number;
    title: string | null;
    annotation: string | null;
    createdAtUtc: string;
    modifiedAtUtc: string;
    chart?: BookmarkChartState | null;
}

export interface CreateBookmarkRequest {
    sampleSequence: number;
    timestampNanoseconds: number;
    title?: string | null;
    annotation?: string | null;
    chart?: BookmarkChartState | null;
}

export interface UpdateBookmarkRequest {
    title?: string | null;
    annotation?: string | null;
}

export interface ExportInvestigationResponse {
    investigationId: string;
    filePath: string;
}