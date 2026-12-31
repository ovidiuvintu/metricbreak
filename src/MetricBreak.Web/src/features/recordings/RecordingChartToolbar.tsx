import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { Box, Button, Checkbox, ListItemText, Menu, MenuItem, Typography } from "@mui/material";
import ZoomInOutlinedIcon from "@mui/icons-material/ZoomInOutlined";
import ZoomOutOutlinedIcon from "@mui/icons-material/ZoomOutOutlined";
import CenterFocusStrongOutlinedIcon from "@mui/icons-material/CenterFocusStrongOutlined";
import SpeakerNotesOutlinedIcon from "@mui/icons-material/SpeakerNotesOutlined";
import SpeakerNotesOffOutlinedIcon from "@mui/icons-material/SpeakerNotesOffOutlined";

import { isNumericChartChannel, type AxisPins } from "./chartAxisAssignment";
import type { ChannelMetadata } from "./channelMetadata";
import type { SampleRangeItem } from "./sampleTypes";
import { formatElapsed } from "./recordingChartFormatting";

interface RecordingChartToolbarProps {
  sampleCount: number;
  currentSequence: number | null;
  currentTimestampNanoseconds?: number | string | null;
  timestampOrigin: "Unix" | "Elapsed";
  onCursorContextMenu: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void;
  selectedChannelIds: string[];
  hasRightAxis: boolean;
  axisPins: AxisPins;
  onClearAxisPins?: () => void;
  onAxisPinChange: (channelId: string, side: "left" | "right") => void;
  channels: ChannelMetadata[];
  samples: SampleRangeItem[];
  rightAxisSet: ReadonlySet<string>;
  loading: boolean;
  handleZoomOut: () => void;
  handleZoomIn: () => void;
  handleZoomToReplay: () => void;
  handleResetZoom: () => void;
  handleResetYZoom: () => void;
  yZoomAvailable: boolean;
  yZoomActive: boolean;
  chartTooltipsEnabled: boolean;
  chartTooltipsAvailable: boolean;
  onToggleChartTooltips: () => void;
  stageView: boolean;
  onStageViewChange: (enabled: boolean) => void;
  stackedByUnit: boolean;
  onStackedByUnitChange: (enabled: boolean) => void;
}

