import { useState } from "react";
import {
  Box,
  Button,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import type { ComparisonOperator } from "../recordings/breakpointApi";
import type { TriageRuleKind } from "./triageApi";
import {
  conditionOperators,
  createRuleDraft,
  isRuleEnabled,
  ruleDraftError,
  ruleKindOptions,
  type TriageRuleDraft,
} from "./triageRules";

interface TriageRulesEditorProps {
  rules: TriageRuleDraft[];
  channelNames?: string[];
  disabled?: boolean;
  onChange: (rules: TriageRuleDraft[]) => void;
  onCommit?: (rules: TriageRuleDraft[]) => void;
}

export function TriageRulesEditor({
  rules,
  channelNames = [],
  disabled = false,
  onChange,
  onCommit,
}: TriageRulesEditorProps) {
  const [expandedId, setExpandedId] = useState<string | null>(() => rules.at(-1)?.id ?? null);

  function update(id: string, patch: Partial<TriageRuleDraft>, commit = false) {
    const next = rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule));
    onChange(next);
    if (commit) onCommit?.(next);
  }

  return (
    <Stack spacing={1.5} sx={{ minHeight: 0, flex: 1 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="subtitle1" sx={{ flex: 1 }}>
          Rules · {rules.filter(isRuleEnabled).length}/{rules.length} enabled
        </Typography>
        <Button
          size="small"
          startIcon={<AddIcon />}
          disabled={disabled}
          onClick={() => {
            const rule = createRuleDraft();
            const next = [...rules, rule];
            setExpandedId(rule.id);
            onChange(next);
            onCommit?.(next);
          }}
        >
          Add rule
        </Button>
      </Stack>
        <Typography variant="body2" color="text.secondary">
        A typed value is applied when you leave the field. Disabled rules are kept but not evaluated. With no enabled rules, a scan lists metadata only.
      </Typography>
      {rules.length === 0 ? null : (
        <Stack spacing={1} sx={{ minHeight: 0, flex: 1, overflowY: "auto" }}>
          {rules.map((rule, index) => {
            const enabled = isRuleEnabled(rule);
            const pending = ruleDraftError(rule, index + 1);
            return (
              <Box
                key={rule.id}
                sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1.5 }}
              >
                <Stack spacing={1.5}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <Button
                      color="inherit"
                      endIcon={<ExpandMoreIcon sx={{ transform: expandedId === rule.id ? "rotate(180deg)" : undefined }} />}
                      aria-expanded={expandedId === rule.id}
                      aria-label={`${expandedId === rule.id ? "Collapse" : "Edit"} rule ${index + 1}: ${ruleSummary(rule)}`}
                      title={ruleSummary(rule)}
                      onClick={() => setExpandedId(expandedId === rule.id ? null : rule.id)}
                      sx={{ flex: 1, minWidth: 0, justifyContent: "space-between", textAlign: "left", color: enabled ? undefined : "text.secondary" }}
                    >
                      <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {`Rule ${index + 1}: ${ruleSummary(rule)}`}
                      </Box>
                    </Button>
                    <FormControlLabel
                      sx={{ m: 0, flexShrink: 0 }}
                      label={enabled ? "On" : "Off"}
                      control={<Switch
                        size="small"
                        checked={enabled}
                        disabled={disabled}
                        slotProps={{ input: { role: "switch", "aria-label": `Enable rule ${index + 1}: ${ruleSummary(rule)}` } }}
                        onChange={(_, checked) => update(rule.id, { enabled: checked }, true)}
                      />}
                    />
                    <Button
                      size="small"
                      color="inherit"
                      disabled={disabled}
                      onClick={() => {
                        const next = rules.filter((item) => item.id !== rule.id);
                        onChange(next);
                        onCommit?.(next);
                      }}
                    >
                      Remove
                    </Button>
                  </Stack>
                  {expandedId !== rule.id && pending && (
                    <Typography variant="body2" color="text.secondary">{pending}</Typography>
                  )}
                  {expandedId === rule.id && <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" },
                      gap: 1.5,
                      "& > *": { minWidth: 0 },
                    }}
                  >
                    <TextField
                      select
                      fullWidth
                      size="small"
                      label="Type"
                      value={rule.kind}
                      disabled={disabled}
                      onChange={(event) => update(rule.id, { kind: event.target.value as TriageRuleKind }, true)}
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
                      onChange={(patch, commit) => update(rule.id, patch, commit)}
                      onBlur={() => onCommit?.(rules)}
                    />
                    {rule.kind === "Condition" && rule.expectedUnit && <Typography variant="caption">Required unit: {rule.expectedUnit}</Typography>}
                    {rule.kind === "Condition" && rule.gate && <Box sx={{ gridColumn: "1 / -1" }}>
                      <Typography variant="subtitle2">AND condition (required unit: {rule.gate.expectedUnit})</Typography>
                      <Stack spacing={1}>
                        <RuleFields rule={rule.gate} channelNames={channelNames} disabled={disabled}
                          onChange={(patch, commit) => update(rule.id, { gate: { ...rule.gate!, ...patch } }, commit)}
                          onBlur={() => onCommit?.(rules)} />
                      </Stack>
                    </Box>}
                    {pending && (
                      <Typography variant="body2" color="text.secondary" sx={{ gridColumn: "1 / -1" }}>
                        {pending}
                      </Typography>
                    )}
                  </Box>}
                </Stack>
              </Box>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

function ruleSummary(rule: TriageRuleDraft): string {
  const label = ruleKindOptions.find(option => option.value === rule.kind)?.label ?? rule.kind;
  const parts = [label];
  if (rule.channelName.trim()) parts.push(rule.channelName.trim());
  if (rule.kind === "Condition") {
    const mode = rule.conditionMode ?? "None";
    if (mode === "Flatline") parts.push("Frozen signal", `tolerance ${rule.tolerance || "0"}`);
    else {
      if (mode === "RateOfChange") parts.push("Rate of change");
      const operator = conditionOperators.find(option => option.value === rule.operator)?.label ?? rule.operator;
      parts.push([operator, rule.operator === "Changed" ? "" : rule.threshold].filter(Boolean).join(" "));
      if (mode === "None" && ["Equal", "NotEqual"].includes(rule.operator) && rule.value) parts.push(`value ${rule.value}`);
      if (mode === "RateOfChange" && rule.lookbackSamples) parts.push(`lookback ${rule.lookbackSamples} samples`);
    }
    if (rule.holdSeconds) parts.push(`hold ${rule.holdSeconds}s`);
  } else if (["MissingData", "FrozenChannel", "FrozenRow"].includes(rule.kind) && rule.minimumSeconds) {
    parts.push(`${rule.minimumSeconds}s`);
  } else if (["MinimumSamples", "MaximumSamples", "MissingRows", "DuplicateTimestamps"].includes(rule.kind) && rule.sampleCount) {
    parts.push(rule.sampleCount);
  } else if (["MinimumDuration", "MaximumDuration"].includes(rule.kind) && rule.durationSeconds) {
    parts.push(`${rule.durationSeconds}s`);
  }
  if (rule.kind === "Condition" && rule.gate) parts.push(`AND ${ruleSummary(rule.gate)}`);
  return parts.join(" · ");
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
      fullWidth
      slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
    >
      {optional
        ? <MenuItem value="">{emptyLabel}</MenuItem>
        : <MenuItem value="" sx={{ display: "none" }} />}
      {channelNames.length === 0 && value.trim() === "" && !optional && (
        <MenuItem value="__none" disabled>Choose files to list channels</MenuItem>
      )}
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
  onBlur,
}: {
  rule: TriageRuleDraft;
  channelNames: string[];
  disabled: boolean;
  onChange: (patch: Partial<TriageRuleDraft>, commit?: boolean) => void;
  onBlur: () => void;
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
    <>
      {needsChannel && (
        <ChannelSelect
          label={rule.kind === "MissingData" ? "Channel (optional)" : "Channel"}
          value={rule.channelName}
          channelNames={channelNames}
          emptyLabel={rule.kind === "MissingData" ? "Any timestamp gap" : undefined}
          disabled={disabled}
          onChange={(channelName) => onChange({ channelName }, true)}
        />
      )}
      {rule.kind === "Condition" && (
        <TextField select size="small" label="Condition Mode" value={mode} disabled={disabled} fullWidth
          onChange={(event) => {
            const conditionMode = event.target.value as NonNullable<TriageRuleDraft["conditionMode"]>;
            onChange({
              conditionMode,
              ...(conditionMode === "RateOfChange" && ["Changed", "RisingEdge", "FallingEdge"].includes(rule.operator)
                ? { operator: "GreaterThan" as const } : {}),
            }, true);
          }}>
          <MenuItem value="None">Threshold</MenuItem>
          <MenuItem value="RateOfChange">Rate of Change (Δ/s)</MenuItem>
          <MenuItem value="Flatline">Frozen signal</MenuItem>
        </TextField>
      )}
      {rule.kind === "Condition" && (
        <TextField size="small" type="number" label="Min Hold (sec)" value={rule.holdSeconds ?? ""}
          disabled={disabled} fullWidth onChange={(event) => onChange({ holdSeconds: event.target.value })} onBlur={onBlur} />
      )}
      {rule.kind === "Condition" && mode === "Flatline" && (
        <TextField size="small" type="number" label="Tolerance"
          value={rule.tolerance ?? "0"} disabled={disabled} fullWidth
          onChange={(event) => onChange({ tolerance: event.target.value })} onBlur={onBlur} />
      )}
      {rule.kind === "Condition" && mode === "RateOfChange" && (
        <TextField size="small" type="number" label="Lookback Samples"
          value={rule.lookbackSamples ?? "1"} disabled={disabled} fullWidth
          onChange={(event) => onChange({ lookbackSamples: event.target.value })} onBlur={onBlur} />
      )}
      {needsOperator && (
        <TextField
          select
          size="small"
          label="Operator"
          value={rule.operator}
          disabled={disabled}
          onChange={(event) => onChange({ operator: event.target.value as ComparisonOperator }, true)}
          fullWidth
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
          onBlur={onBlur}
          fullWidth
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
          onBlur={onBlur}
          fullWidth
        />
      )}
      {needsMissing && (
        <TextField
          size="small"
          label="Longer than (seconds)"
          value={rule.minimumSeconds}
          disabled={disabled}
          onChange={(event) => onChange({ minimumSeconds: event.target.value })}
          onBlur={onBlur}
          fullWidth
        />
      )}
      {needsSamples && (
        <TextField
          size="small"
          label="Samples"
          value={rule.sampleCount}
          disabled={disabled}
          onChange={(event) => onChange({ sampleCount: event.target.value })}
          onBlur={onBlur}
          fullWidth
        />
      )}
      {needsAtLeast && (
        <TextField
          size="small"
          label="At least"
          value={rule.sampleCount}
          disabled={disabled}
          onChange={(event) => onChange({ sampleCount: event.target.value })}
          onBlur={onBlur}
          fullWidth
        />
      )}
      {needsDuration && (
        <TextField
          size="small"
          label="Seconds"
          value={rule.durationSeconds}
          disabled={disabled}
          onChange={(event) => onChange({ durationSeconds: event.target.value })}
          onBlur={onBlur}
          fullWidth
        />
      )}
    </>
  );
}
