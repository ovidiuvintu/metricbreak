import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Box } from "@mui/material";
import { AppToolbar } from "./AppToolbar";
import { AppSidebar } from "./AppSidebar";
export function AppShell({ children, onToggleTheme, selected, onSelectSection, }) {
    const [mobileOpen, setMobileOpen] = useState(false);
    const handleSelectSection = (section) => {
        onSelectSection(section);
        setMobileOpen(false);
    };
    return (_jsxs(Box, { sx: {
            display: "flex",
            flexDirection: "column",
            width: "100%",
            height: "100dvh",
            overflow: "hidden",
            bgcolor: "background.default",
        }, children: [_jsx(AppToolbar, { onToggleTheme: onToggleTheme, onOpenSidebar: () => setMobileOpen(true) }), _jsxs(Box, { sx: {
                    display: "flex",
                    flex: 1,
                    minWidth: 0,
                    minHeight: 0,
                    overflow: "hidden",
                }, children: [_jsx(AppSidebar, { selected: selected, onSelect: handleSelectSection, mobileOpen: mobileOpen, onMobileClose: () => setMobileOpen(false) }), _jsx(Box, { component: "main", sx: {
                            display: "flex",
                            flexDirection: "column",
                            flex: 1,
                            minWidth: 0,
                            minHeight: 0,
                            px: { xs: 0.5, md: 1 },
                            py: 0.5,
                            overflow: "hidden",
                            bgcolor: "background.default",
                        }, children: children })] })] }));
}
