import { Dialog, type DialogProps } from "@mui/material";

/**
 * MetricBreak dialogs are explicit-dismissal modals. An outside click must
 * never discard in-progress work. Preserve the caller's Escape, busy-state,
 * focus and explicit button behavior; menus and popovers are not affected.
 */
export function ModalDialog({ onClose, ...props }: DialogProps) {
  return <Dialog {...props} onClose={onClose ? (event, reason) => {
    if (reason !== "backdropClick") onClose(event, reason);
  } : undefined} />;
}
