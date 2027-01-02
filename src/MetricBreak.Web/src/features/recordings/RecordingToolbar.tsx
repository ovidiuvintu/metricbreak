import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { Box, Button, Chip, Stack, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import UploadFileIcon from "@mui/icons-material/UploadFile";

export type TreatmentWorkspaceMode = "inspect" | "debug";

interface RecordingToolbarProps {
  mode?: TreatmentWorkspaceMode;
  onModeChange?: (mode: TreatmentWorkspaceMode) => void;
  recordingName: string | null;
  sampleCount: number | null;
  investigationLabel: string | null;
  investigationSaved: boolean;
  returnToTriage: boolean;
  busy: boolean;
  saveBusy: boolean;
  hasChannels: boolean;
  onOpenInvestigation: () => void;
  onReturnToTriage: () => void;
  onSaveInvestigation: () => void;
  onRefresh: () => void;
  onAddBreakpoint: () => void;
  onImport: () => void;
}

export function RecordingToolbar({
  mode, onModeChange, recordingName, sampleCount, investigationLabel, investigationSaved, returnToTriage,
  busy, saveBusy, hasChannels, onOpenInvestigation, onReturnToTriage,
  onSaveInvestigation, onRefresh, onAddBreakpoint, onImport,
}: RecordingToolbarProps) {
  const domainText = useDomainText();
  return (
    <Box sx={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      width: "100%",
      minWidth: 0,
      gap: 1,
    }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
          {recordingName ?? domainText("Recording Workspace")}
        </Typography>
        {sampleCount !== null && (
          <Typography variant="caption" color="text.secondary" component="div" noWrap>
            {sampleCount.toLocaleString()} samples
          </Typography>
        )}
        {investigationLabel && (
          <Chip size="small" label={investigationLabel} variant="outlined" color="primary"
            onClick={onOpenInvestigation} sx={{ mt: 0.5, maxWidth: "100%" }} />
        )}
      </Box>

      <Stack direction="row" spacing={1} useFlexGap sx={{ minWidth: 0, flexShrink: 1, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" }}>
        {sampleCount !== null && mode && onModeChange && (
          <ToggleButtonGroup exclusive size="small" value={mode} aria-label="Treatment workspace mode"
            onChange={(_, value: TreatmentWorkspaceMode | null) => { if (value) onModeChange(value); }}>
            <ToggleButton value="inspect" sx={{ textTransform: "none" }}>Inspect</ToggleButton>
            <ToggleButton value="debug" title="Step through and manage breakpoints" sx={{ textTransform: "none" }}>Debug</ToggleButton>
          </ToggleButtonGroup>
        )}
        {returnToTriage && (
          <Button size="small" variant="outlined" onClick={onReturnToTriage}>{domainText("Back to triage")}</Button>
        )}
        {sampleCount !== null && (
          <>
            <Button size="small" variant="contained" onClick={onSaveInvestigation} disabled={busy || saveBusy}>
              {investigationSaved ? "Save investigation" : "Save as investigation"}
            </Button>
            <Button size="small" variant="outlined" startIcon={<RefreshIcon />} onClick={onRefresh} disabled={busy}>
              Refresh
            </Button>
            {mode !== "inspect" && <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={onAddBreakpoint}
              disabled={busy || !hasChannels}>
              Add breakpoint
            </Button>}
          </>
        )}
        <Button size="small" variant="contained" startIcon={<UploadFileIcon />} onClick={onImport} disabled={busy}>
          Import CSV
        </Button>
      </Stack>
    </Box>
  );
}
