import { useDomainPresentation } from "../presentation/DomainPresentationProvider";
import {
  Box,
  FormControlLabel,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import type { PaletteMode } from "@mui/material";
import { ProjectFolderSettings } from "./ProjectFolderSettings";
import { CsvMappingSettings } from "./CsvMappingSettings";
import { SettingsCard } from "./SettingsCard";
import { TriageSettings } from "./TriageSettings";
import { WorkspaceResetPanel } from "./WorkspaceResetPanel";
import { productBuildInfo } from "./productBuildInfo";

interface AppSettingsPanelProps {
  themeMode: PaletteMode;
  onToggleTheme: () => void;
  tooltipsEnabled: boolean;
  onToggleTooltips: () => void;
  slidingWindow: boolean;
  onSlidingWindowChange: (enabled: boolean) => void;
}

export function AppSettingsPanel({
  themeMode,
  onToggleTheme,
  tooltipsEnabled,
  onToggleTooltips,
  slidingWindow,
  onSlidingWindowChange,
}: AppSettingsPanelProps) {
  const { domain, setDomain, text: domainText } = useDomainPresentation();
  return (
    <Box sx={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, maxWidth: 1000, overflow: "hidden" }}>
      <Box sx={{ flexShrink: 0, px: { xs: 1, md: 2 }, pt: { xs: 1, md: 2 }, pb: 1 }}>
        <Typography variant="h6">Settings</Typography>
        <Typography variant="body2" color="text.secondary">{domainText("Application preferences and the project storage location.")}</Typography>
      </Box>
      <Box
        role="region"
        aria-label="Settings content"
        tabIndex={0}
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain", px: { xs: 1, md: 2 }, pb: { xs: 1, md: 2 } }}
      >
        <Stack spacing={2}>
          <Typography variant="overline" color="text.secondary">General</Typography>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" },
          gap: 2,
        }}
      >
        <SettingsCard title="Engineering domain" description="Choose terminology for the workspace. This does not change imported data or analysis rules.">
          <FormControl fullWidth size="small">
            <InputLabel id="engineering-domain-label">Engineering domain</InputLabel>
            <Select labelId="engineering-domain-label" label="Engineering domain" value={domain}
              onChange={(event) => setDomain(event.target.value === "frac" ? "frac" : "general")}>
              <MenuItem value="frac">Hydraulic fracturing</MenuItem>
              <MenuItem value="general">General telemetry</MenuItem>
            </Select>
          </FormControl>
        </SettingsCard>

        <SettingsCard title="Appearance" description="Choose the colour theme.">
          <FormControlLabel
            control={<Switch checked={themeMode === "dark"} onChange={onToggleTheme} />}
            label="Dark mode"
          />
          <FormControlLabel
            control={<Switch checked={tooltipsEnabled} onChange={onToggleTooltips} />}
            label="Show tooltips"
          />
        </SettingsCard>

        <SettingsCard
          title="Chart"
          description="While playback is running, the chart can follow the cursor by sliding the visible samples. Turn this off to stay on fixed pages and use Previous and Next."
        >
          <FormControlLabel
            control={
              <Switch
                checked={slidingWindow}
                onChange={(_, checked) => onSlidingWindowChange(checked)}
              />
            }
            label="Slide the chart with playback"
          />
        </SettingsCard>

        <TriageSettings />
        <ProjectFolderSettings />
        <CsvMappingSettings />
      </Box>

      <SettingsCard title="About" description="Include this information when reporting a problem.">
        <Typography variant="body1">MetricBreak v{productBuildInfo.version}</Typography>
        <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
          Build: {productBuildInfo.buildIdentifier}
        </Typography>
        {productBuildInfo.buildIdentifier === "local" && (
          <Typography variant="caption" color="text.secondary">Local development build (not a release artifact).</Typography>
        )}
      </SettingsCard>

                <Typography variant="overline" color="error">Danger zone</Typography>
                <WorkspaceResetPanel />
              </Stack>
            </Box>
          </Box>
        );
      }
