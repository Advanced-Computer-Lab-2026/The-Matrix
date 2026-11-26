import React from "react";
import {
  Box, Checkbox, FormControlLabel, Stack, Typography,
} from "@mui/material";
import { Notice } from "./components.jsx";

export {
  Badge as OfferingStatus, ErrorBox as OfferingError, Field as OfferingField,
  Modal as OfferingDialog, Select as OfferingSelect, Table as OfferingTable,
} from "./components.jsx";

export function OfferingNotice({ children, severity }) {
  return <Notice kind={severity}>{children}</Notice>;
}

export function OfferingChoices({ label, options, value, onChange }) {
  return (
    <Box component="fieldset" className="offering-choices">
      <Typography component="legend" variant="subtitle2">{label}</Typography>
      <Stack direction="row" className="offering-choice-options">
        {options.map(option => {
          const key = typeof option === "string" ? option : option.value;
          return <FormControlLabel key={key} data-selected={value.includes(key)} label={typeof option === "string" ? option : option.label}
            control={<Checkbox size="small" checked={value.includes(key)}
              onChange={e => onChange(e.target.checked ? [...value, key] : value.filter(item => item !== key))} />} />;
        })}
      </Stack>
    </Box>
  );
}
