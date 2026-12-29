import type { Page } from "@playwright/test";

export function openAdvancedSample(
  page: Page,
  kind: "stage-forensics" | "frac-treatment",
): Promise<{ projectId: string; investigationId: string; projectName: string }>;
