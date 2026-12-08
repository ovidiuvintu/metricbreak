
import { useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    TextField,
} from "@mui/material";
import { projectApi } from "./projectApi";
import type { ProjectSummary } from "./projectTypes";

interface Props {
    open: boolean;
    onClose: () => void;
    onCreated: (project: ProjectSummary) => void | Promise<void>;
}

export function CreateProjectDialog({
    open,
    onClose,
    onCreated,
}: Props) {
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    function close() {
        if (busy) return;
        setError("");
        onClose();
    }

    async function submit() {
        if (!name.trim()) {
            setError("Project name is required.");
            return;
        }

        setBusy(true);
        setError("");

        try {
            const project = await projectApi.createProject({
                projectName: name.trim(),
            });

            setName("");
            await onCreated(project);
            onClose();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Unable to create project.",
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <Dialog open= { open } onClose = { close } fullWidth maxWidth = "sm" >
            <DialogTitle>Create Project </DialogTitle>
                < DialogContent >
                <Stack spacing={ 2 } sx = {{ pt: 1 }
}>
{ error && <Alert severity="error" > { error } </Alert>}
<TextField
            label="Project Name"
value = { name }
onChange = {(e) => setName(e.target.value)}
disabled = { busy }
fullWidth
autoFocus
    />
    </Stack>
    </DialogContent>
    < DialogActions >
    <Button onClick={ close } disabled = { busy } > Cancel </Button>
        < Button
variant = "contained"
onClick = { submit }
disabled = { busy }
    >
{ busy? "Creating...": "Create Project" }
    </Button>
    </DialogActions>
    </Dialog>
  );
}
