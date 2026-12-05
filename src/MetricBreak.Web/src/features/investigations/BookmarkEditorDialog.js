import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, } from "@mui/material";
export function BookmarkEditorDialog({ open, title, initialTitle = "", initialAnnotation = "", busy, onClose, onSave, }) {
    const [bookmarkTitle, setBookmarkTitle] = useState(initialTitle);
    const [annotation, setAnnotation] = useState(initialAnnotation);
    useEffect(() => {
        if (!open)
            return;
        setBookmarkTitle(initialTitle);
        setAnnotation(initialAnnotation);
    }, [open, initialTitle, initialAnnotation]);
    return (_jsxs(Dialog, { open: open, onClose: busy ? undefined : onClose, fullWidth: true, maxWidth: "xs", children: [_jsx(DialogTitle, { children: title }), _jsxs(DialogContent, { sx: { display: "flex", flexDirection: "column", gap: 2, pt: 1 }, children: [_jsx(TextField, { label: "Title", value: bookmarkTitle, onChange: (event) => setBookmarkTitle(event.target.value), autoFocus: true, disabled: busy }), _jsx(TextField, { label: "Annotation", value: annotation, onChange: (event) => setAnnotation(event.target.value), multiline: true, minRows: 3, disabled: busy })] }), _jsxs(DialogActions, { children: [_jsx(Button, { onClick: onClose, disabled: busy, children: "Cancel" }), _jsx(Button, { variant: "contained", disabled: busy, onClick: () => onSave(bookmarkTitle, annotation), children: "Save" })] })] }));
}
