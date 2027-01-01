import { Box, Tab, Tabs } from "@mui/material";
import { TriageCatalogPanel } from "./TriageCatalogPanel";
import { WellTriagePanel, type WellTriageCache } from "./WellTriagePanel";
import type { CreateSessionResponse } from "../recordings/recordingTypes";

interface Props {
  projectId: string;
  tab: number;
  onTabChange: (tab: number) => void;
  cache: WellTriageCache | null;
  onCache: (value: WellTriageCache | null) => void;
  showStageForensics?: boolean;
  onOpened: (response: CreateSessionResponse, initialSequence: number | null, initialChannelName?: string) => void;
  onBulkImport?: () => void;
}

export function WellTriageWorkspace(props: Props) {
  const { tab, onTabChange } = props;
  return <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
    <Tabs value={tab} onChange={(_, value: number) => onTabChange(value)} aria-label="Well triage workflow">
      <Tab label="Well QA/QC" />
      <Tab label="Manual file triage" />
    </Tabs>
    {tab === 0 ? <WellTriagePanel projectId={props.projectId} cache={props.cache} onCache={props.onCache} onOpened={props.onOpened} onBulkImport={props.onBulkImport} />
      : <TriageCatalogPanel projectId={props.projectId} onOpened={props.onOpened} showStageForensics={props.showStageForensics} />}
  </Box>;
}
