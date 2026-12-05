import { jsx as _jsx } from "react/jsx-runtime";
import { InvestigationsHomePanel } from "./InvestigationsHomePanel";
export function InvestigationsResumeList({ onOpen, busy = false, limit = 6, }) {
    return (_jsx(InvestigationsHomePanel, { title: "Recent investigations", onOpen: onOpen, busy: busy, limit: limit }));
}
