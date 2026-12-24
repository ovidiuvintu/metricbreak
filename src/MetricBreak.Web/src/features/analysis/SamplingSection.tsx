import { useDomainText } from "../../presentation/DomainPresentationProvider";
import { Box, Button, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from "@mui/material";
import type { SessionState } from "../recordings/sessionTypes";
import type { SamplingGap, SamplingHealth } from "./analysisTypes";
import { durationBetween, formatDuration, formatTimestamp, type CadenceUnit } from "./analysisFormatting";

export function SamplingSection({
  sampling, origin, cadenceInput, cadenceUnit, loading,
  onCadenceInput, onCadenceUnit, onApplyCadence, onClearCadence, onInspectSample,
}: {
  sampling: SamplingHealth;
  origin: SessionState["timestampOrigin"];
  cadenceInput: string;
  cadenceUnit: CadenceUnit;
  loading: boolean;
  onCadenceInput: (value: string) => void;
  onCadenceUnit: (unit: CadenceUnit) => void;
  onApplyCadence: () => void;
  onClearCadence: () => void;
  onInspectSample: (sequence: number) => void;
}) {
  const domainText = useDomainText();
  const completeChannels = sampling.channelCount - sampling.missingChannels.length;
  return (
    <Stack spacing={1.5}>
      <Box>
        <Typography variant="h6">Data health</Typography>
        <Typography variant="body2" color="text.secondary">{domainText("Recording span, observed spacing, duplicate timestamps, missing values, and gaps. Duplicate samples stay in the recording.")}</Typography>
      </Box>
      <Typography variant="body2">
        {formatTimestamp(sampling.startTimestampNanoseconds, origin)}
        {" – "}{formatTimestamp(sampling.endTimestampNanoseconds, origin)}
        {" · "}{formatDuration(durationBetween(sampling.startTimestampNanoseconds, sampling.endTimestampNanoseconds))}
        {" · "}{sampling.sampleCount.toLocaleString()} samples
      </Typography>
      <Typography variant="body2">
        {sampling.positiveIntervalCount === 0 ? "No positive interval between samples." : (
          <>
            Observed intervals: min {formatDuration(sampling.intervalMinimumNanoseconds)}
            {" · "}median {formatDuration(sampling.intervalMedianNanoseconds)}
            {" · "}most common {formatDuration(sampling.intervalModeNanoseconds)}
            {" ("}{sampling.intervalModeCount.toLocaleString()}{" of "}{sampling.positiveIntervalCount.toLocaleString()}
            {") · "}max {formatDuration(sampling.intervalMaximumNanoseconds)}
          </>
        )}
      </Typography>
      <Typography variant="body2">{cadenceSentence(sampling)}</Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
        <TextField size="small" label="Expected interval" value={cadenceInput}
          onChange={(event) => onCadenceInput(event.target.value)} sx={{ width: 160 }} />
        <TextField select size="small" label="Unit" value={cadenceUnit}
          onChange={(event) => onCadenceUnit(event.target.value as CadenceUnit)} sx={{ width: 130 }}>
          <MenuItem value="ms">milliseconds</MenuItem>
          <MenuItem value="s">seconds</MenuItem>
          <MenuItem value="min">minutes</MenuItem>
        </TextField>
        <Button size="small" variant="outlined" onClick={onApplyCadence} disabled={loading}>Declare</Button>
        {sampling.cadenceSource === "declared" && (
          <Button size="small" onClick={onClearCadence} disabled={loading}>Clear declared interval</Button>
        )}
      </Stack>
      <Box>
        <Typography variant="subtitle2">Duplicate timestamps</Typography>
        {sampling.duplicateGroupCount === 0 ? (
          <Typography variant="body2" color="text.secondary">No duplicate timestamps.</Typography>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
              {sampling.duplicateGroupCount.toLocaleString()} timestamps are shared by{" "}
              {sampling.duplicateSampleCount.toLocaleString()} samples. Each sample is kept.
            </Typography>
            <TableContainer sx={{ maxHeight: 240 }}>
              <Table size="small" stickyHeader>
                <TableHead><TableRow><TableCell>Timestamp</TableCell><TableCell>Samples</TableCell></TableRow></TableHead>
                <TableBody>
                  {sampling.duplicates.map((group) => (
                    <TableRow key={group.timestampNanoseconds} hover>
                      <TableCell>{formatTimestamp(group.timestampNanoseconds, origin)}</TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                          {group.sequences.map((sequence) => (
                            <SequenceLink key={sequence} sequence={sequence} onInspectSample={onInspectSample} />
                          ))}
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </Box>
      <Box>
        <Typography variant="subtitle2">Missing channel values</Typography>
        {sampling.missingChannels.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Every channel has a value on every sample.</Typography>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
              {completeChannels.toLocaleString()} of {sampling.channelCount.toLocaleString()}{domainText(" channels are complete. The first missing sample opens on the recording.")}</Typography>
            <TableContainer sx={{ maxHeight: 240 }}>
              <Table size="small" stickyHeader>
                <TableHead><TableRow><TableCell>Channel</TableCell><TableCell align="right">Missing</TableCell><TableCell>First missing</TableCell></TableRow></TableHead>
                <TableBody>
                  {sampling.missingChannels.map((channel) => (
                    <TableRow key={channel.channelId} hover>
                      <TableCell>{channel.unit ? `${channel.name} (${channel.unit})` : channel.name}</TableCell>
                      <TableCell align="right">{channel.missingCount.toLocaleString()}</TableCell>
                      <TableCell><SequenceLink sequence={channel.firstSequence} onInspectSample={onInspectSample} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </Box>
      <Box>
        <Typography variant="subtitle2">Gaps</Typography>
        <Typography variant="caption" color="text.secondary">
          Each gap opens the sample before it and the sample after it.
          {sampling.missingTimestampCount == null
            ? " Missing timestamps are not counted until a cadence is confirmed or declared."
            : ` ${sampling.missingTimestampCount.toLocaleString()} timestamps are missing at the current cadence.`}
        </Typography>
        {sampling.gapCount === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>No gaps in the sample spacing.</Typography>
        ) : (
          <TableContainer sx={{ maxHeight: 280, mt: 0.5 }}>
            <Table size="small" stickyHeader>
              <TableHead><TableRow><TableCell>Before</TableCell><TableCell>After</TableCell><TableCell>Interval</TableCell><TableCell align="right">Missing timestamps</TableCell></TableRow></TableHead>
              <TableBody>
                {sampling.gaps.map((gap) => (
                  <TableRow key={`${gap.beforeSequence}:${gap.afterSequence}`} hover>
                    <TableCell><SequenceLink sequence={gap.beforeSequence} onInspectSample={onInspectSample} /></TableCell>
                    <TableCell><SequenceLink sequence={gap.afterSequence} onInspectSample={onInspectSample} /></TableCell>
                    <TableCell>{gapIntervalLabel(gap)}</TableCell>
                    <TableCell align="right">{gap.missingTimestamps == null ? "—" : gap.missingTimestamps.toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Box>
    </Stack>
  );
}

function cadenceSentence(sampling: SamplingHealth): string {
  if (sampling.cadenceSource === "declared" && sampling.cadenceNanoseconds) {
    return `Declared cadence: ${formatDuration(sampling.cadenceNanoseconds)}. Missing timestamps use this interval.`;
  }
  if (sampling.cadenceSource === "confirmed" && sampling.cadenceNanoseconds) {
    return `Confirmed cadence: ${formatDuration(sampling.cadenceNanoseconds)}, from the most common interval. Missing timestamps use this interval.`;
  }
  return "Intervals do not share one cadence, so missing timestamps are not counted. Declare an expected interval to count them.";
}

function gapIntervalLabel(gap: SamplingGap): string {
  if (gap.intervalNanoseconds.startsWith("-")) {
    return `Clock moved backward ${formatDuration(gap.intervalNanoseconds.slice(1))}`;
  }
  return formatDuration(gap.intervalNanoseconds);
}

export function SequenceLink({ sequence, onInspectSample }: {
  sequence: number | null;
  onInspectSample: (sequence: number) => void;
}) {
  if (sequence == null) return <span>—</span>;
  return (
    <Button size="small" sx={{ minWidth: 0, p: 0, verticalAlign: "baseline" }} onClick={() => onInspectSample(sequence)}>
      #{sequence.toLocaleString()}
    </Button>
  );
}
