import { useEffect, useMemo, useState } from "react";

import {
  Box,
  CssBaseline,
  ThemeProvider,
  type PaletteMode,
} from "@mui/material";

import { createMetricBreakTheme } from "./theme/theme";
import { DomainPresentationProvider } from "./presentation/DomainPresentationProvider";
import { TooltipPreferenceProvider } from "./theme/TooltipPreference";
import { AppShell } from "./app/AppShell";
import type { AppSection } from "./app/AppSidebar";
import { readAppUrlState, writeAppUrlState } from "./app/appNavigationUrl";
import { RecordingDashboard } from "./features/recordings/RecordingDashboard";
import { useWorkspace, WorkspaceProvider } from "./workspace/WorkspaceProvider";

const THEME_STORAGE_KEY = "metricbreak-theme";
const TOOLTIPS_STORAGE_KEY = "metricbreak-tooltips";
const CHART_PLOT_CONTEXT_ATTR = "data-chart-plot";

function WorkspaceUrlSync({ section }: { section: AppSection }) {
  const { context } = useWorkspace();

  useEffect(() => {
    writeAppUrlState({
      section,
      projectId: context.projectId,
      investigationId: section === "reports" ? null : context.investigationId,
    });
  }, [section, context.projectId, context.investigationId]);

  return null;
}

function getInitialTooltipsEnabled(): boolean {
  try {
    return localStorage.getItem(TOOLTIPS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function isChartPlotContextMenu(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(`[${CHART_PLOT_CONTEXT_ATTR}]`));
}

function getInitialThemeMode(): PaletteMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);

    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Storage may be unavailable.
  }

  return "light";
}

export default function App() {
  const [mode, setMode] = useState<PaletteMode>(
    getInitialThemeMode
  );
  const [tooltipsEnabled, setTooltipsEnabled] = useState(getInitialTooltipsEnabled);

  const initialUrl = readAppUrlState();
  const [section, setSection] = useState<AppSection>(
    initialUrl.section ?? "dashboard",
  );
  const [deepLinkInvestigation, setDeepLinkInvestigation] = useState<{
    investigationId: string;
    projectId: string;
  } | null>(
    initialUrl.section !== "reports" && initialUrl.investigationId
      ? {
          investigationId: initialUrl.investigationId,
          projectId: initialUrl.projectId ?? "",
        }
      : null,
  );

  const selectSection = (next: AppSection) => {
    setSection(next);
  };

  const theme = useMemo(
    () => createMetricBreakTheme(mode, tooltipsEnabled),
    [mode, tooltipsEnabled]
  );

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      if (isChartPlotContextMenu(event.target)) return;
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
    } catch {
      // Continue using the theme in memory.
    }
  };

  const toggleTooltips = () => {
    const next = !tooltipsEnabled;
    setTooltipsEnabled(next);

    try {
      localStorage.setItem(TOOLTIPS_STORAGE_KEY, String(next));
    } catch {
      // Continue using the preference in memory.
    }
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <DomainPresentationProvider>
      <TooltipPreferenceProvider enabled={tooltipsEnabled}>

      <Box
        sx={{
          minHeight: "100vh",
          bgcolor: "background.default",
          color: "text.primary",
        }}
      >
        <WorkspaceProvider>
          <WorkspaceUrlSync section={section} />
          <AppShell
            onToggleTheme={toggleTheme}
            selected={section}
            onSelectSection={selectSection}
          >
            <RecordingDashboard
              section={section}
              onSelectSection={selectSection}
              themeMode={mode}
              onToggleTheme={toggleTheme}
              tooltipsEnabled={tooltipsEnabled}
              onToggleTooltips={toggleTooltips}
              deepLinkInvestigation={deepLinkInvestigation}
              onDeepLinkHandled={() => setDeepLinkInvestigation(null)}
              onInvestigationOpened={(investigationId, projectId) => {
                setDeepLinkInvestigation({ investigationId, projectId });
              }}
            />
          </AppShell>
        </WorkspaceProvider>
      </Box>
      </TooltipPreferenceProvider>
      </DomainPresentationProvider>
    </ThemeProvider>
  );
}
