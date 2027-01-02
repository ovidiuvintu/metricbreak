
import { useRef, useState } from "react";

import {
  Box,
  IconButton,
  FormControlLabel,
  Paper,
  Switch,
  Tooltip,
  Typography,
} from "@mui/material";

import NavigateBeforeIcon from "@mui/icons-material/NavigateBefore";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";

import type { TooltipProps } from "@mui/material";
import { useTooltipsEnabled } from "../../theme/tooltipPreferenceContext";
import type { CurrentSample } from "./sessionTypes";
import { describeCalculation } from "./calculatedChannels";
import { formatChannelUnit, type ChannelMetadata } from "./channelMetadata";
import type { SampleRangeItem } from "./sampleTypes";

interface ChannelListProps {
  sample?: CurrentSample | null;
  previousSample?: CurrentSample | SampleRangeItem | null;
  channels: ChannelMetadata[];
  selectedChannelIds?: string[];
  seriesColors?: Record<string, string>;
  navigationBusy?: boolean;
  showChangeNavigation?: boolean;
  onNextChange?: (channelId: string) => void;
  onPreviousChange?: (channelId: string) => void;
}

function formatChannelValue(
  sample: CurrentSample | SampleRangeItem | null | undefined,
  channelId: string,
): string {
  const typed = sample?.typedChannels?.[channelId];
  if (typed !== undefined) {
    if (typed.valueType === "Missing" || typed.value === null) return "N/A";
    switch (typed.valueType) {
      case "Numeric":
        return Number.isFinite(typed.value) ? typed.value.toLocaleString() : "N/A";
      case "Boolean":
        return typed.value ? "True" : "False";
      case "Categorical":
        return typed.value;
    }
  }
  const numeric = sample?.channels?.[channelId];
  return numeric == null || !Number.isFinite(numeric) ? "N/A" : numeric.toLocaleString();
}

// Compare original typed values, not formatted strings (which can round numbers).
function readChannelValue(
  sample: CurrentSample | SampleRangeItem,
  channelId: string,
): { type: string; value: string | number | boolean | null } {
  const typed = sample.typedChannels?.[channelId];
  if (typed) {
    if (typed.valueType === "Missing" || typed.value === null) {
      return { type: "Missing", value: null };
    }
    return { type: typed.valueType, value: typed.value };
  }
  const numeric = sample.channels?.[channelId];
  return numeric == null || !Number.isFinite(numeric)
    ? { type: "Missing", value: null }
    : { type: "Numeric", value: numeric };
}

function hasChannelChanged(
  current: CurrentSample | null | undefined,
  previous: CurrentSample | SampleRangeItem | null | undefined,
  channelId: string,
): boolean {
  if (!current || !previous || current.sequence !== previous.sequence + 1) return false;
  const a = readChannelValue(current, channelId);
  const b = readChannelValue(previous, channelId);
  return a.type !== b.type || !Object.is(a.value, b.value);
}

function numericChangeColor(
  current: CurrentSample | null | undefined,
  previous: CurrentSample | SampleRangeItem | null | undefined,
  channelId: string,
): "success.main" | "error.main" | undefined {
  if (!current || !previous) return undefined;
  const currentValue = readChannelValue(current, channelId);
  const previousValue = readChannelValue(previous, channelId);
  if (
    currentValue.type !== "Numeric" ||
    previousValue.type !== "Numeric" ||
    typeof currentValue.value !== "number" ||
    typeof previousValue.value !== "number"
  ) {
    return undefined;
  }
  if (currentValue.value > previousValue.value) return "success.main";
  if (currentValue.value < previousValue.value) return "error.main";
  return undefined;
}

// A tooltip can outlive its anchor during a scroll. Keep the overlay in the
// viewport rather than allowing absolute positioning to expand document overflow.
const valueTooltipSlots: TooltipProps["slotProps"] = {
  popper: {
    disablePortal: false,
    popperOptions: { strategy: "fixed" },
    modifiers: [{ name: "preventOverflow", options: { altAxis: true, padding: 8 } }],
  },
  tooltip: {
    sx: { maxWidth: "min(300px, calc(100vw - 32px))", overflowWrap: "anywhere" },
  },
};

