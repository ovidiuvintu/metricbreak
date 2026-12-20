import { Box } from "@mui/material";

export function BreakpointChannelOptionLabel({
  name,
  color,
  range,
  hidden,
}: {
  name: string;
  color: string;
  range?: string | null;
  hidden?: boolean;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, width: "100%" }}>
      <Box
        aria-hidden
        sx={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          flexShrink: 0,
          bgcolor: color,
        }}
      />
      <Box component="span" sx={{ minWidth: 0, flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>
        {name}
      </Box>
      {hidden && (
        <Box component="span" sx={{ fontSize: "0.75rem", color: "text.secondary", flexShrink: 0 }}>
          Not on chart
        </Box>
      )}
      {range && (
        <Box
          component="span"
          sx={{
            flexShrink: 0,
            color: "text.secondary",
            fontSize: "0.75rem",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {range}
        </Box>
      )}
    </Box>
  );
}
