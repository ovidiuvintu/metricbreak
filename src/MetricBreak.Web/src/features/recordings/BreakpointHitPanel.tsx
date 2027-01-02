import CloseIcon from "@mui/icons-material/Close";
import { Alert, Button, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import BookmarkAddOutlinedIcon from "@mui/icons-material/BookmarkAddOutlined";
import type { ReactNode } from "react";

interface BreakpointHitPanelProps {
  sequence: number;
  label: string | null;
  currentSequence: number;
  playing: boolean;
  busy: boolean;
  onGoToHit: () => void;
  onBookmarkHit: () => void;
  onDismiss: () => void;
  hiddenChannelNames?: string[];
  onShowChannels?: () => void;
  children: ReactNode;
  onStepThrough?: () => void;
}

/** The hit describes a recorded observation, not the mutable replay cursor. */
export function BreakpointHitPanel({
  sequence, label, currentSequence, playing, busy,
  onGoToHit, onBookmarkHit, onDismiss, hiddenChannelNames = [], onShowChannels, children, onStepThrough,
}: BreakpointHitPanelProps) {
  const atHit = !playing && currentSequence === sequence;
  const summary = `${atHit ? "Breakpoint hit" : "Last breakpoint hit"} at sample ${sequence.toLocaleString()}${label ? ` (${label})` : ""}.`;

  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={1}
      sx={{ flexShrink: 0, mb: 0.5, alignItems: "flex-start" }}
    >
      <Alert
        severity="info"
        variant={atHit ? "standard" : "outlined"}
        icon={atHit ? undefined : false}
        sx={{
          flex: 1, minWidth: 0, alignSelf: { xs: "stretch", sm: "flex-start" },
          py: playing ? 0 : undefined,
          "& .MuiAlert-message": { flex: 1, minWidth: 0 },
        }}
        action={
          <Tooltip title="Dismiss breakpoint hit">
            <IconButton size="small" color="inherit" aria-label="Dismiss breakpoint hit" onClick={onDismiss}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        }
      >
        <Stack
          direction="row"
          spacing={0.5}
          useFlexGap
          sx={{ flexWrap: "wrap", alignItems: "center" }}
        >
          <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{summary}</Typography>
          {!playing && !atHit && (
                    <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        disabled={busy}
                        onClick={onGoToHit}
                    >
                        Go to hit
                    </Button>
          )}
          {!playing && hiddenChannelNames.length > 0 && onShowChannels && (
            <>
              <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>
                {hiddenChannelNames.length === 1
                  ? `${hiddenChannelNames[0]} is not on chart.`
                  : `${hiddenChannelNames.length} related channels are not on chart.`}
              </Typography>
              <Button size="small" variant="outlined" color="inherit" disabled={busy} onClick={onShowChannels}>
                {hiddenChannelNames.length === 1 ? "Show channel" : "Show related channels"}
              </Button>
            </>
          )}
          {!playing && (
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<BookmarkAddOutlinedIcon />}
                        disabled={busy}
                        onClick={onBookmarkHit}
                    >
                        Bookmark hit
                    </Button>
          )}
        </Stack>
        {atHit && (
          <Typography variant="caption" color="inherit">
            {onStepThrough ? <Button size="small" color="inherit" onClick={onStepThrough}>Step through</Button> : "Step backward to inspect the lead-up."}
          </Typography>
        )}
      </Alert>
      {!playing && children}
    </Stack>
  );
}
