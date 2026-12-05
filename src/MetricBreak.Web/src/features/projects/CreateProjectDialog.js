import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, } from "@mui/material";
import { projectApi } from "./projectApi";
export function CreateProjectDialog({ open, onClose, onCreated, }) {
    const [name, setName] = useState("");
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
        if (!name.trim() || !rootPath.trim()) {
            setError("Project name and root path are required.");
            return;
        }
        setBusy(true);
        setError("");
        try {
            const project = await projectApi.createProject({
                projectName: name.trim(),
                rootPath: rootPath.trim(),
            });
            setName("");
            setRootPath("");
            await onCreated(project);
            onClose();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to create project.");
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs(Dialog, { open: open, onClose: close, fullWidth: true, maxWidth: "sm", children: [_jsx(DialogTitle, { children: "Create Project " }), _jsx(DialogContent, { children: _jsxs(Stack, { spacing: 2, sx: { pt: 1 }, children: [error && _jsxs(Alert, { severity: "error", children: [" ", error, " "] }), _jsx(TextField, { label: "Project Name", value: name, onChange: (e) => setName(e.target.value), disabled: busy, fullWidth: true, autoFocus: true }), _jsx(TextField, { label: "Root Directory", placeholder: "C:MetricBreakProjectsMyProject", value: rootPath, onChange: (e) => setRootPath(e.target.value), helperText: "Path on the machine running the MetricBreak API.", disabled: busy, fullWidth: true })] }) }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: close, disabled: busy, children: " Cancel " }), _jsx(Button, { variant: "contained", onClick: submit, disabled: busy, children: busy ? "Creating..." : "Create Project" })] })] }));
}
