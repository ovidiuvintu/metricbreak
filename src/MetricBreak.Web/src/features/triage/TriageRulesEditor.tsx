import {
  Box,
  Button,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";

import type { ComparisonOperator } from "../recordings/breakpointApi";
import type { TriageRuleKind } from "./triageApi";
import {
  conditionOperators,
  createRuleDraft,
  ruleKindOptions,
  type TriageRuleDraft,
} from "./triageRules";

interface TriageRulesEditorProps {
  rules: TriageRuleDraft[];
  channelNames?: string[];
  disabled?: boolean;
  onChange: (rules: TriageRuleDraft[]) => void;
}

export function TriageRulesEditor({
  rules,
  channelNames = [],
  disabled = false,
  onChange,
}: TriageRulesEditorProps) {
  function update(id: string, patch: Partial<TriageRuleDraft>) {
    onChange(rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  }

  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          Rules
        </Typography>
        <Button
          size="small"
          startIcon={<AddIcon />}
          disabled={disabled}
          onClick={() => onChange([...rules, createRuleDraft()])}
        >
          Add rule
        </Button>
      </Stack>
      {rules.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No rules yet. A scan without rules lists metadata only.
        </Typography>
      ) : (
        rules.map((rule, index) => (
          <Box
            key={rule.id}
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "minmax(180px, 220px) minmax(0, 1fr) auto" },
              gap: 1,
              alignItems: "center",
            }}
          >
            <TextField
              select
              size="small"
              label={`Rule ${index + 1}`}
              value={rule.kind}
              disabled={disabled}
              onChange={(event) => update(rule.id, { kind: event.target.value as TriageRuleKind })}
            >
              {ruleKindOptions.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <RuleFields
              rule={rule}
              channelNames={channelNames}
              disabled={disabled}
              onChange={(patch) => update(rule.id, patch)}
            />
            <Button
              size="small"
              color="inherit"
              disabled={disabled}
              onClick={() => onChange(rules.filter((item) => item.id !== rule.id))}
              sx={{ justifySelf: "end", height: 40 }}
            >
              Remove
            </Button>
          </Box>
        ))
      )}
    </Stack>
  );
}

function channelOptions(channelNames: string[], current: string): string[] {
  const trimmed = current.trim();
  if (!trimmed || channelNames.includes(trimmed)) return channelNames;
  return [trimmed, ...channelNames];
}

function ChannelSelect({
  label,
  value,
  channelNames,
  emptyLabel,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  channelNames: string[];
  emptyLabel?: string;
  disabled: boolean;
  onChange: (channelName: string) => void;
}) {
  const optional = emptyLabel !== undefined;
  return (
    <TextField
      select
      size="small"
      label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      sx={{ flex: "2 1 220px" }}
      slotProps={optional
        ? { inputLabel: { shrink: true }, select: { displayEmpty: true } }
        : undefined}
    >
      {optional
        ? <MenuItem value="">{emptyLabel}</MenuItem>
        : value.trim() === "" && <MenuItem value="" sx={{ display: "none" }} />}
      {channelOptions(channelNames, value).map((name) => (
        <MenuItem key={name} value={name}>{name}</MenuItem>
      ))}
    </TextField>
  );
}

