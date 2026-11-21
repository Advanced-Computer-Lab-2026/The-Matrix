import React, { useEffect, useId, useRef, useState } from "react";
import {
  Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, Stack, Typography,
} from "@mui/material";
import { ActionIconButton, ErrorBox, Notice } from "./components.jsx";

export {
  Badge as OfferingStatus, ErrorBox as OfferingError, Field as OfferingField,
  Select as OfferingSelect, Table as OfferingTable,
} from "./components.jsx";

export function OfferingNotice({ children, severity }) {
  return <Notice kind={severity}>{children}</Notice>;
}

export function OfferingChoices({ label, options, value, onChange }) {
  return (
    <Box component="fieldset" sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}>
      <Typography component="legend" variant="subtitle2">{label}</Typography>
      <Stack direction="row" flexWrap="wrap">
        {options.map(option => {
          const key = typeof option === "string" ? option : option.value;
          return <FormControlLabel key={key} label={typeof option === "string" ? option : option.label}
            control={<Checkbox size="small" checked={value.includes(key)}
              onChange={e => onChange(e.target.checked ? [...value, key] : value.filter(item => item !== key))} />} />;
        })}
      </Stack>
    </Box>
  );
}

export function OfferingDialog({ title, onClose, wide, children, busy = false }) {
  const titleId = useId();
  return (
    <Dialog open fullWidth maxWidth={wide ? "lg" : "sm"} aria-labelledby={titleId}
      onClose={busy ? undefined : onClose} disableEscapeKeyDown={busy}
      slotProps={{ paper: { sx: { m: { xs: 1, sm: 3 }, width: { xs: "calc(100% - 16px)", sm: "calc(100% - 48px)" } } } }}>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent dividers>{children}</DialogContent>
      <DialogActions><Button type="button" disabled={busy} onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

export function OfferingConfirm({ title, text, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const titleId = useId();
  const descriptionId = useId();
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open fullWidth maxWidth="sm" aria-labelledby={titleId} aria-describedby={descriptionId}
      onClose={busy ? undefined : onClose} disableEscapeKeyDown={busy}>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <Typography id={descriptionId}>{text}</Typography>
        <ErrorBox error={error} />
      </DialogContent>
      <DialogActions>
        <Button autoFocus disabled={busy} onClick={onClose}>Cancel</Button>
        <ActionIconButton icon="delete" label={busy ? "Deleting…" : "Yes, delete"}
          variant="contained" color="error" loading={busy} onClick={confirm} />
      </DialogActions>
    </Dialog>
  );
}

export function OfferingEditorSurface({ title, inline, onClose, busy, children }) {
  const titleId = useId();
  const heading = useRef(null);
  useEffect(() => {
    if (inline) heading.current?.focus();
  }, [inline]);
  if (!inline) {
    return (
      <Dialog open fullWidth maxWidth="md" aria-labelledby={titleId}
        onClose={busy ? undefined : onClose} disableEscapeKeyDown={busy}>
        <DialogTitle id={titleId}>{title}</DialogTitle>
        <DialogContent dividers>{children}</DialogContent>
      </Dialog>
    );
  }
  return (
    <Box component="section" className="offering-editor-section" aria-labelledby={titleId}
      sx={{ py: 3, "& fieldset + fieldset": { mt: 1 }, "& .form-grid": { my: 2 } }}>
      <Typography ref={heading} tabIndex={-1} id={titleId} component="h2" variant="h5">{title}</Typography>
      {children}
    </Box>
  );
}
