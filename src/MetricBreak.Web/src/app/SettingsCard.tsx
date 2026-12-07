import type { ReactNode } from "react";
import { Card, CardContent, Stack, Typography } from "@mui/material";

interface SettingsCardProps {
  title: string;
  description?: string;
  danger?: boolean;
  children: ReactNode;
}

export function SettingsCard({ title, description, danger = false, children }: SettingsCardProps) {
  return (
    <Card variant="outlined" sx={{ height: "100%", ...(danger && { borderColor: "error.main" }) }}>
      <CardContent>
        <Stack spacing={1.5}>
          <Typography variant="subtitle1" color={danger ? "error" : undefined}>{title}</Typography>
          {description && <Typography variant="body2" color="text.secondary">{description}</Typography>}
          {children}
        </Stack>
      </CardContent>
    </Card>
  );
}
