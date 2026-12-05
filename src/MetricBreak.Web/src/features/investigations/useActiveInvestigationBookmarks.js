import { useEffect, useState } from "react";
import { investigationApi } from "./investigationApi";
export function useActiveInvestigationBookmarks(recordingName, workspaceInvestigationId, workspaceProjectId, refreshKey = 0) {
    const [bookmarks, setBookmarks] = useState([]);
    useEffect(() => {
        if (!recordingName) {
            setBookmarks([]);
            return;
        }
        const investigationId = workspaceInvestigationId?.trim() || null;
        const projectId = workspaceProjectId?.trim() || null;
        if (!investigationId) {
            setBookmarks([]);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const response = await investigationApi.listBookmarks(investigationId, projectId);
                if (!cancelled) {
                    setBookmarks(response.bookmarks);
                }
            }
            catch {
                if (!cancelled) {
                    setBookmarks([]);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [recordingName, workspaceInvestigationId, workspaceProjectId, refreshKey]);
    return bookmarks;
}
