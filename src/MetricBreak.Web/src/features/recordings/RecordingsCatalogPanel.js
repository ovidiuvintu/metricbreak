import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, List, ListItemButton, ListItemText, Stack, Typography, } from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { recordingCatalogApi } from "./recordingCatalogApi";
export function RecordingsCatalogPanel({ onImport, onTrySample, onOpened, busy = false, }) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [openingId, setOpeningId] = useState(null);
    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const response = await recordingCatalogApi.list();
            setItems(response.recordings);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load recordings.");
        }
        finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => {
        void load();
    }, [load]);
    const handleOpen = async (recordingId) => {
        setOpeningId(recordingId);
        setError(null);
        try {
            const response = await recordingCatalogApi.open(recordingId);
            onOpened(response);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : "Unable to open recording.");
        }
        finally {
            setOpeningId(null);
        }
    };
    return (_jsxs(Stack, { spacing: 2, sx: { maxWidth: 640, p: 2 }, children: [_jsx(Typography, { variant: "h6", children: "Recordings" }), _jsx(Typography, { variant: "body2", color: "text.secondary", children: "Imported recordings are stored locally. Open one to debug or import a new CSV." }), _jsxs(Stack, { direction: "row", spacing: 1, useFlexGap: true, sx: { flexWrap: "wrap" }, children: [onTrySample && (_jsx(Button, { variant: "contained", onClick: onTrySample, disabled: busy, children: "Try the sample" })), _jsx(Button, { variant: onTrySample ? "outlined" : "contained", startIcon: _jsx(UploadFileIcon, {}), onClick: onImport, disabled: busy, children: "Import recording" })] }), error && _jsx(Alert, { severity: "error", children: error }), loading ? (_jsx(Box, { sx: { display: "flex", justifyContent: "center", py: 3 }, children: _jsx(CircularProgress, { size: 28 }) })) : items.length === 0 ? (_jsx(Typography, { variant: "body2", color: "text.secondary", children: "No recordings in the catalog yet. Import a CSV to get started." })) : (_jsx(List, { disablePadding: true, children: items.map((item) => (_jsxs(ListItemButton, { disabled: busy || openingId !== null, onClick: () => void handleOpen(item.recordingId), children: [_jsx(ListItemText, { primary: item.name, secondary: `${item.sampleCount.toLocaleString()} samples · ${item.sourceName}` }), openingId === item.recordingId && (_jsx(CircularProgress, { size: 20, sx: { ml: 1 } }))] }, item.recordingId))) }))] }));
}
