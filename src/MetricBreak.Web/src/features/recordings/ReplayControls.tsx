
import {
  Box,
  Button,
  IconButton,
  Tooltip,
  Typography,
} from "@mui/material";

import SkipPreviousIcon from "@mui/icons-material/SkipPrevious";
import NavigateBeforeIcon from "@mui/icons-material/NavigateBefore";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PauseIcon from "@mui/icons-material/Pause";
import StopIcon from "@mui/icons-material/Stop";
import FastForwardIcon from "@mui/icons-material/FastForward";

interface ReplayControlsProps {
  showDebugControls?: boolean;
  currentSequence: number;
  sampleCount: number;
  busy: boolean;
  onStepForward: () => void;
  onStepBackward: () => void;
  onReset: () => void;
  onContinue: () => void;
  playbackState: "stopped" | "playing" | "paused";
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
}

export function ReplayControls({
  showDebugControls = true,
  currentSequence,
  sampleCount,
  busy,
  onStepForward,
  onStepBackward,
  onReset,
  onContinue,
  playbackState,
  onPlay,
  onPause,
  onStop,
}: ReplayControlsProps) {
  const atStart = currentSequence <= 0;
  const atEnd =
    sampleCount === 0 ||
    currentSequence >= sampleCount - 1;

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 1,
        minHeight: 40,
        flexWrap: "wrap",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
        {showDebugControls && <>
        <Typography variant="caption" color="text.secondary">Step</Typography>
        <Tooltip title="Reset to beginning">
          <span>
            <IconButton
              size="small"
              disabled={busy || playbackState === "playing" || atStart}
              onClick={onReset}
              aria-label="Reset replay"
            >
              <SkipPreviousIcon />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Step backward one sample">
          <span>
            <IconButton
              size="small"
              disabled={busy || playbackState === "playing" || atStart}
              onClick={onStepBackward}
              aria-label="Step backward"
            >
              <NavigateBeforeIcon />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Step forward one sample">
          <span>
            <IconButton
              size="small"
              disabled={busy || playbackState === "playing" || atEnd}
              onClick={onStepForward}
              aria-label="Step forward"
            >
              <NavigateNextIcon />
            </IconButton>
          </span>
        </Tooltip>

        </>}
        <Tooltip title="Play samples in recorded time; stops at enabled breakpoints">
          <span>
            <Button
              size="small"
              disabled={busy || (playbackState !== "playing" && atEnd)}
              onClick={playbackState === "playing" ? onPause : onPlay}
              startIcon={playbackState === "playing" ? <PauseIcon /> : <PlayArrowIcon />}
            >
              {playbackState === "playing" ? "Pause" : "Play"}
            </Button>
          </span>
        </Tooltip>

        <Tooltip title="Stop playback and reset">
          <span>
            <IconButton
              size="small"
              disabled={busy || (playbackState === "stopped" && atStart)}
              onClick={onStop}
              aria-label="Stop playback"
            >
              <StopIcon />
            </IconButton>
          </span>
        </Tooltip>
        {showDebugControls && <Tooltip title="Continue to the next matching enabled breakpoint, not just one sample">
          <span>
            <Button
              size="small"
              variant="outlined"
              disabled={busy || playbackState === "playing" || atEnd}
              onClick={onContinue}
              startIcon={<FastForwardIcon />}
            >
              Find next hit
            </Button>
          </span>
        </Tooltip>}
      </Box>

      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ fontVariantNumeric: "tabular-nums" }}
      >
        Sequence {currentSequence.toLocaleString()} /{" "}
        {Math.max(0, sampleCount - 1).toLocaleString()}
      </Typography>
    </Box>
  );
}
