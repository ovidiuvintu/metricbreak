import type { AnomalySuggestion } from "./anomalyScanTypes";
import type { BreakpointDialogDraft } from "./BreakpointDialog";
import type { ChannelMetadata } from "./channelMetadata";
import type { ComparisonOperator, StatefulBreakpointOptions, StatefulConditionKind } from "./breakpointApi";

const operators: ComparisonOperator[] = ["GreaterThan", "GreaterThanOrEqual", "LessThan", "LessThanOrEqual", "Equal", "NotEqual", "Changed", "RisingEdge", "FallingEdge"];
const kinds: StatefulConditionKind[] = ["None", "RateOfChange", "Flatline"];

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function statefulOptions(value: unknown): StatefulBreakpointOptions | null | undefined {
  if (value == null) return null;
  if (!record(value)) return undefined;
  const kind = typeof value.kind === "number" ? kinds[value.kind] : kinds.find(item => item === value.kind);
  if (!kind) return undefined;
  const options: StatefulBreakpointOptions = { kind };
  for (const key of ["minHoldSamples", "minHoldSeconds", "lookbackSamples", "flatlineTolerance", "minWindowSamples"] as const) {
    const number = value[key];
    if (number == null) continue;
    if (typeof number !== "number" || !Number.isFinite(number) || number < 0) return undefined;
    options[key] = number;
  }
  for (const key of ["useAbsoluteRate", "ignoreZeroValues"] as const) {
    if (value[key] == null) continue;
    if (typeof value[key] !== "boolean") return undefined;
    options[key] = value[key];
  }
  return options;
}

export function anomalyBreakpointDraft(suggestion: AnomalySuggestion, channels: ChannelMetadata[]): BreakpointDialogDraft | null {
  const proposed = suggestion.suggestedBreakpoint;
  if (!proposed) return null;
  const channel = channels.find(item => item.channelId === suggestion.channelId);
  if (suggestion.scope === "Channel" && (!channel || channel.valueType && channel.valueType !== "Numeric")) return null;
  if (proposed.channelId !== suggestion.channelId) return null;
  const purpose = suggestion.type === "Flatline" ? "Find periods where this channel remains unusually constant."
    : suggestion.type === "Dropout" ? "Find similar missing-data periods."
    : suggestion.type === "StepChange" ? "Find similar changes in this channel's operating level."
    : "Find other samples beyond the proposed spike threshold.";
  const caption = `${suggestion.channelName ?? "Recording"}: ${purpose} Suggested condition for finding similar behavior. Review before saving; it does not reproduce the statistical detector exactly.`;
  if (suggestion.suggestedBreakpointType === "MissingDataBreakpoint") {
    if (typeof proposed.minimumSeconds !== "number" || !Number.isFinite(proposed.minimumSeconds) || proposed.minimumSeconds <= 0) return null;
    return { caption, missing: { minimumSeconds: proposed.minimumSeconds, channelId: suggestion.channelId ?? undefined } };
  }
  if (suggestion.suggestedBreakpointType !== "ConditionalBreakpoint" || !channel) return null;
  const operator = typeof proposed.operator === "number" ? operators[proposed.operator] : operators.find(item => item === proposed.operator);
  const stateful = statefulOptions(proposed.stateful);
  if (!operator || stateful === undefined || typeof proposed.threshold !== "number" || !Number.isFinite(proposed.threshold)) return null;
  return { caption, channelId: channel.channelId, operator, threshold: proposed.threshold, stateful };
}
