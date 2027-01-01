import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TriageRulesEditor } from "./TriageRulesEditor";
import { createDefaultTriageRules, type TriageRuleDraft } from "./triageRules";
import { createRuleLibrary } from "./triageRuleLibrary";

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

describe("TriageRulesEditor enable switches", () => {
  it("toggles collapsed rules independently, commits immediately, and preserves fields", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    function Harness() {
      const [rules, setRules] = useState([missingRule(), frozenRule()]);
      return <TriageRulesEditor rules={rules} onChange={setRules} onCommit={onCommit} />;
    }
    render(<Harness />);
    const first = screen.getByRole("switch", { name: /Enable rule 1:/ });
    const second = screen.getByRole("switch", { name: /Enable rule 2:/ });
    expect(first).toBeChecked();
    expect(second).toBeChecked();
    await user.click(first);
    expect(first).not.toBeChecked();
    expect(second).toBeChecked();
    expect(onCommit).toHaveBeenLastCalledWith([{ ...missingRule(), enabled: false }, frozenRule()]);
    expect(screen.getByText("Rules · 1/2 enabled")).toBeInTheDocument();
    await user.click(first);
    expect(first).toBeChecked();
    expect(onCommit).toHaveBeenLastCalledWith([{ ...missingRule(), enabled: true }, frozenRule()]);
  });

  it("locks the switches while a scan is running", () => {
    render(<TriageRulesEditor rules={[missingRule()]} disabled onChange={vi.fn()} />);
    expect(screen.getByRole("switch", { name: /Enable rule 1:/ })).toBeDisabled();
  });
});

