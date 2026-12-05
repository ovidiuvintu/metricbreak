import { apiRequest } from "../../shared/api/httpClient";
export const recordingGapChannelId = "00000000-0000-0000-0000-000000000000";
export function isRecordingGap(channelId) {
    return !channelId || channelId === recordingGapChannelId;
}
const sessionPath = (sessionId) => `/api/sessions/${encodeURIComponent(sessionId)}/breakpoints`;
export const breakpointApi = {
    create(sessionId, request) {
        if (!Number.isFinite(request.threshold)) {
            throw new Error("Breakpoint threshold must be finite.");
        }
        return apiRequest(sessionPath(sessionId), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request),
        });
    },
    createMissingData(sessionId, request) {
        if (!Number.isFinite(request.minimumSeconds) || request.minimumSeconds <= 0) {
            throw new Error("Missing-data duration must be greater than zero.");
        }
        return apiRequest(`${sessionPath(sessionId)}/missing-data`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request),
        });
    },
    createTimeline(sessionId, request) {
        if (request.kind !== "Event" && request.kind !== "Stage") {
            throw new Error("Timeline breakpoint kind must be Event or Stage.");
        }
        const name = request.name?.trim();
        return apiRequest(`${sessionPath(sessionId)}/timeline`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                kind: request.kind,
                ...(name ? { name } : {}),
            }),
        });
    },
    createComposite(sessionId, request) {
        if (request.logicalOperator !== "And" && request.logicalOperator !== "Or") {
            throw new Error("Invalid composite logical operator.");
        }
        if (request.conditions.length < 2) {
            throw new Error("Composite breakpoints require at least two conditions.");
        }
        if (request.conditions.some(condition => !condition.channelId || !Number.isFinite(condition.threshold))) {
            throw new Error("Each condition needs a channel and finite threshold.");
        }
        return apiRequest(`${sessionPath(sessionId)}/composite`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request),
        });
    },
    list(sessionId) {
        return apiRequest(sessionPath(sessionId));
    },
    setEnabled(sessionId, breakpointId, isEnabled) {
        return apiRequest(`${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isEnabled }),
        });
    },
    delete(sessionId, breakpointId) {
        return apiRequest(`${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}`, { method: "DELETE" });
    },
    coverage(sessionId) {
        return apiRequest(`${sessionPath(sessionId)}/coverage`);
    },
    listHits(sessionId, fromSequence, toSequence, maxHits = 2000) {
        const query = new URLSearchParams({
            from: String(fromSequence),
            to: String(toSequence),
            maxHits: String(maxHits),
        });
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/breakpoint-hits?${query}`);
    },
    runTo(sessionId, breakpointId, direction) {
        return apiRequest(`${sessionPath(sessionId)}/${encodeURIComponent(breakpointId)}/run`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                direction: direction === "forward" ? "Forward" : "Backward",
            }),
        });
    },
};