function RuleFields({
  rule,
  channelNames,
  disabled,
  onChange,
}: {
  rule: TriageRuleDraft;
  channelNames: string[];
  disabled: boolean;
  onChange: (patch: Partial<TriageRuleDraft>) => void;
}) {
  const needsChannel = rule.kind === "Condition"
    || rule.kind === "RequiredChannel"
    || rule.kind === "AbsentChannel"
    || rule.kind === "MissingData"
    || rule.kind === "FrozenChannel";
  const mode = rule.conditionMode ?? "None";
  const needsOperator = rule.kind === "Condition" && mode !== "Flatline";
  const needsThreshold = needsOperator && rule.operator !== "Changed";
  const needsValue = rule.kind === "Condition" && mode === "None"
    && (rule.operator === "Equal" || rule.operator === "NotEqual");
  const needsMissing = rule.kind === "MissingData"
    || rule.kind === "FrozenChannel"
    || rule.kind === "FrozenRow";
  const needsSamples = rule.kind === "MinimumSamples" || rule.kind === "MaximumSamples";
  const needsAtLeast = rule.kind === "MissingRows" || rule.kind === "DuplicateTimestamps";
  const needsDuration = rule.kind === "MinimumDuration" || rule.kind === "MaximumDuration";

  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={1}
      useFlexGap
      sx={{ alignItems: { sm: "center" }, flexWrap: "wrap" }}
    >
      {needsChannel && channelNames.length > 0 && (rule.kind === "Condition" || rule.kind === "MissingData" || rule.kind === "FrozenChannel") ? (
        <ChannelSelect
          label={rule.kind === "MissingData" ? "Channel (optional)" : "Channel"}
          value={rule.channelName}
          channelNames={channelNames}
          emptyLabel={rule.kind === "MissingData" ? "Any timestamp gap" : undefined}
          disabled={disabled}
          onChange={(channelName) => onChange({ channelName })}
        />
      ) : needsChannel ? (
        <TextField
          size="small"
          label={rule.kind === "MissingData" ? "Channel (optional)" : "Channel"}
          value={rule.channelName}
          disabled={disabled}
          onChange={(event) => onChange({ channelName: event.target.value })}
          sx={{ flex: "2 1 200px" }}
        />
      ) : null}
      {rule.kind === "Condition" && (
        <>
          <TextField select size="small" label="Condition Mode" value={mode} disabled={disabled}
            onChange={(event) => {
              const conditionMode = event.target.value as NonNullable<TriageRuleDraft["conditionMode"]>;
              onChange({
                conditionMode,
                ...(conditionMode === "RateOfChange" && ["Changed", "RisingEdge", "FallingEdge"].includes(rule.operator)
                  ? { operator: "GreaterThan" as const } : {}),
              });
            }} sx={{ flex: "1 1 165px" }}>
            <MenuItem value="None">Threshold</MenuItem>
            <MenuItem value="RateOfChange">Rate of Change (Δ/s)</MenuItem>
            <MenuItem value="Flatline">Flatline (Stuck Sensor)</MenuItem>
          </TextField>
          <TextField size="small" type="number" label="Min Hold (sec)" value={rule.holdSeconds ?? ""}
            disabled={disabled} onChange={(event) => onChange({ holdSeconds: event.target.value })}
            sx={{ flex: "1 1 130px" }} />
          {mode === "Flatline" && <TextField size="small" type="number" label="Tolerance"
            value={rule.tolerance ?? "0"} disabled={disabled}
            onChange={(event) => onChange({ tolerance: event.target.value })} sx={{ flex: "1 1 110px" }} />}
          {mode === "RateOfChange" && <TextField size="small" type="number" label="Lookback Samples"
            value={rule.lookbackSamples ?? "1"} disabled={disabled}
            onChange={(event) => onChange({ lookbackSamples: event.target.value })} sx={{ flex: "1 1 130px" }} />}
        </>
      )}
      {needsOperator && (
        <TextField
          select
          size="small"
          label="Operator"
          value={rule.operator}
          disabled={disabled}
          onChange={(event) => onChange({ operator: event.target.value as ComparisonOperator })}
          sx={{ flex: "1 1 140px" }}
        >
          {conditionOperators.filter((option) => mode === "None" ||
            !["Changed", "RisingEdge", "FallingEdge"].includes(option.value)).map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </TextField>
      )}
      {needsThreshold && (
        <TextField
          size="small"
          label={mode === "RateOfChange" ? "Threshold (Δ/s)" : "Threshold"}
          value={rule.threshold}
          disabled={disabled}
          onChange={(event) => onChange({ threshold: event.target.value })}
          sx={{ flex: "1 1 120px" }}
        />
      )}
      {needsValue && (
        <TextField
          size="small"
          label="Value"
          placeholder="true, false, or text"
          value={rule.value}
          disabled={disabled}
          onChange={(event) => onChange({ value: event.target.value })}
          sx={{ flex: "2 1 160px" }}
        />
      )}
      {needsMissing && (
        <TextField
          size="small"
          label="Longer than (seconds)"
          value={rule.minimumSeconds}
          disabled={disabled}
          onChange={(event) => onChange({ minimumSeconds: event.target.value })}
          sx={{ flex: "1 1 180px" }}
        />
      )}
      {needsSamples && (
        <TextField
          size="small"
          label="Samples"
          value={rule.sampleCount}
          disabled={disabled}
          onChange={(event) => onChange({ sampleCount: event.target.value })}
          sx={{ flex: "1 1 140px" }}
        />
      )}
      {needsAtLeast && (
        <TextField
          size="small"
          label="At least"
          value={rule.sampleCount}
          disabled={disabled}
          onChange={(event) => onChange({ sampleCount: event.target.value })}
          sx={{ flex: "1 1 140px" }}
        />
      )}
      {needsDuration && (
        <TextField
          size="small"
          label="Seconds"
          value={rule.durationSeconds}
          disabled={disabled}
          onChange={(event) => onChange({ durationSeconds: event.target.value })}
          sx={{ flex: "1 1 140px" }}
        />
      )}
    </Stack>
  );
}