describe("TriageRulesEditor library", () => {
  it("adds, removes, and re-adds a single rule without closing the library", async () => {
    const user = userEvent.setup();
    const original = [missingRule()];
    const onCommit = vi.fn();
    const template = createRuleLibrary(false)[0].rules.find(rule => rule.id === "library-timestamp-gap")!;
    function Harness() {
      const [rules, setRules] = useState(original);
      return <TriageRulesEditor rules={rules} onChange={setRules} onCommit={onCommit} />;
    }
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    await user.click(screen.getByRole("button", { name: "Add Timestamp gap from Data quality" }));
    expect(onCommit).toHaveBeenLastCalledWith([...original, template]);
    await user.click(screen.getByRole("button", { name: "Remove Timestamp gap from Data quality" }));
    expect(onCommit).toHaveBeenLastCalledWith(original);
    expect(screen.getByRole("dialog", { name: "Rule library" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add Timestamp gap from Data quality" }));
    expect(onCommit).toHaveBeenLastCalledWith([...original, template]);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("Rules · 2/2 enabled")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    expect(screen.getByRole("button", { name: "Remove Timestamp gap from Data quality" })).toBeEnabled();
  });

  it("undoes only rules added by a profile, preserving shared defaults and unrelated rules", async () => {
    const user = userEvent.setup();
    const original = [{ ...createDefaultTriageRules()[0], sampleCount: "3", enabled: false }, missingRule()];
    const onCommit = vi.fn();
    function Harness() {
      const [rules, setRules] = useState(original);
      return <TriageRulesEditor rules={rules} onChange={setRules} onCommit={onCommit} includeFracProfiles />;
    }
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    await user.click(screen.getByRole("tab", { name: "Demonstration profiles" }));
    await user.click(screen.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" }));
    const undo = screen.getByRole("button", { name: "Undo adding Falcon 61H — Demonstration QA/QC profile" });
    expect(undo).toHaveTextContent("Undo add (11)");
    // Remove one of the batch rules via a different category and re-add it
    // explicitly. Undo must not remove this later, independent addition.
    await user.click(screen.getByRole("tab", { name: "Data quality" }));
    await user.click(screen.getByRole("button", { name: "Remove Frozen telemetry row from Data quality" }));
    await user.click(screen.getByRole("button", { name: "Add Frozen telemetry row from Data quality" }));
    const row = createRuleLibrary(false)[0].rules.find(rule => rule.id === "library-frozen-row-30s")!;
    await user.click(screen.getByRole("tab", { name: "Demonstration profiles" }));
    expect(screen.getByRole("button", { name: "Undo adding Falcon 61H — Demonstration QA/QC profile" })).toHaveTextContent("Undo add (10)");
    await user.click(screen.getByRole("button", { name: "Undo adding Falcon 61H — Demonstration QA/QC profile" }));
    expect(onCommit).toHaveBeenLastCalledWith([...original, row]);
    expect(screen.queryByRole("button", { name: "Undo adding Falcon 61H — Demonstration QA/QC profile" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove Missing rows from Falcon 61H — Demonstration QA/QC" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("Rules · 2/3 enabled")).toBeInTheDocument();
  }, 15_000);

  it("allows removing a library rule at the enabled-rule limit", async () => {
    const user = userEvent.setup();
    const original = [createDefaultTriageRules()[0], ...Array.from({ length: 19 }, (_, i) => ({ ...missingRule(), id: `custom-${i}` }))];
    function Harness() {
      const [rules, setRules] = useState(original);
      return <TriageRulesEditor rules={rules} onChange={setRules} />;
    }
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    expect(screen.getByRole("button", { name: "Add Timestamp gap from Data quality" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove Missing rows from Data quality" }));
    expect(screen.getByRole("button", { name: "Add Timestamp gap from Data quality" })).toBeEnabled();
  });

  it("adds the Falcon demo once, retains default switches, and resets an edited named rule", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [rules, setRules] = useState<TriageRuleDraft[]>([
        { ...missingRule(), id: "default-missing-rows", kind: "MissingRows", sampleCount: "1", enabled: false },
      ]);
      return <TriageRulesEditor rules={rules} onChange={setRules} includeFracProfiles />;
    }
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    await user.click(screen.getByRole("tab", { name: "Demonstration profiles" }));
    const add = screen.getByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" });
    await user.click(add);
    expect(add).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("Rules · 11/12 enabled")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Enable rule 1:/ })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: /Edit rule 3: Pump interruption/ }));
    const name = screen.getByRole("textbox", { name: "Rule name (optional)" });
    await user.clear(name);
    await user.type(name, "My pump rule");
    expect(name).toHaveValue("My pump rule");
    await user.click(screen.getByRole("button", { name: "Reset to built-in settings" }));
    expect(name).toHaveValue("Pump interruption");
  }, 15_000);
});

describe("TriageRulesEditor user-defined profiles", () => {
  afterEach(() => localStorage.removeItem("metricbreak-user-rule-profiles"));

  it("separates field and training categories, saving and loading exact rules only after confirmation", async () => {
    const user = userEvent.setup();
    const original = [missingRule(), { ...frozenRule(), enabled: false }];
    const sourceChange = vi.fn();
    const source = render(<TriageRulesEditor rules={original} onChange={sourceChange} includeFracProfiles />);
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual([
      "Data quality", "Hydraulic fracturing", "User-defined profiles", "Demonstration profiles",
    ]);
    expect(screen.queryByRole("button", { name: "Add Falcon 61H — Demonstration QA/QC profile" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Hydraulic fracturing" }));
    expect(screen.getByRole("button", { name: "Add Hydraulic fracturing QA/QC profile" })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Demonstration profiles" }));
    expect(screen.getByText(/Synthetic training and regression profiles only/)).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "User-defined profiles" }));
    await user.type(screen.getByRole("textbox", { name: "Profile name" }), "Operator A");
    await user.click(screen.getByRole("button", { name: "Save current rules" }));
    expect(screen.getByText("Saved Operator A.")).toBeVisible();
    expect(sourceChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Done" }));
    source.unmount();

    // A different well/editor can reuse the local snapshot without changing it.
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<TriageRulesEditor rules={[]} onChange={onChange} onCommit={onCommit} />);
    await user.click(screen.getByRole("button", { name: "Rule library" }));
    expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Data quality", "User-defined profiles"]);
    await user.click(screen.getByRole("tab", { name: "User-defined profiles" }));
    const load = screen.getByRole("button", { name: "Load Operator A profile" });
    await user.click(load);
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(load);
    await user.click(screen.getByRole("button", { name: "Replace rules" }));
    expect(onChange).toHaveBeenCalledWith(original);
    expect(onCommit).toHaveBeenCalledWith(original);
    expect(onChange.mock.calls[0][0]).not.toBe(original);

    await user.click(screen.getByRole("button", { name: "Rule library" }));
    await user.click(screen.getByRole("tab", { name: "User-defined profiles" }));
    await user.click(screen.getByRole("button", { name: "Delete Operator A profile" }));
    expect(screen.getByRole("button", { name: "Load Operator A profile" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(screen.getByText("No user-defined profiles saved.")).toBeVisible();
    expect(onChange).toHaveBeenCalledTimes(1);
  }, 20_000);
});