export function RecordingChartToolbar({
  sampleCount, currentSequence, currentTimestampNanoseconds, timestampOrigin,
  onCursorContextMenu, selectedChannelIds, hasRightAxis, axisPins, onClearAxisPins,
  onAxisPinChange, channels, samples, rightAxisSet, loading, handleZoomOut,
  handleZoomIn, handleZoomToReplay, handleResetZoom, handleResetYZoom, yZoomAvailable, yZoomActive,
  chartTooltipsEnabled, chartTooltipsAvailable, onToggleChartTooltips,
  stageView, onStageViewChange, stackedByUnit, onStackedByUnitChange,
}: RecordingChartToolbarProps) {
  const domainText = useDomainText();
  const [axisMenuAnchor, setAxisMenuAnchor] = useState<HTMLElement | null>(null);

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.5,
        px: 0.5,
        py: 0.25,
        flexShrink: 0,
        flexWrap: "nowrap",
        overflowX: "auto",
      }}
    >
      {sampleCount > 0 && (
        <Typography
          variant="body2"
          noWrap
          onContextMenu={onCursorContextMenu}
          tabIndex={currentSequence == null ? -1 : 0}
          aria-haspopup="menu"
          aria-keyshortcuts="Shift+F10 ContextMenu"
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              onCursorContextMenu(event);
            }
          }}
          sx={{
            fontWeight: 400,
            color: "warning.main",
            fontVariantNumeric: "tabular-nums",
            flexShrink: 0,
            mr: "auto",
            cursor: "context-menu",
          }}
          title="Replay cursor. Right-click or press Shift+F10 for actions at this sample."
        >
          Current sample: {currentSequence?.toLocaleString() ?? "—"}
          {currentTimestampNanoseconds != null && (() => {
            if (timestampOrigin === "Elapsed") {
              return ` · ${formatElapsed(String(currentTimestampNanoseconds))}`;
            }
            try {
              const ms = Number(BigInt(currentTimestampNanoseconds) / 1_000_000n);
              const date = new Date(ms);
              return Number.isNaN(date.getTime()) ? "" : ` · ${date.toISOString().slice(11, 23)} UTC`;
            } catch { return ""; }
          })()}
        </Typography>
      )}
      <Button
        size="small"
        variant="outlined"
        aria-pressed={stageView}
        onClick={() => onStageViewChange(!stageView)}
        sx={{ bgcolor: "background.paper", flexShrink: 0, whiteSpace: "nowrap" }}
      >
        View: {stageView ? domainText("Current stage") : "Full treatment"}
      </Button>
      <Button
        size="small"
        variant="outlined"
        aria-pressed={stackedByUnit}
        onClick={() => onStackedByUnitChange(!stackedByUnit)}
        title="Switch between overlaid series and synchronized charts grouped by unit"
        sx={{ bgcolor: "background.paper", flexShrink: 0, whiteSpace: "nowrap" }}
      >
        Layout: {stackedByUnit ? "By unit" : "Overlay"}
      </Button>
      <Button
        size="small"
        variant="outlined"
        onClick={(event) => setAxisMenuAnchor(event.currentTarget)}
        disabled={stackedByUnit || selectedChannelIds.length === 0}
        aria-label="Configure Y axes"
        sx={{ bgcolor: "background.paper", flexShrink: 0, whiteSpace: "nowrap" }}
      >
        Y Axes{hasRightAxis ? ": 2" : ": 1"}
      </Button>
      <Menu
        anchorEl={axisMenuAnchor}
        open={Boolean(axisMenuAnchor)}
        onClose={() => setAxisMenuAnchor(null)}
        slotProps={{ list: { 'aria-label': 'Channels plotted on right Y axis' } }}
      >
        <MenuItem disabled sx={{ opacity: 1, fontSize: "0.75rem" }}>
          Tap a channel to pin it to the opposite axis. Use A in the channel list for auto.
        </MenuItem>
        {Object.keys(axisPins).length > 0 && onClearAxisPins && (
          <MenuItem
            onClick={() => {
              onClearAxisPins();
              setAxisMenuAnchor(null);
            }}
          >
            Reset all axes to auto
          </MenuItem>
        )}
        {channels.filter((channel) => selectedChannelIds.includes(channel.channelId) && isNumericChartChannel(samples, channel.channelId)).map((channel) => {
          const onRight = rightAxisSet.has(channel.channelId);
          const pinned = axisPins[channel.channelId];
          return (
          <MenuItem
            key={channel.channelId}
            onClick={() => onAxisPinChange(channel.channelId, onRight ? "left" : "right")}
          >
            <Checkbox size="small" checked={onRight} tabIndex={-1} disableRipple />
            <ListItemText
              primary={channel.name}
              secondary={
                `${onRight ? "Right" : "Left"} axis${pinned ? " (pinned)" : " (auto)"}${channel.unit ? ` · ${channel.unit}` : ""}`
              }
            />
          </MenuItem>
          );
        })}
      </Menu>
      <Button
        size="small"
        variant="outlined"
        onClick={handleResetYZoom}
        disabled={loading || !yZoomAvailable}
        title="Scroll over Y-axis labels (or Alt+scroll over the plot) to zoom vertically. Fit Y restores automatic scaling."
        sx={{ bgcolor: yZoomActive ? "action.selected" : "background.paper", flexShrink: 0, whiteSpace: "nowrap" }}
      >
        Fit Y
      </Button>
      <Box component="span" sx={{ display: "inline-flex", flexShrink: 0 }}
        title={!chartTooltipsAvailable ? "Enable Show tooltips in Settings to use sample-value tooltips" : undefined}>
        <Button
          size="small"
          variant="outlined"
          aria-label="Chart tooltips"
          aria-pressed={chartTooltipsEnabled}
          disabled={!chartTooltipsAvailable}
          title={chartTooltipsEnabled ? "Sample-value tooltips on — click to turn off" : "Sample-value tooltips off — click to turn on"}
          onClick={onToggleChartTooltips}
          sx={{
            bgcolor: chartTooltipsEnabled ? "action.selected" : "background.paper",
            color: chartTooltipsEnabled ? "primary.main" : "text.secondary",
            minWidth: 0, px: 1, flexShrink: 0,
          }}
        >
          {chartTooltipsEnabled ? <SpeakerNotesOutlinedIcon fontSize="small" /> : <SpeakerNotesOffOutlinedIcon fontSize="small" />}
        </Button>
      </Box>
      <Button
        size="small"
        variant="outlined"
        onClick={handleZoomOut}
        disabled={loading || samples.length === 0}
        title="Zoom out (−)"
        aria-label="Zoom out"
        sx={{ bgcolor: "background.paper", minWidth: 0, px: 1, flexShrink: 0 }}
      >
        <ZoomOutOutlinedIcon fontSize="small" />
      </Button>
      <Button
        size="small"
        variant="outlined"
        onClick={handleZoomIn}
        disabled={loading || samples.length === 0}
        title="Zoom in (+)"
        aria-label="Zoom in"
        sx={{ bgcolor: "background.paper", minWidth: 0, px: 1, flexShrink: 0 }}
      >
        <ZoomInOutlinedIcon fontSize="small" />
      </Button>
      <Button
        size="small"
        variant="outlined"
        onClick={handleZoomToReplay}
        disabled={loading || samples.length === 0 || currentSequence == null}
        title="Zoom viewport to replay cursor (F)"
        aria-label="Zoom to replay cursor"
        sx={{ bgcolor: "background.paper", minWidth: 0, px: 1, flexShrink: 0 }}
      >
        <CenterFocusStrongOutlinedIcon fontSize="small" />
      </Button>
      <Button
        size="small"
        variant="outlined"
        onClick={handleResetZoom}
        disabled={loading || samples.length === 0}
        title="Fit current chart page (0)"
        sx={{ bgcolor: "background.paper", flexShrink: 0, whiteSpace: "nowrap" }}
      >
        Fit page
      </Button>
    </Box>
  );
}
