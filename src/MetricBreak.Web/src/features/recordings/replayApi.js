import { apiRequest } from "../../shared/api/httpClient";
export const replayApi = {
    seek(sessionId, sequenceNumber) {
        if (!Number.isSafeInteger(sequenceNumber) ||
            sequenceNumber < 0) {
            throw new Error("Invalid sequence number.");
        }
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/seek`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ sequenceNumber }),
        });
    },
    stepForward(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/step-forward`, { method: "POST" });
    },
    stepBackward(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/step-backward`, { method: "POST" });
    },
    nextChange(sessionId, channelId) {
        return changeNavigationRequest(sessionId, channelId, "next-change");
    },
    previousChange(sessionId, channelId) {
        return changeNavigationRequest(sessionId, channelId, "previous-change");
    },
    reset(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/reset`, { method: "POST" });
    },
    startPlayback(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/playback/start`, { method: "POST" });
    },
    advancePlayback(sessionId, generation, maxSamples) {
        if (!Number.isSafeInteger(generation) || generation < 0) {
            throw new Error("Invalid playback generation.");
        }
        if (!Number.isSafeInteger(maxSamples) || maxSamples < 1 || maxSamples > 5000) {
            throw new Error("MaxSamples must be between 1 and 5000.");
        }
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/playback/advance`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ generation, maxSamples }),
        });
    },
    pausePlayback(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/playback/pause`, { method: "POST" });
    },
    stopPlayback(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/playback/stop`, { method: "POST" });
    },
    continue(sessionId) {
        return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/continue`, { method: "POST" });
    },
};
function changeNavigationRequest(sessionId, channelId, direction) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(channelId)) {
        throw new Error("Invalid channel ID.");
    }
    return apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}/${direction}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId }),
    });
}
