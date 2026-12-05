import { jsx as _jsx } from "react/jsx-runtime";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TriageRulesEditor } from "./TriageRulesEditor";
function missingRule() {
    return {
        id: "rule-1",
        kind: "MissingData",
        channelName: "",
        operator: "GreaterThan",
        threshold: "",
        value: "",
        minimumSeconds: "5",
        sampleCount: "",
        durationSeconds: "",
    };
}
function frozenRule() {
    return {
        ...missingRule(),
        id: "rule-frozen",
        kind: "FrozenChannel",
        minimumSeconds: "30",
    };
}
describe("TriageRulesEditor missing-data channel", () => {
    it("lists scanned channels and can leave the channel blank", async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(_jsx(TriageRulesEditor, { rules: [missingRule()], channelNames: ["Slurry_Rate_bpm", "Treating_Pressure_psi"], onChange: onChange }));
        const channel = screen.getByRole("combobox", { name: "Channel (optional)" });
        const labelId = channel.getAttribute("aria-labelledby");
        expect(document.getElementById(labelId ?? "")).toHaveAttribute("data-shrink", "true");
        await user.click(channel);
        expect(screen.getByRole("option", { name: "Any timestamp gap" })).toBeInTheDocument();
        await user.click(screen.getByRole("option", { name: "Treating_Pressure_psi" }));
        expect(onChange).toHaveBeenCalledWith([
            expect.objectContaining({ channelName: "Treating_Pressure_psi" }),
        ]);
    });
});
describe("TriageRulesEditor channel condition", () => {
    it("lists scanned channels", async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(_jsx(TriageRulesEditor, { rules: [{ ...missingRule(), kind: "Condition", channelName: "Pressure" }], channelNames: ["Pressure", "Treating_Pressure_psi"], onChange: onChange }));
        await user.click(screen.getByRole("combobox", { name: "Channel" }));
        await user.click(screen.getByRole("option", { name: "Treating_Pressure_psi" }));
        expect(onChange).toHaveBeenCalledWith([
            expect.objectContaining({ kind: "Condition", channelName: "Treating_Pressure_psi" }),
        ]);
    });
});
describe("TriageRulesEditor frozen channel", () => {
    it("lists scanned channels", async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(_jsx(TriageRulesEditor, { rules: [frozenRule()], channelNames: ["Slurry_Rate_bpm", "Treating_Pressure_psi"], onChange: onChange }));
        await user.click(screen.getByRole("combobox", { name: "Channel" }));
        expect(screen.queryByRole("option", { name: "Any timestamp gap" })).not.toBeInTheDocument();
        await user.click(screen.getByRole("option", { name: "Treating_Pressure_psi" }));
        expect(onChange).toHaveBeenCalledWith([
            expect.objectContaining({ kind: "FrozenChannel", channelName: "Treating_Pressure_psi" }),
        ]);
    });
});
