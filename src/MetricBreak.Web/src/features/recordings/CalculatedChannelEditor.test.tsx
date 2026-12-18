import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CalculatedChannelEditor } from "./CalculatedChannelEditor";
import { calculationTemplates, describeCalculation } from "./calculatedChannels";

describe("calculated channel setup", () => {
  it("requires explicit input mapping and unit confirmation for hydraulic horsepower", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<CalculatedChannelEditor columns={["Pressure", "Rate"]} definitions={[]} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Add calculated channels/ }));
    await user.click(screen.getByRole("combobox", { name: "Calculation template" }));
    await user.click(screen.getByRole("option", { name: "Frac: Hydraulic horsepower" }));
    await user.click(screen.getByRole("combobox", { name: "Treating pressure (psi)" }));
    await user.click(screen.getByRole("option", { name: "Pressure" }));
    await user.click(screen.getByRole("combobox", { name: "Slurry rate (bbl/min)" }));
    await user.click(screen.getByRole("option", { name: "Rate" }));
    expect(screen.getByRole("button", { name: "Add calculation" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /confirmed the mapped channels/ }));
    await user.click(screen.getByRole("button", { name: "Add calculation" }));
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ name: "Hydraulic horsepower",
      operation: "Multiply", leftChannel: "Pressure", rightChannel: "Rate", scale: 1 / 40.8 })]);
  });

  it("displays and removes a configured formula", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const d = { ...calculationTemplates[0].definition, leftChannel: "Pressure", rightChannel: "Rate" };
    render(<CalculatedChannelEditor columns={["Pressure", "Rate"]} definitions={[d]} onChange={onChange} />);
    expect(screen.getByText(describeCalculation(d))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
