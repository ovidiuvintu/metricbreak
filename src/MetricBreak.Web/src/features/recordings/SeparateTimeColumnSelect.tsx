import { FormControl, InputLabel, MenuItem, Select } from "@mui/material";
import type { MappingColumn } from "./channelMappings";

interface Props {
  id: string;
  columns: MappingColumn[];
  dateColumn: number | "";
  timeColumn: number | "";
  disabled?: boolean;
  onChange: (column: number | "") => void;
}

/** The same optional second clock column in both CSV import workflows. */
export function SeparateTimeColumnSelect({ id, columns, dateColumn, timeColumn, disabled, onChange }: Props) {
  if (columns.length < 3) return null;
  return (
    <FormControl size="small" fullWidth disabled={disabled}>
      <InputLabel id={id} shrink>Time column (optional)</InputLabel>
      <Select<number | "">
        labelId={id}
        label="Time column (optional)"
        value={timeColumn}
        displayEmpty
        onChange={event => onChange(event.target.value === "" ? "" : Number(event.target.value))}
      >
        <MenuItem value="">No separate time column</MenuItem>
        {columns.filter(column => column.index !== dateColumn).map(column => (
          <MenuItem key={column.index} value={column.index}>{column.name}</MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
