import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, Card, CardContent, Chip, Divider, Stack, Typography, } from "@mui/material";
export function RecordingOverview({ session, }) {
    const channelCount = Object.keys(session.currentSample.channels).length;
    return (_jsxs(Stack, { spacing: 3, children: [_jsxs(Box, { children: [_jsx(Typography, { variant: "h5", children: session.recordingName }), _jsx(Chip, { label: session.executionState, color: "info", size: "small", sx: { mt: 1 } })] }), _jsx(Card, { variant: "outlined", children: _jsxs(CardContent, { children: [_jsx(Typography, { variant: "h6", gutterBottom: true, children: "Recording Overview" }), _jsx(Divider, { sx: { mb: 2 } }), _jsxs(Box, { sx: {
                                display: "grid",
                                gridTemplateColumns: {
                                    xs: "1fr",
                                    md: "repeat(3, 1fr)",
                                },
                                gap: 3,
                            }, children: [_jsxs(Box, { children: [_jsx(Typography, { color: "text.secondary", children: "Total Samples" }), _jsx(Typography, { variant: "h6", children: session.sampleCount.toLocaleString() })] }), _jsxs(Box, { children: [_jsx(Typography, { color: "text.secondary", children: "Current Sequence" }), _jsx(Typography, { variant: "h6", children: session.currentSample.sequence.toLocaleString() })] }), _jsxs(Box, { children: [_jsx(Typography, { color: "text.secondary", children: "Channels" }), _jsx(Typography, { variant: "h6", children: channelCount })] })] }), _jsxs(Typography, { sx: { mt: 3 }, children: ["Pause Reason: ", session.pauseReason] })] }) })] }));
}
