import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, } from "react";
import { readAppUrlState } from "../app/appNavigationUrl";
import { investigationApi } from "../features/investigations/investigationApi";
import { projectApi } from "../features/projects/projectApi";
import { emptyWorkspaceContext, } from "./workspaceTypes";
import { loadLastInvestigation, saveLastInvestigation } from "../features/investigations/investigationResumeStorage";
import { loadWorkspaceContext, saveWorkspaceContext } from "./workspaceStorage";
const WorkspaceContext = createContext(null);
function withProject(state, project) {
    return {
        ...state,
        projectId: project?.projectId ?? null,
        projectName: project?.projectName ?? null,
        projectRootPath: project?.rootPath ?? null,
    };
}
export function WorkspaceProvider({ children }) {
    const [context, setContext] = useState(() => loadWorkspaceContext() ?? emptyWorkspaceContext());
    const [activeProject, setActiveProjectState] = useState(null);
    const [projectInvestigations, setProjectInvestigations] = useState([]);
    const [projectInvestigationsLoading, setProjectInvestigationsLoading] = useState(false);
    const [investigationRequest, setInvestigationRequest] = useState(null);
    const activeProjectRef = useRef(null);
    const requestNonce = useRef(0);
    const saveRecordingAsProjectRef = useRef(null);
    const commit = useCallback((updater) => {
        setContext((previous) => {
            const next = updater(previous);
            saveWorkspaceContext(next);
            return next;
        });
    }, []);
    const setRecordingSession = useCallback((sessionId, recordingId, recordingName) => {
        commit((previous) => ({
            ...previous,
            sessionId,
            recordingId,
            recordingName,
            mode: previous.investigationId ? "investigation" : "recording",
        }));
    }, [commit]);
    const setActiveInvestigation = useCallback((params) => {
        commit((previous) => {
            const projectId = params.projectId ?? previous.projectId;
            saveLastInvestigation({
                investigationId: params.investigationId,
                projectId: projectId ?? "",
                projectRootPath: previous.projectRootPath,
            });
            return {
                ...previous,
                mode: "investigation",
                investigationId: params.investigationId,
                investigationName: params.investigationName,
                projectId,
            };
        });
    }, [commit]);
    const clearInvestigation = useCallback(() => {
        commit((previous) => ({
            ...previous,
            mode: "recording",
            investigationId: null,
            investigationName: null,
        }));
    }, [commit]);
    const setActiveProject = useCallback((project, options) => {
        activeProjectRef.current = project;
        setActiveProjectState(project);
        setProjectInvestigations([]);
        setProjectInvestigationsLoading(project !== null);
        commit((previous) => {
            const nextId = project?.projectId ?? null;
            const sameProject = (previous.projectId ?? null) === nextId;
            if (options?.keepSession || sameProject) {
                return withProject(previous, project);
            }
            return withProject(emptyWorkspaceContext(), project);
        });
    }, [commit]);
    const refreshProjectInvestigations = useCallback(async () => {
        const projectId = activeProjectRef.current?.projectId;
        if (!projectId) {
            setProjectInvestigations([]);
            return;
        }
        setProjectInvestigationsLoading(true);
        try {
            const response = await investigationApi.listProjectInvestigations(projectId);
            if (activeProjectRef.current?.projectId !== projectId)
                return;
            setProjectInvestigations(response.investigations);
        }
        catch {
            if (activeProjectRef.current?.projectId === projectId) {
                setProjectInvestigations([]);
            }
        }
        finally {
            if (activeProjectRef.current?.projectId === projectId) {
                setProjectInvestigationsLoading(false);
            }
        }
    }, []);
    const requestOpenInvestigation = useCallback((investigationId, projectId) => {
        requestNonce.current += 1;
        setInvestigationRequest({
            investigationId,
            projectId: projectId ?? activeProjectRef.current?.projectId ?? "",
            nonce: requestNonce.current,
        });
    }, []);
    const registerSaveRecordingAsProject = useCallback((handler) => {
        saveRecordingAsProjectRef.current = handler;
    }, []);
    const saveRecordingAsProject = useCallback(async (projectName, rootPath) => {
        const handler = saveRecordingAsProjectRef.current;
        if (!handler) {
            throw new Error("Open a recording before saving it as a project.");
        }
        await handler(projectName, rootPath);
    }, []);
    const setMode = useCallback((mode) => {
        commit((previous) => previous.mode === mode ? previous : { ...previous, mode });
    }, [commit]);
    useEffect(() => {
        const projectId = activeProject?.projectId ?? null;
        if (!projectId)
            return;
        let cancelled = false;
        void investigationApi.listProjectInvestigations(projectId)
            .then((response) => {
            if (!cancelled)
                setProjectInvestigations(response.investigations);
        })
            .catch(() => {
            if (!cancelled)
                setProjectInvestigations([]);
        })
            .finally(() => {
            if (!cancelled)
                setProjectInvestigationsLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [activeProject?.projectId]);
    useEffect(() => {
        let cancelled = false;
        const restore = async () => {
            const url = readAppUrlState();
            const stored = loadWorkspaceContext();
            const last = loadLastInvestigation();
            const targetId = url.projectId?.trim()
                || stored?.projectId
                || last?.projectId
                || "";
            const urlInvestigationId = url.investigationId?.trim() || "";
            if (targetId) {
                let projects;
                try {
                    projects = await projectApi.getOpenProjects();
                }
                catch {
                    return;
                }
                if (cancelled)
                    return;
                let project = projects.find((item) => item.projectId === targetId) ?? null;
                const rootPath = (stored?.projectId === targetId
                    ? stored.projectRootPath?.trim()
                    : "")
                    || (last?.projectId === targetId ? last.projectRootPath?.trim() : "")
                    || "";
                if (!project && rootPath) {
                    try {
                        project = await projectApi.openProject({ rootPath });
                    }
                    catch {
                        project = null;
                    }
                }
                if (cancelled || !project)
                    return;
                const urlProjectId = url.projectId?.trim() || "";
                const keepSession = Boolean(urlInvestigationId)
                    || (Boolean(urlProjectId)
                        && urlProjectId === stored?.projectId
                        && stored?.projectId === project.projectId);
                setActiveProject(project, { keepSession });
                if (urlInvestigationId && (!urlProjectId || urlProjectId === project.projectId)) {
                    setActiveInvestigation({
                        investigationId: urlInvestigationId,
                        investigationName: stored?.investigationId === urlInvestigationId
                            ? (stored.investigationName ?? null)
                            : null,
                        projectId: project.projectId,
                    });
                    return;
                }
            }
            if (cancelled || urlInvestigationId || !last?.investigationId)
                return;
            requestOpenInvestigation(last.investigationId, last.projectId || "");
        };
        void restore();
        return () => {
            cancelled = true;
        };
    }, [setActiveProject, setActiveInvestigation, requestOpenInvestigation]);
    const value = useMemo(() => ({
        context,
        activeProject,
        projectInvestigations,
        projectInvestigationsLoading,
        investigationRequest,
        setRecordingSession,
        setActiveInvestigation,
        clearInvestigation,
        setActiveProject,
        refreshProjectInvestigations,
        requestOpenInvestigation,
        setMode,
        registerSaveRecordingAsProject,
        saveRecordingAsProject,
    }), [
        context,
        activeProject,
        projectInvestigations,
        projectInvestigationsLoading,
        investigationRequest,
        setRecordingSession,
        setActiveInvestigation,
        clearInvestigation,
        setActiveProject,
        refreshProjectInvestigations,
        requestOpenInvestigation,
        setMode,
        registerSaveRecordingAsProject,
        saveRecordingAsProject,
    ]);
    return (_jsx(WorkspaceContext.Provider, { value: value, children: children }));
}
export function useWorkspace() {
    const value = useContext(WorkspaceContext);
    if (!value) {
        throw new Error("useWorkspace must be used inside WorkspaceProvider.");
    }
    return value;
}
