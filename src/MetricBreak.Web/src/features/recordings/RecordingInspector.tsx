import { Box, Tab, Tabs } from "@mui/material";
import type { ReactNode } from "react";

export type InspectorTab = 0 | 1 | 2 | 3 | 4;

interface RecordingInspectorProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  channels: ReactNode;
  breakpoints: ReactNode;
  values: ReactNode;
  timeline: ReactNode;
  anomalies: ReactNode;
}

const tabLabels = ["Channels", "Breakpoints", "Values", "Timeline", "Anomalies"];

export function RecordingInspector({
  activeTab, onTabChange, channels, breakpoints, values, timeline, anomalies,
}: RecordingInspectorProps) {
  const panels = [channels, breakpoints, values, timeline, anomalies];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <Tabs
        value={activeTab}
        onChange={(_, value: InspectorTab) => onTabChange(value)}
        variant="fullWidth"
        sx={{
          flexShrink: 0,
          minHeight: 34,
          "& .MuiTab-root": {
            minHeight: 34,
            minWidth: 0,
            px: 0.5,
            fontSize: "0.7rem",
            textTransform: "none",
          },
        }}
      >
        {tabLabels.map((label) => <Tab key={label} label={label} />)}
      </Tabs>
      {panels.map((panel, index) => (
        <Box
          key={tabLabels[index]}
          role="tabpanel"
          hidden={activeTab !== index}
          sx={{
            flex: "1 1 0%",
            minHeight: 0,
            ...(index === 3 || index === 4 ? {
              overflowY: "auto",
              overflowX: "hidden",
              scrollbarGutter: "stable",
              overscrollBehavior: "contain",
              display: activeTab === index ? "flex" : "none",
              flexDirection: "column",
            } : {
              overflowY: "auto",
              overflowX: "hidden",
              scrollbarGutter: "stable",
              overscrollBehavior: "contain",
              display: activeTab === index ? "block" : "none",
            }),
          }}
        >
          {panel}
        </Box>
      ))}
    </Box>
  );
}
