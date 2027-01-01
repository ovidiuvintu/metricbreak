import { useState } from "react";
import { Button, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import type { TreatmentMetadataRecord } from "./recordingCatalogApi";

export function TreatmentIdentityIndicator({ metadata }: { metadata: TreatmentMetadataRecord }) {
  const [open, setOpen] = useState(false);
  const status = metadata.identityStatus ?? "Unverified";
  const label = status === "PartiallyVerified" ? "Partially verified" : status;
  const color = status === "Verified" ? "success" : status === "Conflict" ? "error" :
    status === "Unverified" ? "inherit" : "warning";
  return <>
    <Button size="small" color={color} onClick={() => setOpen(true)}>{label}</Button>
    <ModalDialog open={open} onClose={() => setOpen(false)}>
      <DialogTitle>Treatment identity — {label}</DialogTitle>
      <DialogContent>
        <Typography>Detected well: {metadata.detectedWellName || "Not detected"}</Typography>
        <Typography>Detected API/UWI: {metadata.detectedApiUwi || "Not detected"}</Typography>
        <Typography>Confirmed well: {metadata.wellName || "Not supplied"}</Typography>
        <Typography>Confirmed API/UWI: {metadata.apiUwi || "Not supplied"}</Typography>
        <Typography>Detection source: {metadata.detectionSource}</Typography>
        <Typography>Override reason: {metadata.overrideReason || "None"}</Typography>
        <Typography>Reviewed: {metadata.confirmedAtUtc}</Typography>
      </DialogContent>
      <DialogActions><Button onClick={() => setOpen(false)}>Close</Button></DialogActions>
    </ModalDialog>
  </>;
}