export function ChannelList({
  sample,
  previousSample,
  channels,
  selectedChannelIds,
  seriesColors,
  navigationBusy = false,
  showChangeNavigation = true,
  onNextChange,
  onPreviousChange,
}: ChannelListProps) {
  const [showAll, setShowAll] = useState(false);
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
  const tooltipSuppressed = useRef(false);
  const tooltipsEnabled = useTooltipsEnabled();

  const closeTooltipsForScroll = () => {
    // Also reject a delayed hover callback queued just before scrolling.
    tooltipSuppressed.current = true;
    setActiveTooltip(null);
  };

  const allowTooltip = () => {
    tooltipSuppressed.current = false;
  };

  const tooltipProps = (channelId: string, kind: string): Partial<TooltipProps> => {
    const key = `${channelId}:${kind}`;
    return {
      open: tooltipsEnabled && activeTooltip === key,
      onOpen: () => {
        if (tooltipsEnabled && !tooltipSuppressed.current) setActiveTooltip(key);
      },
      onClose: () => setActiveTooltip(current => current === key ? null : current),
      placement: "left",
      disableInteractive: true,
      slotProps: valueTooltipSlots,
    };
  };

  const selectedIds = new Set(selectedChannelIds ?? []);

  const visibleChannels =
    showAll || selectedChannelIds === undefined
      ? channels
      : channels.filter((channel) =>
          selectedIds.has(channel.channelId)
        );

  return (
    <Paper
      variant="outlined"
      onScrollCapture={closeTooltipsForScroll}
      onWheelCapture={closeTooltipsForScroll}
      onPointerMoveCapture={allowTooltip}
      onFocusCapture={allowTooltip}
      onTouchStartCapture={allowTooltip}
      sx={{
        width: "100%",
        minWidth: 0,
        overflow: "hidden",
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Display options */}
      <Box
        sx={{
          px: 1,
          py: 0.5,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1,
          flexShrink: 0,
        }}
      >
        <FormControlLabel
          sx={{
            m: 0,
            "& .MuiFormControlLabel-label": {
              fontSize: "0.75rem",
            },
          }}
          control={
            <Switch
              size="small"
              checked={showAll}
              onChange={(_, checked) => setShowAll(checked)}
            />
          }
          label="Show all channels"
        />

        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ flexShrink: 0 }}
        >
          {visibleChannels.length}/{channels.length}
        </Typography>
      </Box>
      {sample && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ px: 1, pb: 0.5, display: "block" }}
        >
          A change shows the previous sample, then this one.
        </Typography>
      )}

      {/* One grid for every row. Cap long values so they cannot crowd out the fixed unit and navigation columns. */}
      <Box
        role="region"
        aria-label="Channel values"
        sx={{
          width: "100%",
          minWidth: 0,
          overflowX: "hidden",
          overflowY: "auto",
          scrollbarGutter: "stable",
          overscrollBehavior: "contain",
          flex: 1,
          minHeight: 0,
          display: "grid",
          gridTemplateColumns: showChangeNavigation ? "minmax(0, 1fr) fit-content(26%) minmax(0, 4.75rem) max-content" : "minmax(0, 1fr) fit-content(26%) minmax(0, 5.5rem)",
          alignItems: "start",
          alignContent: "start",
        }}
      >
        {visibleChannels.map((channel) => {
          const displayValue = formatChannelValue(sample, channel.channelId);
          const changed = hasChannelChanged(sample, previousSample, channel.channelId);
          const changeColor = numericChangeColor(sample, previousSample, channel.channelId);
          const previousValue = changed
            ? formatChannelValue(previousSample, channel.channelId)
            : null;
          const comparison = previousValue != null
            ? `${previousValue} → ${displayValue}`
            : displayValue;
          const unit = formatChannelUnit(channel.unit);

          return (
            <Box
              key={channel.channelId}
              sx={{
                display: "grid",
                gridColumn: "1 / -1",
                gridTemplateColumns: "subgrid",
                alignItems: "start",
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <Box
                sx={{
                  minWidth: 0,
                  px: 1,
                  py: 0.5,
                }}
              >
                <Box sx={{ display: "flex", alignItems: "flex-start", gap: 0.75, minWidth: 0 }}>
                  <Box
                    aria-hidden
                    sx={{
                      width: 8,
                      height: 8,
                      mt: "0.28rem",
                      borderRadius: "50%",
                      bgcolor: seriesColors?.[channel.channelId] ?? "text.disabled",
                      flexShrink: 0,
                    }}
                  />
                  <Tooltip {...tooltipProps(channel.channelId, "name")} title={channel.calculation ? `Calculated: ${describeCalculation(channel.calculation)}` : channel.name} arrow>
                    <Typography
                      component="span"
                      variant="caption"
                      color="text.secondary"
                      noWrap
                      sx={{ display: "block", minWidth: 0 }}
                    >
                      {channel.name}{channel.calculation ? " ƒ" : ""}
                    </Typography>
                  </Tooltip>
                </Box>
              </Box>

              <Box
                sx={{
                  minWidth: 0,
                  whiteSpace: "nowrap",
                  textAlign: "right",
                  py: 0.5,
                  pl: 1,
                }}
              >
                <Tooltip
                  {...tooltipProps(channel.channelId, "value")}
                  title={comparison === "N/A" ? "No value available" : comparison}
                  arrow
                >
                  <Box sx={{ lineHeight: 1.2, minHeight: "2.15rem" }}>
                    <Typography
                      component="span"
                      variant="caption"
                      noWrap
                      sx={{
                        display: "block",
                        fontVariantNumeric: "tabular-nums",
                        color: changeColor ?? (changed ? "warning.main" : "text.primary"),
                      }}
                    >
                      {displayValue}
                    </Typography>
                    <Typography
                      component="span"
                      variant="caption"
                      color="text.secondary"
                      noWrap
                      sx={{
                        display: "block",
                        fontSize: "0.7rem",
                         fontVariantNumeric: "tabular-nums",
                        visibility: previousValue != null ? "visible" : "hidden",
                      }}
                    >
                      {previousValue != null ? `was ${previousValue}` : "\u00a0"}
                    </Typography>
                  </Box>
                </Tooltip>
              </Box>

              <Box
                sx={{
                  minWidth: 0,
                  whiteSpace: "nowrap",
                  textAlign: "left",
                  py: 0.5,
                  pl: 0.75,
                  pr: 0.5,
                }}
              >
                <Tooltip {...tooltipProps(channel.channelId, "unit")} title={unit.title} arrow>
                  <Typography
                    component="span"
                    variant="caption"
                    color="text.secondary"
                    noWrap
                    sx={{ display: "block" }}
                  >
                    {unit.label}
                  </Typography>
                </Tooltip>
              </Box>

              {showChangeNavigation && <Box
                sx={{
                  whiteSpace: "nowrap",
                  py: 0.25,
                  pr: 0.5,
                  pl: 0.5,
                }}
              >
                <Box sx={{ display: "flex" }}>
                  <Tooltip {...tooltipProps(channel.channelId, "previous")} title={`Previous change: ${channel.name}`}>
                    <span>
                      <IconButton
                        size="small"
                        sx={{ p: 0.25 }}
                        aria-label={`Previous change for ${channel.name}`}
                        disabled={navigationBusy || !onPreviousChange || !sample || sample.sequence <= 0}
                        onClick={() => onPreviousChange?.(channel.channelId)}
                      >
                        <NavigateBeforeIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip {...tooltipProps(channel.channelId, "next")} title={`Next change: ${channel.name}`}>
                    <span>
                      <IconButton
                        size="small"
                        sx={{ p: 0.25 }}
                        aria-label={`Next change for ${channel.name}`}
                        disabled={navigationBusy || !onNextChange || !sample}
                        onClick={() => onNextChange?.(channel.channelId)}
                      >
                        <NavigateNextIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Box>
              </Box>}
            </Box>
          );
        })}

        {visibleChannels.length === 0 && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", gridColumn: "1 / -1", px: 1, py: 0.75 }}
          >
            No channels selected. Select channels
            in the Channels tab or enable
            "Show all channels".
          </Typography>
        )}
      </Box>
    </Paper>
  );
}
