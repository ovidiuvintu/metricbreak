import {
  Alert,
  Button,
  Box,
  Chip,
  Collapse,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useState, type ReactNode } from "react";

import type { TriageChannel, TriageFile, TriageRuleResult } from "./triageApi";
import {
  triagePriorities,
  triageStatuses,
  type TriageReview,
} from "./triageReview";

interface TriageFileCardProps {
  file: TriageFile;
  review: TriageReview;
  onReview: (review: TriageReview) => void;
  onOpen?: () => void;
  onOpenAnyway?: () => void;
  openBusy?: boolean;
}

export function TriageFileCard({ file, review, onReview, onOpen, onOpenAnyway, openBusy = false }: TriageFileCardProps) {
  const [confirmOpenAnyway, setConfirmOpenAnyway] = useState(false);
  const firstMatchSample = file.firstRuleSampleSequence;
  const hasFirstMatch = firstMatchSample !== null;
  const isStale = file.isStale === true;
  const fileChanged = file.staleReason === "SizeChanged" || file.staleReason === "LastWriteChanged";
  const canOpen = file.status === "Scanned" && !isStale;
  const canOpenAnyway = file.status === "Scanned" && isStale && fileChanged;
  const openHint = isStale
    ? fileChanged
      ? "This file changed after the scan. Open anyway starts at the beginning of the current file."
      : "Rescan before opening this file."
      : hasFirstMatch
      ? `Will open at sample ${firstMatchSample.toLocaleString()}${file.firstRuleTimestamp ? ` (${formatClock(file.firstRuleTimestamp, file.timestampStart)})` : ""}`
      : "No rule match (opens at start).";

  return (
    <Box
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        p: 1.5,
        opacity: review.status === "Excluded" ? 0.72 : 1,
      }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
        <Typography variant="subtitle2" sx={{ flex: 1, minWidth: 0, wordBreak: "break-all" }}>
          {file.fileName}
        </Typography>
        {review.priority !== "None" && <Chip size="small" label={review.priority} />}
        <Chip size="small" label={review.status} color={statusColor(review.status)} />
        {file.isStale === true && <Chip size="small" label="Stale" color="warning" />}
        <Chip size="small" label={file.status} color={file.status === "Failed" ? "error" : "default"} />
      </Stack>
      {pathCaption(file) && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", wordBreak: "break-all" }}>
          {pathCaption(file)}
        </Typography>
      )}
      {file.isStale === true && (
        <Alert severity="warning" sx={{ mt: 1, py: 0 }}>
          {staleAlert(file.staleReason)}
        </Alert>
      )}
      <FactRow mt={1.25}>
        <Fact label="Size" value={formatBytes(file.sizeInBytes)} />
        {file.sampleCount !== null && <Fact label="Samples" value={file.sampleCount.toLocaleString()} />}
        {rangeText(file) && <Fact label="Time" value={rangeText(file) ?? ""} wide />}
      </FactRow>
      <RuleTable file={file} />
      {file.status === "Failed" ? (
        <Typography variant="body2" color="error" sx={{ mt: 1 }}>
          {file.error}
        </Typography>
      ) : (
        <Stack spacing={1.25} sx={{ mt: 1.25 }}>
          <FactRow>
            {qualityFacts(file).map((fact) => (
              <Fact key={fact.label} label={fact.label} value={fact.value} />
            ))}
          </FactRow>
          <ChannelList channels={file.channels} />
          <ImportIssues issues={file.importIssues} />
        </Stack>
      )}
      <Stack spacing={1} sx={{ mt: 1.5 }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1}
          useFlexGap
          sx={{ alignItems: { sm: "center" }, flexWrap: "wrap" }}
        >
        {onOpen && (
          <Button
            variant="contained"
            size="small"
            onClick={onOpen}
            disabled={!canOpen || openBusy}
            sx={{ flexShrink: 0, height: 40 }}
          >
            {hasFirstMatch ? "Open at first match" : "Open from start"}
          </Button>
        )}
        {canOpenAnyway && onOpenAnyway && (
          <Button
            variant="outlined"
            color="warning"
            size="small"
            onClick={() => setConfirmOpenAnyway(true)}
            disabled={openBusy}
            sx={{ flexShrink: 0, height: 40 }}
          >
            Open anyway
          </Button>
        )}
        <TextField
          select
          size="small"
          label="Status"
          value={review.status}
          onChange={(event) => onReview({ ...review, status: event.target.value as TriageReview["status"] })}
          sx={{ flex: "1 1 180px" }}
        >
          {triageStatuses.map((status) => (
            <MenuItem key={status} value={status}>{status}</MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Priority"
          value={review.priority}
          onChange={(event) => onReview({ ...review, priority: event.target.value as TriageReview["priority"] })}
          sx={{ flex: "1 1 140px" }}
        >
          {triagePriorities.map((priority) => (
            <MenuItem key={priority} value={priority}>{priority}</MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          label="Reason"
          value={review.reason}
          onChange={(event) => onReview({ ...review, reason: event.target.value })}
          sx={{ flex: "1 1 180px" }}
        />
        </Stack>
        {onOpen && (
          <Typography variant="caption" color="text.secondary">
            {openHint}
          </Typography>
        )}
        {confirmOpenAnyway && canOpenAnyway && onOpenAnyway && (
          <Stack spacing={0.5}>
            <Alert severity="warning" sx={{ py: 0 }}>
              This file changed after the scan. The previous match belongs to that scan and will not be used. Open the current file from the start?
            </Alert>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <Button
                variant="contained"
                color="warning"
                size="small"
                onClick={() => {
                  setConfirmOpenAnyway(false);
                  onOpenAnyway();
                }}
                disabled={openBusy}
              >
                Confirm open anyway
              </Button>
              <Button
                variant="text"
                size="small"
                onClick={() => setConfirmOpenAnyway(false)}
                disabled={openBusy}
              >
                Cancel
              </Button>
            </Stack>
          </Stack>
        )}
        <TextField
          size="small"
          label="Note"
          value={review.note}
          onChange={(event) => onReview({ ...review, note: event.target.value })}
          fullWidth
          multiline
          minRows={2}
        />
      </Stack>
    </Box>
  );
}

function Fact({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return (
    <Box sx={{ minWidth: 0, gridColumn: wide ? { sm: "span 2" } : undefined }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", lineHeight: 1.2 }}>
        {label}
      </Typography>
      <Typography variant="body2">{value}</Typography>
    </Box>
  );
}

function FactRow({ children, mt = 0 }: { children: ReactNode; mt?: number }) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
        columnGap: 2,
        rowGap: 1,
        mt,
      }}
    >
      {children}
    </Box>
  );
}

function RuleTable({ file }: { file: TriageFile }) {
  const results = file.ruleResults ?? [];
  if (results.length === 0 && file.matchedRuleCount === null) return null;
  const ruleCount = results.length;

  return (
    <Box sx={{ mt: 1.5 }}>
      <Typography variant="caption" color="text.secondary">
        {file.matchedRuleCount === null
          ? "Rules"
          : `${file.matchedRuleCount.toLocaleString()} of ${ruleCount.toLocaleString()} ${ruleCount === 1 ? "rule" : "rules"} matched`}
      </Typography>
      {results.length > 0 && (
        <Table size="small" sx={{ "& td, & th": { px: 1, borderColor: "divider" }, "& td:first-of-type, & th:first-of-type": { pl: 0 } }}>
          <TableHead>
            <TableRow>
              <TableCell>Rule</TableCell>
              <TableCell sx={{ width: "34%" }}>Result</TableCell>
              <TableCell sx={{ width: "7.5rem", whiteSpace: "nowrap" }}>First</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {results.map((result) => (
              <TableRow
                key={`${file.filePath}:${result.ruleIndex}`}
                sx={{ "& td": { color: result.status === "Matched" ? "text.primary" : "text.secondary" } }}
              >
                <TableCell>{result.name || result.summary}
                  {result.name && result.name !== result.summary && <Typography sx={{ display: "block" }} variant="caption" color="text.secondary">{result.summary}</Typography>}
                </TableCell>
                <TableCell>{ruleResultValue(result)}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{ruleFirst(result, file.timestampStart)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

function ImportIssues({ issues }: { issues: string[] }) {
  const [open, setOpen] = useState(false);
  if (issues.length === 0) return null;
  const hidden = issues.length > 2 && !open;
  const shown = hidden ? issues.slice(0, 2) : issues;

  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", lineHeight: 1.2 }}>
        Import
      </Typography>
      {shown.map((issue, index) => (
        <Typography key={`${index}:${issue}`} variant="body2">{issue}</Typography>
      ))}
      {issues.length > 2 && (
        <Button size="small" onClick={() => setOpen((current) => !current)} sx={{ px: 0 }}>
          {open ? "Hide import issues" : `${(issues.length - 2).toLocaleString()} more`}
        </Button>
      )}
    </Box>
  );
}

function ChannelList({ channels }: { channels: TriageChannel[] }) {
  const [open, setOpen] = useState(false);
  if (channels.length === 0) {
    return <Typography variant="body2">No channels</Typography>;
  }

  if (channels.length <= 4) {
    return <Typography variant="body2">{channels.map(channelLabel).join(" · ")}</Typography>;
  }

  const withMissing = channels.filter((channel) => channel.missingCount > 0).length;
  const summary = withMissing > 0
    ? `${channels.length.toLocaleString()} channels, ${withMissing.toLocaleString()} with missing values`
    : `${channels.length.toLocaleString()} channels`;

  return (
    <Box>
      <Button size="small" onClick={() => setOpen((current) => !current)} sx={{ px: 0 }}>
        {open ? "Hide channels" : summary}
      </Button>
      <Collapse in={open}>
        {open && (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, pt: 0.5 }}>
            {channels.map((channel) => (
              <Chip key={channel.name} size="small" variant="outlined" label={channelLabel(channel)} />
            ))}
          </Box>
        )}
      </Collapse>
    </Box>
  );
}

function pathCaption(file: TriageFile): string | null {
  const path = file.filePath.replaceAll("\\", "/");
  const name = file.fileName.replaceAll("\\", "/");
  if (path === name || !path.endsWith(`/${name}`)) return path === name ? null : file.filePath;
  const parent = path.slice(0, path.length - name.length - 1);
  return parent.length === 0 ? null : file.filePath;
}

function staleAlert(reason: string | null | undefined): string {
  if (reason === "Missing") return "This file is missing since the scan. Rescan before opening it.";
  if (reason === "SizeChanged") return "This file changed size since the scan. Rescan before opening it.";
  if (reason === "LastWriteChanged") return "This file's timestamp changed since the scan. Rescan before opening it.";
  if (reason === "NotAccessible") return "This file is not accessible. Rescan before opening it.";
  if (reason === "InvalidPath") return "This file path is invalid. Rescan before opening it.";
  return "This file is stale since the scan. Rescan before opening it.";
}

function statusColor(status: TriageReview["status"]): "default" | "primary" | "warning" | "success" {
  if (status === "Interesting") return "primary";
  if (status === "Needs investigation") return "warning";
  if (status === "Reviewed") return "success";
  return "default";
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatNanoseconds(nanoseconds: number | null): string {
  if (nanoseconds === null) return "unknown";
  const abs = Math.abs(nanoseconds);
  if (abs % 1_000_000_000 === 0) return `${nanoseconds / 1_000_000_000} s`;
  if (abs >= 1_000_000_000) return `${(nanoseconds / 1_000_000_000).toFixed(3)} s`;
  if (abs >= 1_000_000) return `${(nanoseconds / 1_000_000).toFixed(3)} ms`;
  return `${nanoseconds} ns`;
}

function channelLabel(channel: TriageChannel): string {
  const extras = [
    channel.valueType === "Numeric" ? null : channel.valueType,
    channel.unit,
    channel.missingCount > 0 ? `${channel.missingCount.toLocaleString()} missing` : null,
  ].filter((part) => part !== null);
  return extras.length === 0 ? channel.name : `${channel.name} (${extras.join(", ")})`;
}

function qualityFacts(file: TriageFile): { label: string; value: string }[] {
  const quality = file.timestampQuality;
  if (!quality) return [{ label: "Recording", value: "Timestamp quality unavailable" }];
  const facts = [
    {
      label: "Cadence",
      value: quality.cadenceSource ? formatNanoseconds(quality.cadenceNanoseconds) : "Not confirmed",
    },
    { label: "Gaps", value: quality.gapCount.toLocaleString() },
    { label: "Duplicate timestamps", value: quality.duplicateGroupCount.toLocaleString() },
  ];
  if (quality.missingTimestampCount !== null) {
    facts.push({ label: "Missing timestamps", value: quality.missingTimestampCount.toLocaleString() });
  }
  if (file.missingData && file.missingData.missingValueCount > 0) {
    const channels = file.missingData.channelsWithMissingValues;
    facts.push({
      label: "Missing values",
      value: `${file.missingData.missingValueCount.toLocaleString()} on ${channels.toLocaleString()} ${channels === 1 ? "channel" : "channels"}`,
    });
  }
  return facts;
}

function ruleResultValue(result: TriageRuleResult): string {
  if (result.status === "Matched") return result.matchCount.toLocaleString();
  if (result.status === "NotApplicable") return result.detail ?? "does not apply";
  return result.detail ?? "no match";
}

function ruleFirst(result: TriageRuleResult, fileStart: string | null): string {
  if (result.status !== "Matched" || !result.firstTimestamp) return "—";
  return formatClock(result.firstTimestamp, fileStart);
}

function rangeText(file: TriageFile): string | null {
  if (!file.timestampStart || !file.timestampEnd) return null;
  if (file.timestampStart === file.timestampEnd) return formatClock(file.timestampStart, null);
  const sameDay = file.timestampStart.slice(0, 10) === file.timestampEnd.slice(0, 10);
  const start = formatClock(file.timestampStart, null);
  const end = formatClock(file.timestampEnd, sameDay ? file.timestampStart : null);
  return `${start} – ${end}`;
}

function formatClock(iso: string, sameDayAs: string | null): string {
  const parts = clockParts(iso);
  if (!parts) return iso;
  const context = sameDayAs ? clockParts(sameDayAs) : null;
  if (context && context.day === parts.day) return parts.time;
  return `${parts.day} ${parts.time}`;
}

function clockParts(iso: string): { day: string; time: string } | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:Z|[+-]\d{2}:\d{2})?$/.exec(iso);
  if (!match) return null;
  return { day: match[1], time: match[2] };
}
