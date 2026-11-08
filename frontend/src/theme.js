import { createTheme } from "@mui/material/styles";

export const universityTheme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: "#152641", dark: "#233750", light: "#e8edf5", contrastText: "#ffffff" },
    background: { default: "#f6f3ed", paper: "#fffdfa" },
    text: { primary: "#26343e", secondary: "#53616a" },
    divider: "#dfded6",
    success: { main: "#284366", light: "#e6edf7" },
    warning: { main: "#775522", light: "#f3e8d2" },
    error: { main: "#9e3545", light: "#fae9eb", dark: "#762735" },
  },
  spacing: 8,
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: '"DM Sans", system-ui, sans-serif',
    h5: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 800 },
    h6: { fontWeight: 750 },
    button: { textTransform: "none", fontWeight: 700 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 40, borderRadius: 6 } },
    },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiOutlinedInput: {
      styleOverrides: { root: { backgroundColor: "#fffdfa" } },
    },
    MuiTableCell: {
      styleOverrides: { head: { background: "#e8edf5", fontWeight: 750 }, body: { background: "transparent", textTransform: "none", letterSpacing: "normal", whiteSpace: "normal" } },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 12 } },
    },
  },
});
