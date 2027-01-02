import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useDomainPresentation } from "../presentation/DomainPresentationProvider";
import { clearTriageSessionUploads } from "../features/triage/triageSessionUploads";
import { readAppUrlState } from "../app/appNavigationUrl";
import { investigationApi } from "../features/investigations/investigationApi";
import type { InvestigationSummary } from "../features/investigations/investigationTypes";
import { releaseReplaySession } from "../features/recordings/sessionLifecycle";
import { projectApi } from "../features/projects/projectApi";
import type { ProjectSummary } from "../features/projects/projectTypes";
import {
  emptyWorkspaceContext,
  type InvestigationOpenRequest,
  type WorkspaceContextState,
  type WorkspaceMode,
} from "./workspaceTypes";
import { clearLastInvestigation, loadLastInvestigation, saveLastInvestigation } from "../features/investigations/investigationResumeStorage";
import { loadWorkspaceContext, saveWorkspaceContext } from "./workspaceStorage";

interface SetActiveProjectOptions {
  /** Keep the current session when the open recording is being saved into this project. */
  keepSession?: boolean;
  restoreInvestigation?: boolean;
}

type SaveRecordingAsProject = (projectName: string) => Promise<void>;

interface WorkspaceContextValue {
  context: WorkspaceContextState;
  activeProject: ProjectSummary | null;
  projectInvestigations: InvestigationSummary[];
  projectInvestigationsLoading: boolean;
  projectListRevision: number;
  notifyProjectsChanged: () => void;
  investigationRequest: InvestigationOpenRequest | null;
  setRecordingSession: (
    sessionId: string,
    recordingId: string,
    recordingName: string,
  ) => void;
  setActiveInvestigation: (params: {
    investigationId: string;
    investigationName: string | null;
    projectId: string | null;
  }) => void;
  clearInvestigation: () => void;
  setActiveProject: (
    project: ProjectSummary | null,
    options?: SetActiveProjectOptions,
  ) => void;
  activateProject: (project: ProjectSummary, options?: SetActiveProjectOptions) => Promise<void>;
  confirmProjectChange: () => Promise<boolean>;
  registerProjectChangeGuard: (guard: (() => Promise<boolean>) | null) => void;
  refreshProjectInvestigations: () => Promise<void>;
  requestOpenInvestigation: (investigationId: string) => void;
  setMode: (mode: WorkspaceMode) => void;
  registerSaveRecordingAsProject: (handler: SaveRecordingAsProject | null) => void;
  saveRecordingAsProject: SaveRecordingAsProject;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function withProject(
  state: WorkspaceContextState,
  project: ProjectSummary | null,
): WorkspaceContextState {
  return {
    ...state,
    projectId: project?.projectId ?? null,
    projectName: project?.projectName ?? null,
    projectRootPath: project?.rootPath ?? null,
  };
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { domain } = useDomainPresentation();
  const guardRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerProjectChangeGuard = useCallback((guard: (() => Promise<boolean>) | null) => { guardRef.current = guard; }, []);
  const confirmProjectChange = useCallback(() => domain === "frac" && guardRef.current
    ? guardRef.current() : Promise.resolve(true), [domain]);
  const [context, setContext] = useState<WorkspaceContextState>(
    () => loadWorkspaceContext() ?? emptyWorkspaceContext(),
  );
  const [activeProject, setActiveProjectState] = useState<ProjectSummary | null>(null);
  const [projectInvestigations, setProjectInvestigations] = useState<InvestigationSummary[]>([]);
  const [projectInvestigationsLoading, setProjectInvestigationsLoading] = useState(false);
  const [projectListRevision, setProjectListRevision] = useState(0);
  const notifyProjectsChanged = useCallback(() => setProjectListRevision((value) => value + 1), []);
  const [investigationRequest, setInvestigationRequest] =
    useState<InvestigationOpenRequest | null>(null);
  const activeProjectRef = useRef<ProjectSummary | null>(null);
  // A restored sessionStorage ID may belong to another (duplicated) tab.
  // Only adopt IDs this workspace has actually loaded.
  const ownedSessionIdRef = useRef<string | null>(null);
  const previousSessionIdRef = useRef(context.sessionId ?? null);
  useEffect(() => {
    const next = context.sessionId ?? null;
    const previous = previousSessionIdRef.current;
    previousSessionIdRef.current = next;
    if (previous && previous !== next && ownedSessionIdRef.current === previous) {
      ownedSessionIdRef.current = null;
      void releaseReplaySession(previous);
    }
  }, [context.sessionId]);
  const requestNonce = useRef(0);
  const saveRecordingAsProjectRef = useRef<SaveRecordingAsProject | null>(null);

  const commit = useCallback(
    (updater: (previous: WorkspaceContextState) => WorkspaceContextState) => {
      setContext((previous) => {
        const next = updater(previous);
        saveWorkspaceContext(next);
        return next;
      });
    },
    [],
  );

  const setRecordingSession = useCallback(
    (sessionId: string, recordingId: string, recordingName: string) => {
      const previous = ownedSessionIdRef.current;
      ownedSessionIdRef.current = sessionId;
      if (previous && previous !== sessionId) void releaseReplaySession(previous);
      commit((previous) => ({
        ...previous,
        sessionId,
        recordingId,
        recordingName,
        mode: previous.investigationId ? "investigation" : "recording",
      }));
    },
    [commit],
  );

  const setActiveInvestigation = useCallback(
    (params: {
      investigationId: string;
      investigationName: string | null;
      projectId: string | null;
    }) => {
      commit((previous) => {
        saveLastInvestigation({
          investigationId: params.investigationId,
          projectId: params.projectId ?? "",
          projectRootPath: params.projectId ? previous.projectRootPath : null,
        });
        return {
          ...previous,
          mode: "investigation",
          investigationId: params.investigationId,
          investigationName: params.investigationName,
          projectId: params.projectId,
          projectName: params.projectId
            ? (activeProjectRef.current?.projectName ?? previous.projectName ?? null)
            : null,
          projectRootPath: params.projectId ? previous.projectRootPath : null,
        };
      });
    },
    [commit],
  );

  const clearInvestigation = useCallback(() => {
    commit((previous) => ({
      ...previous,
      mode: "recording",
      investigationId: null,
      investigationName: null,
    }));
  }, [commit]);

  const setActiveProject = useCallback(
    (project: ProjectSummary | null, options?: SetActiveProjectOptions) => {
      if (domain === "frac" && activeProjectRef.current?.projectId !== project?.projectId) {
        clearTriageSessionUploads(project?.projectId ?? null);
        if (!project) clearLastInvestigation();
      }
      activeProjectRef.current = project;
      setActiveProjectState(project);
      setProjectInvestigations([]);
      setProjectInvestigationsLoading(project !== null);
      notifyProjectsChanged();
      commit((previous) => {
        const nextId = project?.projectId ?? null;
        const sameProject = (previous.projectId ?? null) === nextId;
        if (options?.keepSession || sameProject) {
          return withProject(previous, project);
        }

        return withProject(emptyWorkspaceContext(), project);
      });
    },
    [commit, notifyProjectsChanged, domain],
  );

  const activateProject = useCallback(async (project: ProjectSummary, options?: SetActiveProjectOptions) => {
    const changing = activeProjectRef.current?.projectId !== project.projectId;
    if (domain === "frac") await projectApi.activateProject(project.projectId);
    setActiveProject(project, options);
    if (domain === "frac" && changing && !options?.keepSession && options?.restoreInvestigation !== false) {
      const last = loadLastInvestigation(project.projectId);
      if (last?.projectId === project.projectId) {
        requestNonce.current += 1;
        setInvestigationRequest({ investigationId: last.investigationId, projectId: project.projectId, nonce: requestNonce.current });
      }
    }
  }, [domain, setActiveProject]);

  const priorDomain = useRef(domain);
  useEffect(() => {
    const changed = priorDomain.current !== domain;
    priorDomain.current = domain;
    if (changed) clearTriageSessionUploads(domain === "frac" ? activeProjectRef.current?.projectId ?? null : null);
    if (changed && domain === "frac" && activeProjectRef.current) {
      void activateProject(activeProjectRef.current, { keepSession: true }).catch(() => {
        console.warn("Unable to activate a single well. Reopen the well to retry.");
      });
    }
  }, [domain, activateProject]);

  const refreshProjectInvestigations = useCallback(async () => {
    const projectId = activeProjectRef.current?.projectId;
    if (!projectId) {
      setProjectInvestigations([]);
      return;
    }

    setProjectInvestigationsLoading(true);
    try {
      const response = await investigationApi.listProjectInvestigations(projectId);
      if (activeProjectRef.current?.projectId !== projectId) return;
      setProjectInvestigations(response.investigations);
    } catch {
      if (activeProjectRef.current?.projectId === projectId) {
        setProjectInvestigations([]);
      }
    } finally {
      if (activeProjectRef.current?.projectId === projectId) {
        setProjectInvestigationsLoading(false);
      }
    }
  }, []);

  const requestOpenInvestigation = useCallback((
    investigationId: string,
    projectId?: string | null,
  ) => {
    requestNonce.current += 1;
    setInvestigationRequest({
      investigationId,
      projectId: projectId ?? activeProjectRef.current?.projectId ?? "",
      nonce: requestNonce.current,
    });
  }, []);

  const registerSaveRecordingAsProject = useCallback((handler: SaveRecordingAsProject | null) => {
    saveRecordingAsProjectRef.current = handler;
  }, []);

  const saveRecordingAsProject = useCallback(async (projectName: string) => {
    const handler = saveRecordingAsProjectRef.current;
    if (!handler) {
      throw new Error("Open a recording before saving it as a project.");
    }

    await handler(projectName);
  }, []);

  const setMode = useCallback(
    (mode: WorkspaceMode) => {
      commit((previous) =>
        previous.mode === mode ? previous : { ...previous, mode });
    },
    [commit],
  );

  useEffect(() => {
    const projectId = activeProject?.projectId ?? null;
    if (!projectId) return;

    let cancelled = false;
    void investigationApi.listProjectInvestigations(projectId)
      .then((response) => {
        if (!cancelled) setProjectInvestigations(response.investigations);
      })
      .catch(() => {
        if (!cancelled) setProjectInvestigations([]);
      })
      .finally(() => {
        if (!cancelled) setProjectInvestigationsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject?.projectId]);

  useEffect(() => {
    if (domain === "frac" || activeProjectRef.current || !context.projectId) return;

    let cancelled = false;
    void projectApi.getOpenProjects()
      .then((projects) => {
        if (cancelled) return;
        const project = projects.find((item) => item.projectId === context.projectId) ?? null;
        if (project) setActiveProject(project, { keepSession: true });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [context.projectId, setActiveProject, domain]);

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
      const urlInvestigationId = url.section === "reports" ? "" : url.investigationId?.trim() || "";

      if (!targetId && domain === "frac") {
        try {
          const projects = await projectApi.getOpenProjects();
          if (!cancelled && projects.length === 1) await activateProject(projects[0], { restoreInvestigation: false });
        } catch { /* keep the well picker available */ }
      }
      if (targetId) {
        let projects: ProjectSummary[];
        try {
          projects = await projectApi.getOpenProjects();
        } catch {
          return;
        }
        if (cancelled) return;

        let project = projects.find((item) => item.projectId === targetId) ?? null;
        const rootPath = (stored?.projectId === targetId
          ? stored.projectRootPath?.trim()
          : "")
          || (last?.projectId === targetId ? last.projectRootPath?.trim() : "")
          || "";
        if (!project && rootPath) {
          try {
            project = await projectApi.openProject({ rootPath });
          } catch {
            project = null;
          }
        }
        if (cancelled || !project) return;

        const urlProjectId = url.projectId?.trim() || "";
        const keepSession = Boolean(urlInvestigationId)
          || (Boolean(urlProjectId)
            && urlProjectId === stored?.projectId
            && stored?.projectId === project.projectId);
        try { await activateProject(project, { keepSession, restoreInvestigation: false }); } catch { return; }
        if (cancelled) return;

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

      if (cancelled || url.section === "reports" || urlInvestigationId || !last?.investigationId) return;
      if (domain === "frac" && (last.projectId || null) !== (activeProjectRef.current?.projectId ?? null)) return;
      requestOpenInvestigation(last.investigationId, last.projectId || "");
    };

    void restore();
    return () => {
      cancelled = true;
    };
  // Restore only once; changing presentation must not reopen a stale investigation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo(
    () => ({
      context,
      activeProject,
      projectInvestigations,
      projectInvestigationsLoading,
      projectListRevision,
      notifyProjectsChanged,
      investigationRequest,
      setRecordingSession,
      setActiveInvestigation,
      clearInvestigation,
      setActiveProject,
      activateProject,
      confirmProjectChange,
      registerProjectChangeGuard,
      refreshProjectInvestigations,
      requestOpenInvestigation,
      setMode,
      registerSaveRecordingAsProject,
      saveRecordingAsProject,
    }),
    [
      context,
      activeProject,
      projectInvestigations,
      projectInvestigationsLoading,
      projectListRevision,
      notifyProjectsChanged,
      investigationRequest,
      setRecordingSession,
      setActiveInvestigation,
      clearInvestigation,
      setActiveProject,
      activateProject,
      confirmProjectChange,
      registerProjectChangeGuard,
      refreshProjectInvestigations,
      requestOpenInvestigation,
      setMode,
      registerSaveRecordingAsProject,
      saveRecordingAsProject,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  }
  return value;
}

export function useOptionalWorkspace(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}
