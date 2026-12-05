import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Alert, Button, Typography } from "@mui/material";
import { firstInvestigationProgress, } from "./firstInvestigation";
const copy = {
    breakpoint: {
        title: "Add a breakpoint",
        detail: "Choose Add breakpoint. Leave the type on Value comparison, pick Pressure, set the operator to >, and set the threshold to 150.",
    },
    hit: {
        title: "Find the hit",
        detail: "Choose Continue replay. Pressure stays at 100, then steps to 200, so the run stops on that sample.",
    },
    inspect: {
        title: "Inspect what changed",
        detail: "Choose What changed on the hit notice. Pressure goes from 100 to 200. Rate stays at 10.",
    },
    bookmark: {
        title: "Bookmark the evidence",
        detail: "In What changed, choose Bookmark what changed. That marks the sample before the step.",
    },
    save: {
        title: "Save the investigation",
        detail: "Choose Save investigation. Project can stay on No project, or you can file this investigation in an existing project or a new folder.",
    },
    done: {
        title: "Investigation saved",
        detail: "Reopen it from Investigations. The bookmark returns to the sample before the pressure step.",
    },
};
export function FirstInvestigationGuide({ step, onDismiss, }) {
    const progress = firstInvestigationProgress(step);
    const text = copy[step];
    return (_jsxs(Alert, { severity: step === "done" ? "success" : "info", sx: { flexShrink: 0, mb: 0.5 }, action: _jsx(Button, { color: "inherit", size: "small", onClick: onDismiss, children: "Dismiss" }), children: [_jsx(Typography, { variant: "body2", sx: { fontWeight: 700 }, children: progress ? `${progress}. ${text.title}` : text.title }), _jsx(Typography, { variant: "body2", children: text.detail })] }));
}
