import type { TriageFile } from "./triageApi";
import { ruleDisplayLabel } from "./triageVerdict";

export const triageStatuses = [
  "Unreviewed",
  "Interesting",
  "Needs investigation",
  "Reviewed",
  "Excluded",
] as const;

export type TriageReviewStatus = (typeof triageStatuses)[number];

export const triagePriorities = ["None", "Low", "Medium", "High"] as const;

export type TriagePriority = (typeof triagePriorities)[number];

export interface TriageReview {
  status: TriageReviewStatus;
  priority: TriagePriority;
  reason: string;
  note: string;
}

export type QualityFlag =
  | "failed"
  | "missing-values"
  | "gaps"
  | "duplicate-timestamps"
  | "missing-timestamps"
  | "no-cadence"
  | "import-issues";

export type TriageSort = "priority" | "matches" | "quality" | "name";

export interface TriageFilters {
  status: TriageReviewStatus | "Any";
  priority: TriagePriority | "Any";
  rule: string;
  quality: "Any" | "Problem" | QualityFlag;
  stale: "Any" | "Stale" | "Fresh";
}

export const defaultTriageFilters: TriageFilters = {
  status: "Any",
  priority: "Any",
  rule: "Any",
  quality: "Any",
  stale: "Any",
};

export function emptyReview(): TriageReview {
  return {
    status: "Unreviewed",
    priority: "None",
    reason: "",
    note: "",
  };
}

export function fileKey(file: TriageFile): string {
  return `${file.filePath}\0${file.fileName}`;
}

export function qualityFlags(file: TriageFile): QualityFlag[] {
  const flags: QualityFlag[] = [];
  if (file.status === "Failed") flags.push("failed");
  if ((file.missingData?.missingValueCount ?? 0) > 0) flags.push("missing-values");
  if ((file.timestampQuality?.gapCount ?? 0) > 0) flags.push("gaps");
  if ((file.timestampQuality?.duplicateGroupCount ?? 0) > 0) flags.push("duplicate-timestamps");
  if ((file.timestampQuality?.missingTimestampCount ?? 0) > 0) flags.push("missing-timestamps");
  if (file.status === "Scanned" && file.timestampQuality?.cadenceSource == null) flags.push("no-cadence");
  if (file.importIssues.length > 0) flags.push("import-issues");
  return flags;
}

export function ruleFilterOptions(files: TriageFile[]): { value: string; label: string }[] {
  const results = files.find((file) => (file.ruleResults?.length ?? 0) > 0)?.ruleResults ?? [];
  return [
    { value: "Any", label: "Any rule result" },
    { value: "Matched", label: "Matched a rule" },
    { value: "Unmatched", label: "Matched no rule" },
    ...results.map((result) => ({
      value: `rule:${result.ruleIndex}`,
      label: ruleDisplayLabel(result),
    })),
  ];
}

export function filtersAreDefault(filters: TriageFilters, sort: TriageSort): boolean {
  return sort === "priority"
    && filters.status === "Any"
    && filters.priority === "Any"
    && filters.rule === "Any"
    && filters.quality === "Any"
    && filters.stale === "Any";
}

export function visibleFiles(
  files: TriageFile[],
  reviews: Readonly<Record<string, TriageReview>>,
  filters: TriageFilters,
  sort: TriageSort,
): TriageFile[] {
  const activeFilters = {
    ...filters,
    rule: ruleFilterOptions(files).some((option) => option.value === filters.rule) ? filters.rule : "Any",
  };
  return files
    .filter((file) => matchesFilters(file, reviews[fileKey(file)] ?? emptyReview(), activeFilters))
    .sort((left, right) => compareFiles(left, right, reviews, sort));
}

function matchesFilters(file: TriageFile, review: TriageReview, filters: TriageFilters): boolean {
  if (filters.status !== "Any" && review.status !== filters.status) return false;
  if (filters.priority !== "Any" && review.priority !== filters.priority) return false;
  if (!matchesRule(file, filters.rule)) return false;
  if (!matchesQuality(file, filters.quality)) return false;
  if (!matchesStale(file, filters.stale)) return false;
  return true;
}

function matchesStale(file: TriageFile, stale: TriageFilters["stale"]): boolean {
  if (stale === "Any") return true;

  const isStale = file.isStale === true;
  if (stale === "Stale") return isStale;
  return !isStale;
}

function matchesRule(file: TriageFile, rule: string): boolean {
  if (rule === "Any") return true;
  const results = file.ruleResults ?? [];
  if (rule === "Matched") return results.some((result) => result.status === "Matched");
  if (rule === "Unmatched") return file.matchedRuleCount === 0;
  if (rule.startsWith("rule:")) {
    const index = Number(rule.slice("rule:".length));
    return results.some((result) => result.ruleIndex === index && result.status === "Matched");
  }
  return true;
}

function matchesQuality(file: TriageFile, quality: TriageFilters["quality"]): boolean {
  if (quality === "Any") return true;
  const flags = qualityFlags(file);
  if (quality === "Problem") return flags.length > 0;
  return flags.includes(quality);
}

function compareFiles(
  left: TriageFile,
  right: TriageFile,
  reviews: Readonly<Record<string, TriageReview>>,
  sort: TriageSort,
): number {
  if (sort === "name") return byName(left, right);
  if (sort === "matches") {
    const diff = (right.matchedRuleCount ?? 0) - (left.matchedRuleCount ?? 0);
    if (diff !== 0) return diff;
  } else if (sort === "quality") {
    const diff = qualityFlags(right).length - qualityFlags(left).length;
    if (diff !== 0) return diff;
  } else {
    const leftPriority = reviews[fileKey(left)]?.priority ?? "None";
    const rightPriority = reviews[fileKey(right)]?.priority ?? "None";
    const diff = priorityRank(rightPriority) - priorityRank(leftPriority);
    if (diff !== 0) return diff;
    const matchDiff = (right.matchedRuleCount ?? 0) - (left.matchedRuleCount ?? 0);
    if (matchDiff !== 0) return matchDiff;
  }
  return byName(left, right);
}

function priorityRank(priority: TriagePriority): number {
  if (priority === "High") return 3;
  if (priority === "Medium") return 2;
  if (priority === "Low") return 1;
  return 0;
}

function byName(left: TriageFile, right: TriageFile): number {
  return left.fileName.localeCompare(right.fileName, undefined, { sensitivity: "base" });
}
