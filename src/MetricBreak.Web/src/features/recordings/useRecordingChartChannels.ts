import { useMemo, useState } from "react";
import { useTheme } from "@mui/material/styles";

import { assignChartSeriesColors } from "../../theme/chartTheme";
import type { AxisPin, AxisPins } from "./chartAxisAssignment";
import type { ChannelMetadata } from "./channelMetadata";

export function useRecordingChartChannels(channels: ChannelMetadata[]) {
  const [selectedChannelIds, setSelectedChannelIds] = useState<
    string[]
  >([]);

  const [axisPins, setAxisPins] = useState<AxisPins>({});
  const [effectiveRightAxisIds, setEffectiveRightAxisIds] = useState<string[]>([]);
  const [seriesColors, setSeriesColors] = useState<Record<string, string>>({});
  const theme = useTheme();
  const plottedSeriesColors = useMemo(() => {
    const right = new Set(effectiveRightAxisIds);
    const inputs = channels
      .map((channel, channelIndex) => ({ channel, channelIndex }))
      .filter(({ channel }) => selectedChannelIds.includes(channel.channelId))
      .map(({ channel, channelIndex }) => ({
        channelId: channel.channelId,
        channelName: channel.name,
        channelIndex,
        yAxisIndex: (right.has(channel.channelId) ? 1 : 0) as 0 | 1,
      }));
    return Object.fromEntries(
      assignChartSeriesColors(theme.palette.mode, inputs, right.size > 0),
    );
  }, [channels, selectedChannelIds, effectiveRightAxisIds, theme.palette.mode]);
  const valueSeriesColors = { ...plottedSeriesColors, ...seriesColors };

  const setAxisPin = (channelId: string, pin: AxisPin) => {
    setAxisPins((previous) => ({
      ...previous,
      [channelId]: pin,
    }));
  };

  const clearAxisPin = (channelId: string) => {
    setAxisPins((previous) => {
      const next = { ...previous };
      delete next[channelId];
      return next;
    });
  };

  const handleAxisPinChange = (
    channelId: string,
    pin: "left" | "right" | "auto",
  ) => {
    if (pin === "auto") {
      clearAxisPin(channelId);
      return;
    }
    setAxisPin(channelId, pin);
  };

  const clearAllAxisPins = () => setAxisPins({});

  const handleChannelSelectionChange = (ids: string[]) => {
    setSelectedChannelIds(ids);
    setAxisPins((previous) => {
      const next = { ...previous };
      for (const channelId of Object.keys(next)) {
        if (!ids.includes(channelId)) delete next[channelId];
      }
      return next;
    });
  };

  return {
    selectedChannelIds, setSelectedChannelIds, axisPins, setAxisPins,
    effectiveRightAxisIds, setEffectiveRightAxisIds, setSeriesColors, valueSeriesColors,
    handleAxisPinChange, clearAllAxisPins, handleChannelSelectionChange,
  };
}
