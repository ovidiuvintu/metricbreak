import { useMemo } from "react";
import { Box, Tooltip, Typography } from "@mui/material";
import type { ChannelMetadata } from "./channelMetadata";
import type { SampleRangeItem } from "./sampleTypes";
import type { ChartSamplingGap } from "./chartSamplingGaps";
import { buildStateTransitionRuns, type StateTransitionRun } from "./stateTransitionRuns";

const STATE_COLORS = ["#4EA8FF", "#49D6C5", "#C792EA", "#E5C95C", "#F97316", "#78D47C", "#FF6B8A"];
const ROW_HEIGHT = 24;

function colorFor(value: string): string {
  if (value === "True") return "#49B875";
  if (value === "False") return "#64748B";
  let hash = 0;
  for (let index = 0; index < value.length; index++) hash = (hash * 31 + value.charCodeAt(index)) | 0;
  return STATE_COLORS[((hash % STATE_COLORS.length) + STATE_COLORS.length) % STATE_COLORS.length];
}

function visibleRuns(
  runs: StateTransitionRun[],
  min: number,
  max: number,
  maxRuns: number,
): StateTransitionRun[] {
  const visible = runs.filter((run) => run.end > min && run.start <= max);
  if (visible.length <= maxRuns) return visible;
  const stride = Math.ceil(visible.length / maxRuns);
  return visible.filter((_, index) => index % stride === 0 || index === visible.length - 1);
}

interface StateTransitionTimelineProps {
  channels: ChannelMetadata[];
  selectedChannelIds: string[];
  samples: SampleRangeItem[];
  samplingGaps?: ChartSamplingGap[];
  pageStart: number;
  pageEnd: number;
  currentSequence: number | null;
  plotFrame: { left: number; width: number; min: number; max: number } | null;
  tooltipsEnabled?: boolean;
  onSeek: (sequence: number) => void;
}

export function StateTransitionTimeline({
  channels,
  selectedChannelIds,
  samples,
  samplingGaps = [],
  pageStart,
  pageEnd,
  currentSequence,
  plotFrame,
  tooltipsEnabled = true,
  onSeek,
}: StateTransitionTimelineProps) {
  const stateChannels = useMemo(
    () => channels.filter((channel) =>
      selectedChannelIds.includes(channel.channelId) &&
      (channel.valueType === "Boolean" || channel.valueType === "Categorical"),
    ),
    [channels, selectedChannelIds],
  );
  const tracks = useMemo(
    () => stateChannels.map((channel) => ({
      channel,
      runs: buildStateTransitionRuns(samples, channel.channelId),
    })),
    [stateChannels, samples],
  );

  if (tracks.length === 0 || samples.length === 0) return null;

  const min = plotFrame?.min ?? pageStart;
  const max = Math.max(min + 0.001, plotFrame?.max ?? Math.max(pageStart + 1, pageEnd - 1));
  const span = max - min;
  const plotLeft = plotFrame?.left ?? 150;
  const plotWidth = plotFrame?.width ?? 0;

  return (
    <Box
      role="list"
      aria-label="Boolean and categorical state timeline"
      sx={{
        flex: "0 0 auto",
        maxHeight: 144,
        minHeight: 0,
        overflowY: "auto",
        borderTop: 1,
        borderColor: "divider",
        py: 0.5,
      }}
    >
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", px: 1, pb: 0.25 }}>
        State changes · select a segment to move the replay cursor
      </Typography>
      {tracks.map(({ channel, runs }) => {
        const shownRuns = visibleRuns(runs, min, max, 600);
        const changes = runs.filter((run) => run.transitionFrom !== null).length;
        return (
          <Box
            key={channel.channelId}
            role="listitem"
            aria-label={`${channel.name}, ${changes} state changes`}
            sx={{ height: ROW_HEIGHT, position: "relative", display: "flex", alignItems: "center" }}
          >
            <Typography
              variant="caption"
              noWrap
              title={tooltipsEnabled ? channel.name : undefined}
              sx={{ position: "absolute", left: 8, width: Math.max(48, plotLeft - 16), pr: 1, zIndex: 1 }}
            >
              {channel.name}
            </Typography>
            <Box
              sx={{
                position: "absolute",
                left: `${plotLeft}px`,
                width: plotFrame ? `${plotWidth}px` : `calc(100% - ${plotLeft + 8}px)`,
                top: 3,
                bottom: 3,
                bgcolor: "action.hover",
                borderRadius: 0.5,
                overflow: "hidden",
              }}
            >
              {shownRuns.map((run, index) => {
                const left = Math.max(0, ((Math.max(run.start, min) - min) / span) * 100);
                const right = Math.min(100, ((Math.min(run.end, max + 1) - min) / span) * 100);
                const width = Math.max(0.15, right - left);
                const title = run.transitionFrom === null
                  ? `${run.value} · sample ${run.start.toLocaleString()}`
                  : `${run.transitionFrom} → ${run.value} · sample ${run.start.toLocaleString()}`;
                return (
                  <Tooltip key={`${run.start}-${index}`} title={tooltipsEnabled ? `${channel.name}: ${title} (click to seek)` : ""}>
                    <Box
                      component="button"
                      type="button"
                      aria-label={`${channel.name}: ${title}`}
                      onClick={() => onSeek(run.start)}
                      sx={{
                        position: "absolute",
                        left: `${left}%`,
                        width: `${width}%`,
                        top: 0,
                        bottom: 0,
                        minWidth: 2,
                        p: 0,
                        border: 0,
                        borderRight: "1px solid rgba(255,255,255,0.65)",
                        bgcolor: colorFor(run.value),
                        color: "common.white",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        textAlign: "left",
                        font: "inherit",
                        fontSize: "0.65rem",
                        cursor: "pointer",
                        "&:hover": { filter: "brightness(1.15)", zIndex: 1 },
                        "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", zIndex: 2 },
                      }}
                    >
                      {width > 5 ? run.value : ""}
                    </Box>
                  </Tooltip>
                );
              })}
              {samplingGaps.filter(gap => gap.afterSequence >= min && gap.beforeSequence <= max).map(gap => {
                const left = Math.max(0, Math.min(100, ((gap.beforeSequence + 0.5 - min) / span) * 100));
                return (
                  <Box key={`${gap.beforeSequence}-${gap.afterSequence}`} title={tooltipsEnabled ? "Timestamp gap between samples" : undefined} aria-label="Timestamp gap between samples"
                    sx={{ position: "absolute", left: `${left}%`, top: 0, bottom: 0,
                      width: 3, transform: "translateX(-50%)", bgcolor: "background.paper", borderInline: "1px dashed",
                      borderColor: "text.secondary", pointerEvents: "none", zIndex: 2 }} />
                );
              })}
              {currentSequence != null && currentSequence >= min && currentSequence <= max && (
                <Box
                  aria-hidden
                  sx={{
                    position: "absolute",
                    left: `${((currentSequence - min) / span) * 100}%`,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    bgcolor: "warning.main",
                    pointerEvents: "none",
                    zIndex: 2,
                  }}
                />
              )}
            </Box>
            {runs.length > shownRuns.length && (
              <Typography variant="caption" color="text.secondary" sx={{ position: "absolute", right: 4, top: 0, fontSize: "0.6rem" }}>
                {shownRuns.length}/{runs.length}
              </Typography>
            )}
          </Box>
        );
      })}
    </Box>
  );
}
