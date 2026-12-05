import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { Box, CssBaseline, ThemeProvider, } from "@mui/material";
import { createMetricBreakTheme } from "./theme/theme";
import { AppShell } from "./app/AppShell";
import { readAppUrlState, writeAppUrlState } from "./app/appNavigationUrl";
import { RecordingDashboard } from "./features/recordings/RecordingDashboard";
import { useWorkspace, WorkspaceProvider } from "./workspace/WorkspaceProvider";
const THEME_STORAGE_KEY = "metricbreak-theme";
const CHART_PLOT_CONTEXT_ATTR = "data-chart-plot";
function WorkspaceUrlSync({ section }) {
    const { context } = useWorkspace();
    useEffect(() => {
        writeAppUrlState({
            section,
            projectId: context.projectId,
            investigationId: context.investigationId,
        });
    }, [section, context.projectId, context.investigationId]);
    return null;
}
function isChartPlotContextMenu(target) {
    return target instanceof Element && Boolean(target.closest(`[${CHART_PLOT_CONTEXT_ATTR}]`));
}
function getInitialThemeMode() {
    try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === "light" || stored === "dark") {
            return stored;
        }
    }
    catch {
        // Storage may be unavailable.
    }
    return "light";
}
export default function App() {
    const [mode, setMode] = useState(getInitialThemeMode);
    const initialUrl = readAppUrlState();
    const [section, setSection] = useState(initialUrl.section ?? "dashboard");
    const [deepLinkInvestigation, setDeepLinkInvestigation] = useState(initialUrl.investigationId
        ? {
            investigationId: initialUrl.investigationId,
            projectId: initialUrl.projectId ?? "",
        }
        : null);
    const selectSection = (next) => {
        setSection(next);
    };
    const theme = useMemo(() => createMetricBreakTheme(mode), [mode]);
    useEffect(() => {
        const onContextMenu = (event) => {
            if (isChartPlotContextMenu(event.target))
                return;
            event.preventDefault();
        };
        document.addEventListener("contextmenu", onContextMenu, { capture: true });
        return () => document.removeEventListener("contextmenu", onContextMenu, { capture: true });
    }, []);
    const toggleTheme = () => {
        const next = mode === "light" ? "dark" : "light";
        setMode(next);
        try {
            localStorage.setItem(THEME_STORAGE_KEY, next);
        }
        catch {
            // Continue using the theme in memory.
        }
    };
    return (_jsxs(ThemeProvider, { theme: theme, children: [_jsx(CssBaseline, {}), _jsx(Box, { sx: {
                    minHeight: "100vh",
                    bgcolor: "background.default",
                    color: "text.primary",
                }, children: _jsxs(WorkspaceProvider, { children: [_jsx(WorkspaceUrlSync, { section: section }), _jsx(AppShell, { onToggleTheme: toggleTheme, selected: section, onSelectSection: selectSection, children: _jsx(RecordingDashboard, { section: section, onSelectSection: selectSection, themeMode: mode, onToggleTheme: toggleTheme, deepLinkInvestigation: deepLinkInvestigation, onDeepLinkHandled: () => setDeepLinkInvestigation(null), onInvestigationOpened: (investigationId, projectId) => {
                                    setDeepLinkInvestigation({ investigationId, projectId });
                                } }) })] }) })] }));
}
