import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { Box, Tab, Tabs } from "@mui/material";
import { useId, type ReactNode } from "react";

export type InspectorTab = 0 | 1 | 2 | 3 | 4;

interface RecordingInspectorProps {
  showBreakpoints?: boolean;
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
  showBreakpoints = true, activeTab, onTabChange, channels, breakpoints, values, timeline, anomalies,
}: RecordingInspectorProps) {
  const domainText = useDomainText();
  const panels = [channels, breakpoints, values, timeline, anomalies];
  const id = useId();
  const selectedTab = !showBreakpoints && activeTab === 1 ? 0 : activeTab;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <Tabs
        aria-label={domainText("Recording inspector")}
        value={selectedTab}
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
        {tabLabels.map((label, index) => (
          (!showBreakpoints && index === 1) ? null : <Tab key={label} value={index} label={label} id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} />
        ))}
      </Tabs>
      {panels.map((panel, index) => (
        <Box
          key={tabLabels[index]}
          role="tabpanel"
          id={`${id}-panel-${index}`}
          aria-labelledby={`${id}-tab-${index}`}
          hidden={selectedTab !== index}
          sx={{
            flex: "1 1 0%",
            minHeight: 0,
            minWidth: 0,
            ...(index === 2 ? {
              // ChannelList owns the Values scrollbar and its stable gutter.
              overflow: "hidden",
              display: selectedTab === index ? "block" : "none",
            } : index === 3 || index === 4 ? {
              overflowY: "auto",
              overflowX: "hidden",
              scrollbarGutter: "stable",
              overscrollBehavior: "contain",
              display: selectedTab === index ? "flex" : "none",
              flexDirection: "column",
            } : {
              overflowY: "auto",
              overflowX: "hidden",
              scrollbarGutter: "stable",
              overscrollBehavior: "contain",
              display: selectedTab === index ? "block" : "none",
            }),
          }}
        >
          {panel}
        </Box>
      ))}
    </Box>
  );
}
