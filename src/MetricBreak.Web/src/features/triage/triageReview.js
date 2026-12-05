export const triageStatuses = [
    "Unreviewed",
    "Interesting",
    "Needs investigation",
    "Reviewed",
    "Excluded",
];
export const triagePriorities = ["None", "Low", "Medium", "High"];
export const defaultTriageFilters = {
    status: "Any",
    priority: "Any",
    rule: "Any",
    quality: "Any",
    stale: "Any",
};
export function emptyReview() {
    return {
        status: "Unreviewed",
        priority: "None",
        reason: "",
        note: "",
    };
}
export function fileKey(file) {
    return `${file.filePath}\0${file.fileName}`;
}
export function qualityFlags(file) {
    const flags = [];
    if (file.status === "Failed")
        flags.push("failed");
    if ((file.missingData?.missingValueCount ?? 0) > 0)
        flags.push("missing-values");
    if ((file.timestampQuality?.gapCount ?? 0) > 0)
        flags.push("gaps");
    if ((file.timestampQuality?.duplicateGroupCount ?? 0) > 0)
        flags.push("duplicate-timestamps");
    if ((file.timestampQuality?.missingTimestampCount ?? 0) > 0)
        flags.push("missing-timestamps");
    if (file.status === "Scanned" && file.timestampQuality?.cadenceSource == null)
        flags.push("no-cadence");
    if (file.importIssues.length > 0)
        flags.push("import-issues");
    return flags;
}
export function ruleFilterOptions(files) {
    const results = files.find((file) => (file.ruleResults?.length ?? 0) > 0)?.ruleResults ?? [];
    return [
        { value: "Any", label: "Any rule result" },
        { value: "Matched", label: "Matched a rule" },
        { value: "Unmatched", label: "Matched no rule" },
        ...results.map((result) => ({
            value: `rule:${result.ruleIndex}`,
            label: result.summary,
        })),
    ];
}
export function filtersAreDefault(filters, sort) {
    return sort === "priority"
        && filters.status === "Any"
        && filters.priority === "Any"
        && filters.rule === "Any"
        && filters.quality === "Any"
        && filters.stale === "Any";
}
export function visibleFiles(files, reviews, filters, sort) {
    const activeFilters = {
        ...filters,
        rule: ruleFilterOptions(files).some((option) => option.value === filters.rule) ? filters.rule : "Any",
    };
    return files
        .filter((file) => matchesFilters(file, reviews[fileKey(file)] ?? emptyReview(), activeFilters))
        .sort((left, right) => compareFiles(left, right, reviews, sort));
}
function matchesFilters(file, review, filters) {
    if (filters.status !== "Any" && review.status !== filters.status)
        return false;
    if (filters.priority !== "Any" && review.priority !== filters.priority)
        return false;
    if (!matchesRule(file, filters.rule))
        return false;
    if (!matchesQuality(file, filters.quality))
        return false;
    if (!matchesStale(file, filters.stale))
        return false;
    return true;
}
function matchesStale(file, stale) {
    if (stale === "Any")
        return true;
    const isStale = file.isStale === true;
    if (stale === "Stale")
        return isStale;
    return !isStale;
}
function matchesRule(file, rule) {
    if (rule === "Any")
        return true;
    const results = file.ruleResults ?? [];
    if (rule === "Matched")
        return results.some((result) => result.status === "Matched");
    if (rule === "Unmatched")
        return file.matchedRuleCount === 0;
    if (rule.startsWith("rule:")) {
        const index = Number(rule.slice("rule:".length));
        return results.some((result) => result.ruleIndex === index && result.status === "Matched");
    }
    return true;
}
function matchesQuality(file, quality) {
    if (quality === "Any")
        return true;
    const flags = qualityFlags(file);
    if (quality === "Problem")
        return flags.length > 0;
    return flags.includes(quality);
}
function compareFiles(left, right, reviews, sort) {
    if (sort === "name")
        return byName(left, right);
    if (sort === "matches") {
        const diff = (right.matchedRuleCount ?? 0) - (left.matchedRuleCount ?? 0);
        if (diff !== 0)
            return diff;
    }
    else if (sort === "quality") {
        const diff = qualityFlags(right).length - qualityFlags(left).length;
        if (diff !== 0)
            return diff;
    }
    else {
        const leftPriority = reviews[fileKey(left)]?.priority ?? "None";
        const rightPriority = reviews[fileKey(right)]?.priority ?? "None";
        const diff = priorityRank(rightPriority) - priorityRank(leftPriority);
        if (diff !== 0)
            return diff;
        const matchDiff = (right.matchedRuleCount ?? 0) - (left.matchedRuleCount ?? 0);
        if (matchDiff !== 0)
            return matchDiff;
    }
    return byName(left, right);
}
function priorityRank(priority) {
    if (priority === "High")
        return 3;
    if (priority === "Medium")
        return 2;
    if (priority === "Low")
        return 1;
    return 0;
}
function byName(left, right) {
    return left.fileName.localeCompare(right.fileName, undefined, { sensitivity: "base" });
}
