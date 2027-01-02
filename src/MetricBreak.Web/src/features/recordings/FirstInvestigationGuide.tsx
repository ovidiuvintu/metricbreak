import { useDomainText } from "../../presentation/DomainPresentationProvider";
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
    detail: "Open Timeline and choose Pump trips to jump to the drop from four pumps to three. Choose Bookmark hit to preserve the low-rate sample.",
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
  standalone = false,
  onStepThrough,
}: {
  step: FirstInvestigationStep;
  onDismiss: () => void;
  onSave?: () => void;
  standalone?: boolean;
  onStepThrough?: () => void;
}) {
  const domainText = useDomainText();
  const progress = firstInvestigationProgress(step);
  const text = copy[step];
  return (
    <Alert
      severity={step === "done" ? "success" : "info"}
      sx={{ flexShrink: 0, mb: 0.5 }}
      action={
        <>
          {onStepThrough && (step === "breakpoint" || step === "hit") && (
            <Button color="inherit" size="small" onClick={onStepThrough}>Step through</Button>
          )}
          {step === "save" && onSave && (
            <Button color="inherit" size="small" onClick={onSave}>
              {standalone ? "Save your findings" : "Save investigation"}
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
      <Typography variant="body2">{step === "save" ? (standalone ? "Save this investigation on its own. Assign the treatment to a well whenever you are ready." : domainText(text.detail)) : onStepThrough && (step === "breakpoint" || step === "hit") ? "Inspect the sample treatment, then choose Step through to investigate the planted pump trip." : text.detail}</Typography>
    </Alert>
  );
}
