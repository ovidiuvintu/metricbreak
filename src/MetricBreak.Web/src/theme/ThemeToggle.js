import { jsx as _jsx } from "react/jsx-runtime";
import { IconButton, Tooltip } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
export function ThemeToggle({ onToggle }) {
    const theme = useTheme();
    const isDark = theme.palette.mode === "dark";
    return (_jsx(Tooltip, { title: isDark ? "Light mode" : "Dark mode", children: _jsx(IconButton, { onClick: onToggle, color: "primary", "aria-label": isDark ? "Switch to light mode" : "Switch to dark mode", children: isDark ? (_jsx(LightModeOutlinedIcon, {})) : (_jsx(DarkModeOutlinedIcon, {})) }) }));
}
