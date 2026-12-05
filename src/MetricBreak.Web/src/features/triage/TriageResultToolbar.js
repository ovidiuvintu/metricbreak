import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Button, MenuItem, Stack, TextField } from "@mui/material";
import { defaultTriageFilters, filtersAreDefault, ruleFilterOptions, triagePriorities, triageStatuses, } from "./triageReview";
const qualityOptions = [
    { value: "Any", label: "Any data quality" },
    { value: "Problem", label: "Any data-quality problem" },
    { value: "failed", label: "Failed import" },
    { value: "missing-values", label: "Missing values" },
    { value: "gaps", label: "Timestamp gaps" },
    { value: "duplicate-timestamps", label: "Duplicate timestamps" },
    { value: "missing-timestamps", label: "Missing timestamps" },
    { value: "no-cadence", label: "No confirmed cadence" },
    { value: "import-issues", label: "Import warnings" },
];
const sortOptions = [
    { value: "priority", label: "Priority" },
    { value: "matches", label: "Most rule matches" },
    { value: "quality", label: "Most data-quality problems" },
    { value: "name", label: "Name" },
];
const staleOptions = [
    { value: "Any", label: "Any freshness" },
    { value: "Stale", label: "Stale only" },
    { value: "Fresh", label: "Fresh only" },
];
export function TriageResultToolbar({ files, filters, sort, onFilters, onSort, onOpenBestNext, openBestNextDisabled = false, }) {
    const rules = ruleFilterOptions(files);
    return (_jsx(Stack, { spacing: 1, children: _jsxs(Stack, { direction: { xs: "column", sm: "row" }, spacing: 1, useFlexGap: true, sx: { alignItems: { sm: "center" }, flexWrap: "wrap" }, children: [_jsxs(TextField, { select: true, size: "small", label: "Status", value: filters.status, onChange: (event) => onFilters({ ...filters, status: event.target.value }), sx: { flex: "1 1 180px" }, children: [_jsx(MenuItem, { value: "Any", children: "Any status" }), triageStatuses.map((status) => (_jsx(MenuItem, { value: status, children: status }, status)))] }), _jsxs(TextField, { select: true, size: "small", label: "Priority", value: filters.priority, onChange: (event) => onFilters({ ...filters, priority: event.target.value }), sx: { flex: "1 1 160px" }, children: [_jsx(MenuItem, { value: "Any", children: "Any priority" }), triagePriorities.map((priority) => (_jsx(MenuItem, { value: priority, children: priority }, priority)))] }), _jsx(TextField, { select: true, size: "small", label: "Rule", value: rules.some((option) => option.value === filters.rule) ? filters.rule : "Any", onChange: (event) => onFilters({ ...filters, rule: event.target.value }), sx: { flex: "1 1 200px" }, children: rules.map((option) => (_jsx(MenuItem, { value: option.value, children: option.label }, option.value))) }), _jsx(TextField, { select: true, size: "small", label: "Data quality", value: filters.quality, onChange: (event) => onFilters({ ...filters, quality: event.target.value }), sx: { flex: "1 1 200px" }, children: qualityOptions.map((option) => (_jsx(MenuItem, { value: option.value, children: option.label }, option.value))) }), _jsx(TextField, { select: true, size: "small", label: "Freshness", value: filters.stale, onChange: (event) => onFilters({ ...filters, stale: event.target.value }), sx: { flex: "1 1 160px" }, children: staleOptions.map((option) => (_jsx(MenuItem, { value: option.value, children: option.label }, option.value))) }), _jsx(TextField, { select: true, size: "small", label: "Sort", value: sort, onChange: (event) => onSort(event.target.value), sx: { flex: "1 1 180px" }, children: sortOptions.map((option) => (_jsx(MenuItem, { value: option.value, children: option.label }, option.value))) }), _jsx(Button, { size: "small", disabled: filtersAreDefault(filters, sort), onClick: () => {
                        onFilters(defaultTriageFilters);
                        onSort("priority");
                    }, sx: { flexShrink: 0, height: 40 }, children: "Clear" }), onOpenBestNext && (_jsx(Button, { size: "small", variant: "contained", onClick: onOpenBestNext, disabled: openBestNextDisabled || files.length === 0, sx: { flexShrink: 0, height: 40 }, children: "Open best next" }))] }) }));
}
