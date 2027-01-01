import { useDomainPresentation } from "../../presentation/DomainPresentationProvider";

import { useState } from "react";
import {
    Alert,
    Button,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    TextField,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { projectApi } from "./projectApi";
import type { ProjectSummary } from "./projectTypes";

interface Props {
    open: boolean;
    onClose: () => void;
    beforeChange?: () => Promise<boolean>;
    onCreated: (project: ProjectSummary) => void | Promise<void>;
}

export function CreateProjectDialog({
    open,
    onClose,
    onCreated,
    beforeChange,
}: Props) {
  const { domain, text: domainText } = useDomainPresentation();
    const [apiUwi, setApiUwi] = useState("");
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
            setError(domainText("Project name is required."));
            return;
        }

        setBusy(true);
        setError("");

        try {
            if (beforeChange && !await beforeChange()) return;
      const project = await projectApi.createProject({
                projectName: name.trim(),
                ...(domain === "frac" && apiUwi.trim() ? { apiUwi: apiUwi.trim() } : {}),
            });

            setName("");
            setApiUwi("");
            await onCreated(project);
            onClose();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : domainText("Unable to create project."),
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <ModalDialog open= { open } onClose = { close } fullWidth maxWidth = "sm" >
            <DialogTitle>{domainText("Create Project ")}</DialogTitle>
                < DialogContent >
                <Stack spacing={ 2 } sx = {{ pt: 1 }
}>
{ error && <Alert severity="error" > { error } </Alert>}
<TextField
            label={domainText("Project Name")}
value = { name }
onChange = {(e) => setName(e.target.value)}
disabled = { busy }
fullWidth
autoFocus
    />
    {domain === "frac" && <TextField label="API / UWI (optional)" value={apiUwi} onChange={e => setApiUwi(e.target.value)} disabled={busy} />}
    </Stack>
    </DialogContent>
    < DialogActions >
    <Button onClick={ close } disabled = { busy } > Cancel </Button>
        < Button
variant = "contained"
onClick = { submit }
disabled = { busy }
    >
{ busy? "Creating...": domainText("Create Project") }
    </Button>
    </DialogActions>
    </ModalDialog>
  );
}
