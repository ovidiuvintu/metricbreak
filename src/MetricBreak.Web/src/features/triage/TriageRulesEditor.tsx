import { useEffect, useId, useMemo, useRef, useState } from "react";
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
import type { TriageChannelSchema, TriageRuleKind } from "./triageApi";
import { addLibraryRules, createRuleLibrary, resetLibraryRule } from "./triageRuleLibrary";
import { TriageRuleLibraryDialog } from "./TriageRuleLibraryDialog";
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
  observedChannels?: TriageChannelSchema[];
  includeFracProfiles?: boolean;
  disabled?: boolean;
  collapsible?: { expanded: boolean; onToggle: () => void };
  onChange: (rules: TriageRuleDraft[]) => void;
  onCommit?: (rules: TriageRuleDraft[]) => void;
}

export function TriageRulesEditor({
  rules,
  channelNames = [],
  observedChannels = [],
  includeFracProfiles = false,
  disabled = false,
  collapsible,
  onChange,
  onCommit,
}: TriageRulesEditorProps) {
  const [expandedId, setExpandedId] = useState<string | null>(() => collapsible ? null : rules.at(-1)?.id ?? null);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const revealRuleId = useRef<string | null>(null);
  const expanded = collapsible?.expanded ?? true;
  const compact = !!collapsible;
  const enabledCount = rules.filter(isRuleEnabled).length;

  // New rules are appended, possibly far below the visible part of the list.
  useEffect(() => {
    const list = listRef.current;
    const id = revealRuleId.current;
    if (!list || !id || !expanded) return;
    const row = Array.from(list.children).find(child => (child as HTMLElement).dataset.ruleId === id);
    if (row) {
      list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      revealRuleId.current = null;
    }
  }, [rules, expanded]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const profiles = useMemo(() => createRuleLibrary(includeFracProfiles), [includeFracProfiles]);

  function addBuiltIn(candidates: readonly TriageRuleDraft[]) {
    const next = addLibraryRules(rules, candidates);
    if (next === rules) return;
    setExpandedId(next[rules.length].id);
    if (compact) revealRuleId.current = next[rules.length].id;
    onChange(next);
    onCommit?.(next);
  }

  function removeRules(ids: readonly string[]) {
    if (disabled) return;
    const removed = new Set(ids);
    const next = rules.filter(rule => !removed.has(rule.id));
    if (next.length === rules.length) return;
    if (expandedId && removed.has(expandedId)) setExpandedId(null);
    if (revealRuleId.current && removed.has(revealRuleId.current)) revealRuleId.current = null;
    onChange(next);
    onCommit?.(next);
  }

  function loadProfile(candidates: readonly TriageRuleDraft[]) {
    if (disabled) return;
    const next = structuredClone([...candidates]);
    setExpandedId(null);
    revealRuleId.current = null;
    onChange(next);
    onCommit?.(next);
  }

  function update(id: string, patch: Partial<TriageRuleDraft>, commit = false) {
    const next = rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule));
    onChange(next);
    if (commit) onCommit?.(next);
  }

  return (
    <Stack spacing={compact ? 0.5 : 1.5} sx={{ minHeight: 0, flex: 1 }}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap", flexShrink: 0 }}>
        {collapsible ? (
          <Button color="inherit" aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
            startIcon={<ExpandMoreIcon sx={{ transform: expanded ? undefined : "rotate(-90deg)" }} />}
            onClick={collapsible.onToggle}
            sx={{ flex: 1, justifyContent: "flex-start", textTransform: "none" }}>
            QA/QC rules ({enabledCount}/{rules.length} enabled)
          </Button>
        ) : (
          <Typography variant="subtitle1" sx={{ flex: 1 }}>
            Rules · {enabledCount}/{rules.length} enabled
          </Typography>
        )}
        {expanded && <>
          <Button size="small" disabled={disabled} onClick={() => setLibraryOpen(true)}>Rule library</Button>
          <Button
            size="small"
            startIcon={<AddIcon />}
            disabled={disabled}
            onClick={() => {
              const rule = createRuleDraft();
              const next = [...rules, rule];
              setExpandedId(rule.id);
              if (compact) revealRuleId.current = rule.id;
              onChange(next);
              onCommit?.(next);
            }}
          >
            Add rule
          </Button>
        </>}
      </Stack>
      {expanded && <>
        <Typography variant={compact ? "caption" : "body2"} color="text.secondary" sx={{ flexShrink: 0 }}>
          A typed value is applied when you leave the field. Disabled rules are kept but not evaluated. With no enabled rules, a scan lists metadata only.
        </Typography>
        <Stack id={listId} ref={listRef} role={compact ? "region" : undefined} aria-label={compact ? "QA/QC rule list" : undefined}
          tabIndex={compact && rules.length > 0 ? 0 : undefined} spacing={compact ? 0.5 : 1}
          sx={{ minHeight: 0, flex: 1, overflowY: "auto", overflowX: compact ? "hidden" : undefined, scrollbarGutter: compact ? "stable" : undefined }}>
          {compact && rules.length === 0 && <Typography variant="body2" color="text.secondary">No rules configured. Add a rule or choose one from the library.</Typography>}
          {rules.map((rule, index) => {
            const enabled = isRuleEnabled(rule);
            const pending = ruleDraftError(rule, index + 1);
            return (
              <Box
                key={rule.id}
                data-rule-id={rule.id}
                sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: compact ? 0.5 : 1.5, flexShrink: 0 }}
              >
                <Stack spacing={compact && expandedId !== rule.id ? 0.5 : 1.5}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <Button
                      color="inherit"
                      size={compact ? "small" : "medium"}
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
                      onClick={() => removeRules([rule.id])}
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
                    <TextField fullWidth size="small" label="Rule name (optional)" value={rule.name ?? ""}
                      disabled={disabled} slotProps={{ htmlInput: { maxLength: 100 } }}
                      onChange={(event) => update(rule.id, { name: event.target.value })} onBlur={() => onCommit?.(rules)}
                      sx={{ gridColumn: "1 / -1" }} />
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
                    {resetLibraryRule(rule, profiles) && (
                      <Button size="small" disabled={disabled} sx={{ justifySelf: "start" }} onClick={() => {
                        const original = resetLibraryRule(rule, profiles);
                        if (!original) return;
                        const next = rules.map(item => item.id === rule.id ? original : item);
                        onChange(next);
                        onCommit?.(next);
                      }}>Reset to built-in settings</Button>
                    )}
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
      </>}
      {libraryOpen && <TriageRuleLibraryDialog open onClose={() => setLibraryOpen(false)}
        onAdd={addBuiltIn} onRemove={removeRules} onLoad={loadProfile} current={rules} profiles={profiles} channelNames={channelNames}
        observedChannels={observedChannels} disabled={disabled} />}
    </Stack>
  );
}

function ruleSummary(rule: TriageRuleDraft): string {
  const label = ruleKindOptions.find(option => option.value === rule.kind)?.label ?? rule.kind;
  const parts = [...(rule.name?.trim() ? [rule.name.trim()] : []), label];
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
          label={rule.kind === "MissingData" && !rule.requiresChannel ? "Channel (optional)" : "Channel"}
          value={rule.channelName}
          channelNames={channelNames}
          emptyLabel={rule.kind === "MissingData" && !rule.requiresChannel ? "Any timestamp gap" : undefined}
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
