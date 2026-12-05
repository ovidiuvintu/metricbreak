import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, IconButton, Tooltip, Typography, } from "@mui/material";
import SkipPreviousIcon from "@mui/icons-material/SkipPrevious";
import NavigateBeforeIcon from "@mui/icons-material/NavigateBefore";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PauseIcon from "@mui/icons-material/Pause";
import StopIcon from "@mui/icons-material/Stop";
import FastForwardIcon from "@mui/icons-material/FastForward";
export function ReplayControls({ currentSequence, sampleCount, busy, onStepForward, onStepBackward, onReset, onContinue, playbackState, onPlay, onPause, onStop, }) {
    const atStart = currentSequence <= 0;
    const atEnd = sampleCount === 0 ||
        currentSequence >= sampleCount - 1;
    return (_jsxs(Box, { sx: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            minHeight: 40,
        }, children: [_jsxs(Box, { sx: { display: "flex", gap: 0.5 }, children: [_jsx(Tooltip, { title: "Reset to beginning", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || playbackState === "playing" || atStart, onClick: onReset, "aria-label": "Reset replay", children: _jsx(SkipPreviousIcon, {}) }) }) }), _jsx(Tooltip, { title: "Step backward", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || playbackState === "playing" || atStart, onClick: onStepBackward, "aria-label": "Step backward", children: _jsx(NavigateBeforeIcon, {}) }) }) }), _jsx(Tooltip, { title: "Step forward", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || playbackState === "playing" || atEnd, onClick: onStepForward, "aria-label": "Step forward", children: _jsx(NavigateNextIcon, {}) }) }) }), _jsx(Tooltip, { title: "Continue to next breakpoint", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || playbackState === "playing" || atEnd, onClick: onContinue, "aria-label": "Continue replay", children: _jsx(FastForwardIcon, {}) }) }) }), _jsx(Tooltip, { title: playbackState === "playing" ? "Pause playback" : "Play recording", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || (playbackState !== "playing" && atEnd), onClick: playbackState === "playing" ? onPause : onPlay, "aria-label": playbackState === "playing" ? "Pause playback" : "Play recording", children: playbackState === "playing" ? _jsx(PauseIcon, {}) : _jsx(PlayArrowIcon, {}) }) }) }), _jsx(Tooltip, { title: "Stop playback and reset", children: _jsx("span", { children: _jsx(IconButton, { size: "small", disabled: busy || (playbackState === "stopped" && atStart), onClick: onStop, "aria-label": "Stop playback", children: _jsx(StopIcon, {}) }) }) })] }), _jsxs(Typography, { variant: "caption", color: "text.secondary", sx: { fontVariantNumeric: "tabular-nums" }, children: ["Sequence ", currentSequence.toLocaleString(), " /", " ", Math.max(0, sampleCount - 1).toLocaleString()] })] }));
}
