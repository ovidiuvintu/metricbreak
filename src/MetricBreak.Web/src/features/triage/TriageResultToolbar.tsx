import { Button, FormControlLabel, MenuItem, Stack, Switch, TextField } from "@mui/material";

import {
  defaultTriageFilters,
  filtersAreDefault,
  ruleFilterOptions,
  triagePriorities,
  triageStatuses,
  type TriageFilters,
  type TriageSort,
} from "./triageReview";
import type { TriageFile } from "./triageApi";

const qualityOptions: { value: TriageFilters["quality"]; label: string }[] = [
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

const sortOptions: { value: TriageSort; label: string }[] = [
  { value: "priority", label: "Priority" },
  { value: "matches", label: "Most rule matches" },
  { value: "quality", label: "Most data-quality problems" },
  { value: "name", label: "Name" },
];

const staleOptions: { value: TriageFilters["stale"]; label: string }[] = [
  { value: "Any", label: "Any freshness" },
  { value: "Stale", label: "Stale only" },
  { value: "Fresh", label: "Fresh only" },
];

interface TriageResultToolbarProps {
  files: TriageFile[];
  filters: TriageFilters;
  sort: TriageSort;
  onFilters: (filters: TriageFilters) => void;
  onSort: (sort: TriageSort) => void;
  onOpenBestNext?: () => void;
  openBestNextDisabled?: boolean;
  autoAdvanceEnabled?: boolean;
  onAutoAdvanceEnabledChange?: (enabled: boolean) => void;
}

export function TriageResultToolbar({
  files,
  filters,
  sort,
  onFilters,
  onSort,
  onOpenBestNext,
  openBestNextDisabled = false,
  autoAdvanceEnabled = false,
  onAutoAdvanceEnabledChange,
}: TriageResultToolbarProps) {
  const rules = ruleFilterOptions(files);

  return (
    <Stack spacing={1}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ flexWrap: "wrap" }}>
        <TextField
          select
          size="small"
          label="Status"
          value={filters.status}
          onChange={(event) => onFilters({ ...filters, status: event.target.value as TriageFilters["status"] })}
          sx={{ minWidth: 180 }}
        >
          <MenuItem value="Any">Any status</MenuItem>
          {triageStatuses.map((status) => (
            <MenuItem key={status} value={status}>{status}</MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Priority"
          value={filters.priority}
          onChange={(event) => onFilters({ ...filters, priority: event.target.value as TriageFilters["priority"] })}
          sx={{ minWidth: 140 }}
        >
          <MenuItem value="Any">Any priority</MenuItem>
          {triagePriorities.map((priority) => (
            <MenuItem key={priority} value={priority}>{priority}</MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Rule"
          value={rules.some((option) => option.value === filters.rule) ? filters.rule : "Any"}
          onChange={(event) => onFilters({ ...filters, rule: event.target.value })}
          sx={{ minWidth: 180, flex: 1 }}
        >
          {rules.map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Data quality"
          value={filters.quality}
          onChange={(event) => onFilters({ ...filters, quality: event.target.value as TriageFilters["quality"] })}
          sx={{ minWidth: 200 }}
        >
          {qualityOptions.map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Freshness"
          value={filters.stale}
          onChange={(event) => onFilters({ ...filters, stale: event.target.value as TriageFilters["stale"] })}
          sx={{ minWidth: 160 }}
        >
          {staleOptions.map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Sort"
          value={sort}
          onChange={(event) => onSort(event.target.value as TriageSort)}
          sx={{ minWidth: 180 }}
        >
          {sortOptions.map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <Button
          size="small"
          disabled={filtersAreDefault(filters, sort)}
          onClick={() => {
            onFilters(defaultTriageFilters);
            onSort("priority");
          }}
          sx={{ alignSelf: "center" }}
        >
          Clear
        </Button>
        {onOpenBestNext && (
          <Button
            data-testid="triage-open-best-next"
            size="small"
            variant="contained"
            onClick={onOpenBestNext}
            disabled={openBestNextDisabled || files.length === 0}
          >
            Open best next
          </Button>
        )}
        {onAutoAdvanceEnabledChange && (
          <FormControlLabel
            control={(
              <Switch
                size="small"
                checked={autoAdvanceEnabled}
                onChange={(event) => onAutoAdvanceEnabledChange(event.target.checked)}
              />
            )}
            label="Auto-advance"
          />
        )}
      </Stack>
    </Stack>
  );
}
