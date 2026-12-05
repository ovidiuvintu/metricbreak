import { apiRequest } from "../../shared/api/httpClient";
export const triageApi = {
    scanFolder(folderPath, rules) {
        return apiRequest("/api/triage/scans", {
            method: "POST",
            body: JSON.stringify({ folderPath, rules }),
        });
    },
    scanFiles(files) {
        return apiRequest("/api/triage/scans/files", {
            method: "POST",
            body: files,
        });
    },
    openFile(filePath, initialSequence, expectedSizeInBytes, expectedLastWriteTimeUtc) {
        return apiRequest("/api/triage/open", {
            method: "POST",
            body: JSON.stringify({
                filePath,
                initialSequence,
                expectedSizeInBytes,
                expectedLastWriteTimeUtc,
            }),
        });
    },
    checkStale(manifestId) {
        return apiRequest("/api/triage/stale-check", {
            method: "POST",
            body: JSON.stringify({ manifestId }),
        });
    },
    getManifestScan(manifestId) {
        return apiRequest(`/api/triage/manifests/${encodeURIComponent(manifestId)}`);
    },
};
