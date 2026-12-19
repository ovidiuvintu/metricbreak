
import { useState } from "react";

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

import type { CurrentSample } from "./sessionTypes";
import { describeCalculation } from "./calculatedChannels";
import type { ChannelMetadata } from "./channelMetadata";
import type { SampleRangeItem } from "./sampleTypes";

interface ChannelListProps {
  sample?: CurrentSample | null;
  previousSample?: CurrentSample | SampleRangeItem | null;
  channels: ChannelMetadata[];
  selectedChannelIds?: string[];
  seriesColors?: Record<string, string>;
  navigationBusy?: boolean;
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

function numericChangeDirection(
  current: CurrentSample | null | undefined,
  previous: CurrentSample | SampleRangeItem | null | undefined,
  channelId: string,
): "+" | "−" | undefined {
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
  if (currentValue.value > previousValue.value) return "+";
  if (currentValue.value < previousValue.value) return "−";
  return undefined;
}

export function ChannelList({
  sample,
  previousSample,
  channels,
  selectedChannelIds,
  seriesColors,
  navigationBusy = false,
  onNextChange,
  onPreviousChange,
}: ChannelListProps) {
  const [showAll, setShowAll] = useState(false);

  const selectedIds = new Set(selectedChannelIds ?? []);

  const visibleChannels =
    showAll || selectedChannelIds === undefined
      ? channels
      : channels.filter((channel) =>
          selectedIds.has(channel.channelId)
        );
  const showUnits = visibleChannels.some((channel) => !!channel.unit?.trim());

  return (
    <Paper
      variant="outlined"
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

      {/* One grid for every row, so values share a right edge and units share a left edge. */}
      <Box
        sx={{
          width: "100%",
          overflowX: "hidden",
          overflowY: "auto",
          flex: 1,
          minHeight: 0,
          display: "grid",
          gridTemplateColumns: showUnits
            ? "minmax(0, 1fr) max-content max-content max-content"
            : "minmax(0, 1fr) max-content max-content",
          alignItems: "start",
          alignContent: "start",
        }}
      >
        {visibleChannels.map((channel) => {
          const displayValue = formatChannelValue(sample, channel.channelId);
          const changed = hasChannelChanged(sample, previousSample, channel.channelId);
          const changeDirection = numericChangeDirection(sample, previousSample, channel.channelId);
          const previousValue = changed
            ? formatChannelValue(previousSample, channel.channelId)
            : null;
          const comparison = previousValue != null
            ? `${previousValue} → ${displayValue}`
            : displayValue;
          const unit = channel.unit?.trim();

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
                  <Tooltip title={channel.calculation ? `Calculated: ${describeCalculation(channel.calculation)}` : channel.name} arrow placement="left">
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
                  whiteSpace: "nowrap",
                  textAlign: "right",
                  py: 0.5,
                  pl: 1,
                }}
              >
                <Tooltip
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
                        color: changed ? "warning.main" : "text.primary",
                      }}
                    >
                      {displayValue}
                      {changeDirection && (
                        <Box
                          component="span"
                          sx={{
                            ml: 0.35,
                            color: changeDirection === "+" ? "success.main" : "error.main",
                            fontWeight: 700,
                          }}
                        >
                          {changeDirection}
                        </Box>
                      )}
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

              {showUnits && (
                <Box
                  sx={{
                    whiteSpace: "nowrap",
                    py: 0.5,
                    pl: 0.75,
                    pr: 0.5,
                  }}
                >
                  {unit && (
                    <Tooltip title={unit} arrow>
                      <Typography
                        component="span"
                        variant="caption"
                        color="text.secondary"
                        noWrap
                      >
                        {unit}
                      </Typography>
                    </Tooltip>
                  )}
                </Box>
              )}

              <Box
                sx={{
                  whiteSpace: "nowrap",
                  py: 0.25,
                  pr: 0.5,
                  pl: 0.5,
                }}
              >
                <Box sx={{ display: "flex" }}>
                  <Tooltip title={`Previous change: ${channel.name}`}>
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
                  <Tooltip title={`Next change: ${channel.name}`}>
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
              </Box>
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
