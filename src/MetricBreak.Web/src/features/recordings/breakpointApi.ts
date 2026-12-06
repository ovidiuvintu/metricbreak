import { apiRequest } from "../../shared/api/httpClient";
import type { BreakpointStopDetails } from "./replayApi";

export type ComparisonOperator =
  | "GreaterThan"
  | "GreaterThanOrEqual"
  | "LessThan"
  | "LessThanOrEqual"
  | "Equal"
  | "NotEqual"
  | "Changed"
  | "RisingEdge"
  | "FallingEdge";

export type BreakpointOperator =
  | ComparisonOperator
  | "MissingLongerThan"
  | "FrozenRow"
  | "TimelineEvent"
  | "TimelineStage";

export const recordingGapChannelId = "00000000-0000-0000-0000-000000000000";

export function isRecordingGap(channelId: string | null | undefined): boolean {
  return !channelId || channelId === recordingGapChannelId;
}

export type LogicalOperator = "And" | "Or";

export type StatefulConditionKind = "None" | "RateOfChange" | "Flatline";

export interface StatefulBreakpointOptions {
  kind?: StatefulConditionKind;
  minHoldSamples?: number | null;
  minHoldSeconds?: number | null;
  lookbackSamples?: number;
  useAbsoluteRate?: boolean;
  flatlineTolerance?: number;
  ignoreZeroValues?: boolean;
  minWindowSamples?: number;
}

export interface CreateBreakpointRequest {
  channelId: string;
  operator: ComparisonOperator;
  threshold: number;
  value?: string;
  stateful?: StatefulBreakpointOptions | null;
}

export type UpdateBreakpointRequest = CreateBreakpointRequest;

export interface CreateMissingDataBreakpointRequest {
  minimumSeconds: number;
  channelId?: string;
}

export interface CreateTimelineBreakpointRequest {
  kind: "Event" | "Stage";
  name?: string;
}

export interface Breakpoint {
  breakpointId: string;
  channelId: string;
  operator: BreakpointOperator;
  threshold: number;
  isEnabled: boolean;
  value?: string;
  stateful?: StatefulBreakpointOptions | null;
}

export type BreakpointCondition = CreateBreakpointRequest;

export interface CreateCompositeBreakpointRequest {
  logicalOperator: LogicalOperator;
  conditions: BreakpointCondition[];
}

export interface CompositeBreakpoint extends CreateCompositeBreakpointRequest {
  breakpointId: string;
  isEnabled: boolean;
}

export interface BreakpointsResponse {
  breakpoints: Breakpoint[];
  compositeBreakpoints: CompositeBreakpoint[];
}

export interface BreakpointHitOccurrence {
  breakpointId: string;
  sampleSequence: number;
  windowStartSampleIndex?: number | null;
}

export interface BreakpointHitsResponse {
  hits: BreakpointHitOccurrence[];
  truncated: boolean;
}

export type BreakpointCoverageRelation =
  | "above"
  | "atOrAbove"
  | "below"
  | "atOrBelow"
  | "matching";

export interface BreakpointCoverage {
  breakpointId: string;
  crossings: number | null;
  matchingSamples: number;
  matchingNanoseconds: number;
  longestRunSamples: number;
  longestRunNanoseconds: number;
  relation: BreakpointCoverageRelation;
}

export interface BreakpointCoverageResponse {
  coverages: BreakpointCoverage[];
}

const sessionPath = (sessionId: string) =>
  `/api/sessions/${encodeURIComponent(sessionId)}/breakpoints`;

export const breakpointApi = {
  create(sessionId: string, request: CreateBreakpointRequest): Promise<Breakpoint> {
    if (!Number.isFinite(request.threshold)) {
      throw new Error("Breakpoint threshold must be finite.");
    }
    return apiRequest<Breakpoint>(sessionPath(sessionId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  },

  update(sessionId: string, breakpointId: string, request: UpdateBreakpointRequest): Promise<Breakpoint> {
    return apiRequest<Breakpoint>(`${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  },

  createFrozenRow(sessionId: string, minimumSeconds: number): Promise<Breakpoint> {
    return apiRequest<Breakpoint>(`${sessionPath(sessionId)}/frozen-row`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minimumSeconds }),
    });
  },

  createMissingData(
    sessionId: string,
    request: CreateMissingDataBreakpointRequest,
  ): Promise<Breakpoint> {
    if (!Number.isFinite(request.minimumSeconds) || request.minimumSeconds <= 0) {
      throw new Error("Missing-data duration must be greater than zero.");
    }
    return apiRequest<Breakpoint>(`${sessionPath(sessionId)}/missing-data`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  },

  createTimeline(
    sessionId: string,
    request: CreateTimelineBreakpointRequest,
  ): Promise<Breakpoint> {
    if (request.kind !== "Event" && request.kind !== "Stage") {
      throw new Error("Timeline breakpoint kind must be Event or Stage.");
    }
    const name = request.name?.trim();
    return apiRequest<Breakpoint>(`${sessionPath(sessionId)}/timeline`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: request.kind,
        ...(name ? { name } : {}),
      }),
    });
  },

  createComposite(
    sessionId: string,
    request: CreateCompositeBreakpointRequest,
  ): Promise<CompositeBreakpoint> {
    if (request.logicalOperator !== "And" && request.logicalOperator !== "Or") {
      throw new Error("Invalid composite logical operator.");
    }
    if (request.conditions.length < 2) {
      throw new Error("Composite breakpoints require at least two conditions.");
    }
    if (request.conditions.some(condition =>
      !condition.channelId || !Number.isFinite(condition.threshold))) {
      throw new Error("Each condition needs a channel and finite threshold.");
    }
    return apiRequest<CompositeBreakpoint>(`${sessionPath(sessionId)}/composite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  },

  list(sessionId: string): Promise<BreakpointsResponse> {
    return apiRequest<BreakpointsResponse>(sessionPath(sessionId));
  },

  setEnabled(sessionId: string, breakpointId: string, isEnabled: boolean): Promise<void> {
    return apiRequest<void>(
      `${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled }),
      },
    );
  },

  delete(sessionId: string, breakpointId: string): Promise<void> {
    return apiRequest<void>(
      `${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}`,
      { method: "DELETE" },
    );
  },

  coverage(sessionId: string): Promise<BreakpointCoverageResponse> {
    return apiRequest<BreakpointCoverageResponse>(`${sessionPath(sessionId)}/coverage`);
  },

  listHits(
    sessionId: string,
    fromSequence: number,
    toSequence: number,
    maxHits = 2000,
  ): Promise<BreakpointHitsResponse> {
    const query = new URLSearchParams({
      from: String(fromSequence),
      to: String(toSequence),
      maxHits: String(maxHits),
    });
    return apiRequest<BreakpointHitsResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/breakpoint-hits?${query}`,
    );
  },

  runTo(
    sessionId: string,
    breakpointId: string,
    direction: "forward" | "backward",
  ): Promise<BreakpointRunResponse> {
    return apiRequest<BreakpointRunResponse>(
      `${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}/run`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: direction === "forward" ? "Forward" : "Backward",
        }),
      },
    );
  },
};

export interface BreakpointRunResponse {
  executed: boolean;
  hitBreakpoint: boolean;
  reachedEndOfRecording: boolean;
  reachedStartOfRecording?: boolean;
  stop: BreakpointStopDetails | null;
  session: import("./sessionTypes").SessionState;
}
