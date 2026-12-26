import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { useEffect, useState } from "react";
import {
  Alert, Box, Button, CircularProgress, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TablePagination, TableRow, Typography,
} from "@mui/material";
import { apiRequest } from "../../shared/api/httpClient";
import type { RecordingSampleWindow } from "../recordings/recordingCatalogApi";
import { describeCalculation } from "../recordings/calculatedChannels";
import { formatTimestamp } from "../recordings/recordingChartFormatting";

interface Props {
  investigationId: string;
  projectId: string;
  recordingName: string;
}

export function InvestigationSourceView({ investigationId, projectId, recordingName }: Props) {
  const domainText = useDomainText();
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(100);
  const [data, setData] = useState<RecordingSampleWindow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setData(null);
    setError(null);
    const query = new URLSearchParams({ start: String(page * rowsPerPage), count: String(rowsPerPage) });
    if (projectId) query.set("projectId", projectId);
    void apiRequest<RecordingSampleWindow>(`/api/investigations/${encodeURIComponent(investigationId)}/samples?${query}`, { signal: controller.signal })
      .then(result => { if (current) setData(result); })
      .catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : domainText("Unable to load source recording.")); });
    return () => { current = false; controller.abort(); };
  }, [investigationId, projectId, page, rowsPerPage, retry, domainText]);

  return <Stack spacing={1} sx={{ height: "100%", minHeight: 0, p: 1, boxSizing: "border-box" }}>
    <Box sx={{ flexShrink: 0 }}>
      <Typography variant="h6">{domainText("Source recording")}</Typography>
      <Typography variant="body2">{recordingName} · Read only</Typography>
    </Box>
    {error ? <Alert severity="error" action={<Button color="inherit" onClick={() => setRetry(value => value + 1)}>Retry</Button>}>{error}</Alert>
      : !data ? <CircularProgress aria-label={domainText("Loading source recording")} /> : <>
        <TableContainer tabIndex={0} aria-label={domainText("Source recording spreadsheet")} sx={{ flex: 1, minHeight: 0, border: 1, borderColor: "divider" }}>
          <Table stickyHeader size="small" aria-label={domainText("Source recording data")} sx={{ "& th, & td": { borderRight: 1, borderColor: "divider", whiteSpace: "nowrap", userSelect: "text" } }}>
            <TableHead><TableRow>
              <TableCell>Sample</TableCell><TableCell>Timestamp</TableCell>
              {data.channels.map(channel => <TableCell key={channel.channelId} title={channel.calculation ? describeCalculation(channel.calculation) : undefined}>{channel.name}{channel.calculation ? " [Calculated]" : ""}{channel.unit ? ` (${channel.unit})` : ""}</TableCell>)}
            </TableRow></TableHead>
            <TableBody>{data.samples.map(sample => <TableRow key={sample.sequence} hover>
              <TableCell component="th" scope="row">{sample.sequence}</TableCell>
              <TableCell>{formatTimestamp(sample.timestampNanoseconds)}</TableCell>
              {data.channels.map(channel => {
                const typed = sample.typedChannels?.[channel.channelId];
                const value = typed ? typed.value : sample.channels[channel.channelId];
                return <TableCell key={channel.channelId}>{value == null ? "" : String(value)}</TableCell>;
              })}
            </TableRow>)}</TableBody>
          </Table>
          {data.totalSamples === 0 && <Typography sx={{ p: 2 }}>{domainText("No samples in this recording.")}</Typography>}
        </TableContainer>
        <TablePagination component="div" count={data.totalSamples} page={page} rowsPerPage={rowsPerPage}
          rowsPerPageOptions={[50, 100, 250]} sx={{ flexShrink: 0 }}
          onPageChange={(_, value) => setPage(value)}
          onRowsPerPageChange={event => { setRowsPerPage(Number(event.target.value)); setPage(0); }} />
      </>}
  </Stack>;
}
