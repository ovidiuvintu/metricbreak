import { useEffect, useState } from "react";
import {
    Button,
    DialogActions,
    DialogContent,
    DialogTitle,
    TextField,
    Typography,
} from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";

interface BookmarkEditorDialogProps {
    open: boolean;
    title: string;
    sampleLabel?: string;
    initialTitle?: string;
    initialAnnotation?: string;
    busy: boolean;
    onClose: () => void;
    onSave: (title: string, annotation: string) => void;
}

export function BookmarkEditorDialog({
    open,
    title,
    sampleLabel,
    initialTitle = "",
    initialAnnotation = "",
    busy,
    onClose,
    onSave,
}: BookmarkEditorDialogProps) {
    const [bookmarkTitle, setBookmarkTitle] = useState(initialTitle);
    const [annotation, setAnnotation] = useState(initialAnnotation);
    const titleTooLong = bookmarkTitle.trim().length > 200;
    const annotationTooLong = annotation.trim().length > 10_000;

    useEffect(() => {
        if (!open) return;
        setBookmarkTitle(initialTitle);
        setAnnotation(initialAnnotation);
    }, [open, initialTitle, initialAnnotation]);

    return (
        <ModalDialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
            <DialogTitle>{title}</DialogTitle>
            <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
                {sampleLabel && <Typography variant="body2">{sampleLabel}</Typography>}
                <TextField
                    label="Title"
                    value={bookmarkTitle}
                    onChange={(event) => setBookmarkTitle(event.target.value)}
                    error={titleTooLong}
                    helperText={titleTooLong ? "Use at most 200 characters." : undefined}
                    autoFocus
                    disabled={busy}
                />
                <TextField
                    label="Annotation"
                    value={annotation}
                    onChange={(event) => setAnnotation(event.target.value)}
                    error={annotationTooLong}
                    helperText={annotationTooLong ? "Use at most 10,000 characters." : undefined}
                    multiline
                    minRows={3}
                    disabled={busy}
                />
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>Cancel</Button>
                <Button
                    variant="contained"
                    disabled={busy || titleTooLong || annotationTooLong}
                    onClick={() => onSave(bookmarkTitle, annotation)}
                >
                    Save
                </Button>
            </DialogActions>
        </ModalDialog>
    );
}