import { createTheme } from "@mui/material/styles";

export const universityTheme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: "#152641", dark: "#233750", light: "#e8edf5", contrastText: "#ffffff" },
    background: { default: "#f6f3ed", paper: "#fffdfa" },
    text: { primary: "#26343e", secondary: "#53616a" },
    divider: "#dfded6",
    info: { main: "#31516f", light: "#edf1f5", dark: "#233b52" },
    success: { main: "#34604b", light: "#edf3ee", dark: "#244535" },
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
      defaultProps: { disableElevation: true, variant: "outlined" },
      styleOverrides: {
        root: {
          minHeight: "var(--button-height)", borderRadius: "var(--button-radius)",
          padding: "var(--button-padding)", fontSize: "var(--button-font-size)",
          fontWeight: 700, lineHeight: 1.75,
          "&.Mui-disabled": { opacity: 0.48 },
          "&.Mui-focusVisible": { outline: "2px solid currentColor", outlineOffset: 3 },
        },
        sizeSmall: { minHeight: 36, padding: "5px 12px" },
        sizeLarge: { minHeight: 44, padding: "9px 20px" },
        outlined: {
          borderColor: "color-mix(in srgb, currentColor 50%, transparent)",
          "&.Mui-disabled": { color: "#53616a", borderColor: "#b7bdc4" },
        },
      },
    },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiOutlinedInput: {
      styleOverrides: { root: { backgroundColor: "#fffdfa" } },
    },
    MuiTableCell: {
      styleOverrides: {
        head: { background: "#f2f0ea", color: "#53616a", fontWeight: 600, fontSize: ".75rem", textTransform: "none", letterSpacing: "normal" },
        body: { paddingTop: 12, paddingBottom: 12, background: "transparent", textTransform: "none", letterSpacing: "normal", whiteSpace: "normal" },
      },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 6, fontSize: ".875rem", alignItems: "center" } },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 5 }, label: { fontSize: ".75rem" } },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 12 } },
    },
  },
});
