import {
  Alert,
  Button,
  Box,
  Chip,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";

import type { TriageFile, TriageRuleResult } from "./triageApi";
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
  const canOpen = file.status === "Scanned" && hasFirstMatch && !isStale;
  const canOpenAnyway = file.status === "Scanned" && isStale && fileChanged;
  const openHint = isStale
    ? fileChanged
      ? "This file changed after the scan. Open anyway starts at the beginning of the current file."
      : "Rescan before opening this file."
    : hasFirstMatch
      ? `Will open at sample ${firstMatchSample.toLocaleString()}${file.firstRuleTimestamp ? ` (${file.firstRuleTimestamp})` : ""}`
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
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", wordBreak: "break-all" }}>
        {file.filePath}
      </Typography>
      <Typography variant="body2" sx={{ mt: 1 }}>
        {[
          formatBytes(file.sizeInBytes),
          file.sampleCount !== null ? `${file.sampleCount.toLocaleString()} samples` : null,
          file.lastWriteTimeUtc ? `modified ${new Date(file.lastWriteTimeUtc).toLocaleString()}` : null,
        ].filter((part) => part !== null).join(" · ")}
      </Typography>
      {file.matchedRuleCount !== null && (
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {`${file.matchedRuleCount.toLocaleString()} of ${(file.ruleResults ?? []).length.toLocaleString()} ${(file.ruleResults ?? []).length === 1 ? "rule" : "rules"} matched${file.firstRuleTimestamp ? ` · first at ${file.firstRuleTimestamp}` : ""}`}
        </Typography>
      )}
      {(file.ruleResults ?? []).map((result) => (
        <Typography
          key={`${file.filePath}:${result.ruleIndex}`}
          variant="body2"
          color={result.status === "Matched" ? "text.primary" : "text.secondary"}
        >
          {`${result.summary} · ${ruleStatusText(result)}`}
        </Typography>
      ))}
      {file.status === "Failed" ? (
        <Typography variant="body2" color="error" sx={{ mt: 0.5 }}>
          {file.error}
        </Typography>
      ) : (
        <Stack spacing={0.5} sx={{ mt: 0.5 }}>
          <Typography variant="body2">{rangeText(file)}</Typography>
          <Typography variant="body2">{channelText(file)}</Typography>
          <Typography variant="body2" color="text.secondary">{qualityText(file)}</Typography>
          {file.isStale === true && (
            <Typography variant="body2" color="warning.main">
              {`Stale since scan${file.staleReason ? ` (${staleReasonLabel(file.staleReason)})` : ""}. Rescan recommended.`}
            </Typography>
          )}
          {file.missingData && file.missingData.missingValueCount > 0 && (
            <Typography variant="body2" color="text.secondary">
              {`${file.missingData.missingValueCount.toLocaleString()} missing ${file.missingData.missingValueCount === 1 ? "value" : "values"} across ${file.missingData.channelsWithMissingValues.toLocaleString()} ${file.missingData.channelsWithMissingValues === 1 ? "channel" : "channels"}`}
            </Typography>
          )}
          {file.importIssues.length > 0 && (
            <Typography variant="body2" color="text.secondary">
              {file.importIssues[0]}
              {file.importIssues.length > 1 ? ` (+${file.importIssues.length - 1} more)` : ""}
            </Typography>
          )}
        </Stack>
      )}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1.5 }}>
        {onOpen && (
          <Stack spacing={0.25}>
            <Button
              variant="contained"
              size="small"
              onClick={onOpen}
              disabled={!canOpen || openBusy}
              sx={{ alignSelf: { sm: "center" } }}
            >
              Open at first match
            </Button>
            <Typography variant="caption" color="text.secondary">
              {openHint}
            </Typography>
          </Stack>
        )}
        {canOpenAnyway && onOpenAnyway && (
          <Stack spacing={0.5}>
            <Button
              variant="outlined"
              color="warning"
              size="small"
              onClick={() => setConfirmOpenAnyway(true)}
              disabled={openBusy}
            >
              Open anyway
            </Button>
            {confirmOpenAnyway && (
              <Stack spacing={0.5}>
                <Alert severity="warning" sx={{ py: 0 }}>
                  This file changed after the scan. The previous match belongs to that scan and will not be used. Open the current file from the start?
                </Alert>
                <Stack direction="row" spacing={1}>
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
          </Stack>
        )}
        <TextField
          select
          size="small"
          label="Status"
          value={review.status}
          onChange={(event) => onReview({ ...review, status: event.target.value as TriageReview["status"] })}
          sx={{ minWidth: 180 }}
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
          sx={{ minWidth: 120 }}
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
          fullWidth
        />
      </Stack>
      <TextField
        size="small"
        label="Note"
        value={review.note}
        onChange={(event) => onReview({ ...review, note: event.target.value })}
        fullWidth
        multiline
        minRows={2}
        sx={{ mt: 1 }}
      />
    </Box>
  );
}

function staleReasonLabel(reason: string): string {
  if (reason === "Missing") return "file missing";
  if (reason === "SizeChanged") return "file size changed";
  if (reason === "LastWriteChanged") return "timestamp changed";
  if (reason === "NotAccessible") return "not accessible";
  if (reason === "InvalidPath") return "invalid path";
  return reason;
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

function channelText(file: TriageFile): string {
  if (file.channels.length === 0) return "No channels";
  return file.channels
    .map((channel) => {
      const missing = channel.missingCount > 0 ? `, ${channel.missingCount} missing` : "";
      const unit = channel.unit ? `, ${channel.unit}` : "";
      return `${channel.name} (${channel.valueType}${unit}${missing})`;
    })
    .join(" · ");
}

function qualityText(file: TriageFile): string {
  const quality = file.timestampQuality;
  if (!quality) return "Timestamp quality unavailable";
  const cadence = quality.cadenceSource
    ? `${quality.cadenceSource} cadence ${formatNanoseconds(quality.cadenceNanoseconds)}`
    : "No confirmed cadence";
  const gaps = `${quality.gapCount} gap${quality.gapCount === 1 ? "" : "s"}`;
  const duplicates = `${quality.duplicateGroupCount} duplicate timestamp group${quality.duplicateGroupCount === 1 ? "" : "s"}`;
  const missingTimes = quality.missingTimestampCount === null
    ? ""
    : ` · ${quality.missingTimestampCount} missing timestamps`;
  return `${cadence} · ${gaps} · ${duplicates}${missingTimes}`;
}

function ruleStatusText(result: TriageRuleResult): string {
  if (result.status === "Matched") {
    if (result.firstTimestamp) {
      const matches = `${result.matchCount.toLocaleString()} match${result.matchCount === 1 ? "" : "es"}`;
      return `${matches}, first at ${result.firstTimestamp}`;
    }
    return "matched";
  }
  if (result.status === "NotApplicable") return result.detail ?? "does not apply";
  return result.detail ? `no match · ${result.detail}` : "no match";
}

function rangeText(file: TriageFile): string {
  if (!file.timestampStart || !file.timestampEnd) return "No timestamp range";
  if (file.timestampStart === file.timestampEnd) return file.timestampStart;
  return `${file.timestampStart} – ${file.timestampEnd}`;
}
