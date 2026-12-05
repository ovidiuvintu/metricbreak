import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, } from "@mui/material";
import { projectApi } from "./projectApi";
export function OpenProjectDialog({ open, onClose, onOpened, }) {
    const [rootPath, setRootPath] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    function close() {
        if (busy)
            return;
        setError("");
        onClose();
    }
    async function submit() {
        if (!rootPath.trim()) {
            setError("Enter an existing project directory.");
            return;
        }
        setBusy(true);
        setError("");
        try {
            const project = await projectApi.openProject({ rootPath: rootPath.trim() });
            setRootPath("");
            await onOpened(project);
            onClose();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to open project.");
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs(Dialog, { open: open, onClose: close, fullWidth: true, maxWidth: "sm", children: [_jsx(DialogTitle, { children: "Open Existing Project" }), _jsx(DialogContent, { children: _jsxs(Stack, { spacing: 2, sx: { pt: 1 }, children: [error && _jsx(Alert, { severity: "error", children: error }), _jsx(TextField, { label: "Project Root Directory", placeholder: "C:\\MetricBreak\\Projects\\MyProject", value: rootPath, onChange: (e) => setRootPath(e.target.value), helperText: "Enter the existing project directory on the API host.", disabled: busy, fullWidth: true, autoFocus: true })] }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: close, disabled: busy, children: "Cancel" }), _jsx(Button, { variant: "contained", onClick: submit, disabled: busy, children: busy ? "Opening..." : "Open Project" })] })] }));
}
