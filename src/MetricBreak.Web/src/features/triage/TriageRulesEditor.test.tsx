import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TriageRulesEditor } from "./TriageRulesEditor";
import type { TriageRuleDraft } from "./triageRules";

function missingRule(): TriageRuleDraft {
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

function frozenRule(): TriageRuleDraft {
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

    render(
      <TriageRulesEditor
        rules={[missingRule()]}
        channelNames={["Slurry_Rate_bpm", "Treating_Pressure_psi"]}
        onChange={onChange}
      />,
    );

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

    render(
      <TriageRulesEditor
        rules={[{ ...missingRule(), kind: "Condition", channelName: "Pressure" }]}
        channelNames={["Pressure", "Treating_Pressure_psi"]}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Channel" }));
    await user.click(screen.getByRole("option", { name: "Treating_Pressure_psi" }));

    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ kind: "Condition", channelName: "Treating_Pressure_psi" }),
    ]);
  });

  it("uses the frozen-signal label for the flatline condition", async () => {
    const user = userEvent.setup();
    render(
      <TriageRulesEditor
        rules={[{ ...missingRule(), kind: "Condition", channelName: "Pressure" }]}
        channelNames={["Pressure"]}
        onChange={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Condition Mode" }));
    expect(screen.getByRole("option", { name: "Frozen signal" })).toBeInTheDocument();
  });
});

describe("TriageRulesEditor channel dropdown", () => {
  it("stays a dropdown before any file has been scanned", () => {
    render(
      <TriageRulesEditor
        rules={[{ ...missingRule(), kind: "Condition", channelName: "" }]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Channel" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Channel" })).not.toBeInTheDocument();
  });

  it("lists channels for a required-channel rule", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <TriageRulesEditor
        rules={[{ ...missingRule(), kind: "RequiredChannel", channelName: "" }]}
        channelNames={["Pressure"]}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Channel" }));
    await user.click(screen.getByRole("option", { name: "Pressure" }));

    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ kind: "RequiredChannel", channelName: "Pressure" }),
    ]);
  });
});

describe("TriageRulesEditor rule summaries", () => {
  it("expands only the selected rule and preserves its fields", async () => {
    const user = userEvent.setup();
    render(
      <TriageRulesEditor
        rules={[missingRule(), frozenRule()]}
        channelNames={["Pressure"]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Collapse rule 2: Frozen channel · 30s" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("textbox", { name: "Longer than (seconds)" })).toHaveValue("30");
    await user.click(screen.getByRole("button", { name: "Edit rule 1: Missing data · 5s" }));
    expect(screen.getByRole("button", { name: "Edit rule 2: Frozen channel · 30s" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("textbox", { name: "Longer than (seconds)" })).toHaveValue("5");
  });
});

describe("TriageRulesEditor frozen channel", () => {
  it("lists scanned channels", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <TriageRulesEditor
        rules={[frozenRule()]}
        channelNames={["Slurry_Rate_bpm", "Treating_Pressure_psi"]}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Channel" }));
    expect(screen.queryByRole("option", { name: "Any timestamp gap" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Treating_Pressure_psi" }));

    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ kind: "FrozenChannel", channelName: "Treating_Pressure_psi" }),
    ]);
  });
});
