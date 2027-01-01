import { useState } from "react";
import { Button, DialogActions, DialogTitle } from "@mui/material";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModalDialog } from "./ModalDialog";

describe("ModalDialog", () => {
  it("ignores outside clicks and preserves explicit cancel and Escape dismissal", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return <>
        <Button onClick={() => setOpen(true)}>Open</Button>
        <ModalDialog open={open} aria-label="Edit details" onClose={(event, reason) => {
          onClose(event, reason);
          setOpen(false);
        }}>
          <DialogTitle>Edit details</DialogTitle>
          <DialogActions><Button onClick={() => setOpen(false)}>Cancel</Button></DialogActions>
        </ModalDialog>
      </>;
    }
    render(<Harness />);
    const dialog = () => screen.getByRole("dialog", { name: "Edit details" });
    await user.click(dialog().closest(".MuiDialog-container")!);
    expect(dialog()).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledWith(expect.anything(), "escapeKeyDown");
    await user.click(await screen.findByRole("button", { name: "Open" }));
    expect(dialog()).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("preserves the caller's busy-state dismissal guard", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const dialog = (busy: boolean) => <ModalDialog open aria-label="Busy dialog" onClose={busy ? undefined : onClose}>
      <DialogTitle>Busy dialog</DialogTitle>
    </ModalDialog>;
    const { rerender } = render(dialog(true));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("dialog").closest(".MuiDialog-container")!);
    expect(onClose).not.toHaveBeenCalled();
    rerender(dialog(false));
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledWith(expect.anything(), "escapeKeyDown");
  });
});
