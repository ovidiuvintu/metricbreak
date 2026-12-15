import { Alert, Button, Typography } from "@mui/material";

import {
  firstInvestigationProgress,
  type FirstInvestigationStep,
} from "./firstInvestigation";

const copy: Record<FirstInvestigationStep, { title: string; detail: string }> = {
  breakpoint: {
    title: "Add a breakpoint",
    detail: "Choose Add breakpoint. Select Slurry rate and set it to stop below 50 barrels per minute.",
  },
  hit: {
    title: "Find the hit",
    detail: "A pump trips during this simulated fracturing stage. Choose Find next hit to stop when slurry rate falls below 50 barrels per minute.",
  },
  bookmark: {
    title: "Bookmark the evidence",
    detail: "Step backward to see the pump count fall from four to three before the rate crosses the threshold. Choose Bookmark hit to preserve the low-rate sample.",
  },
  save: {
    title: "Save the investigation",
    detail: "Save your changes to the investigation in its project.",
  },
  done: {
    title: "Investigation saved",
    detail: "Reopen it from Investigations. The bookmark returns to the sample where the run stopped.",
  },
};

export function FirstInvestigationGuide({
  step,
  onDismiss,
  onSave,
}: {
  step: FirstInvestigationStep;
  onDismiss: () => void;
  onSave?: () => void;
}) {
  const progress = firstInvestigationProgress(step);
  const text = copy[step];
  return (
    <Alert
      severity={step === "done" ? "success" : "info"}
      sx={{ flexShrink: 0, mb: 0.5 }}
      action={
        <>
          {step === "save" && onSave && (
            <Button color="inherit" size="small" onClick={onSave}>
              Save investigation
            </Button>
          )}
          <Button color="inherit" size="small" onClick={onDismiss}>
            Dismiss
          </Button>
        </>
      }
    >
      <Typography variant="body2" sx={{ fontWeight: 700 }}>
        {progress ? `${progress}. ${text.title}` : text.title}
      </Typography>
      <Typography variant="body2">{text.detail}</Typography>
    </Alert>
  );
}
