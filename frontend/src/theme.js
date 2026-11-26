import { createTheme } from "@mui/material/styles";

const popupPaper = { borderRadius: "var(--popup-radius)" };

export const universityTheme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: "#152641", dark: "#233750", light: "#e8edf5", contrastText: "#ffffff" },
    secondary: { main: "#24766f", dark: "#195b55", light: "#e7f3ef", contrastText: "#ffffff" },
    background: { default: "#ffffff", paper: "#ffffff" },
    text: { primary: "#26343e", secondary: "#53616a" },
    divider: "#dfded6",
    info: { main: "#315c7d", light: "#eaf2f9", dark: "#233b52" },
    success: { main: "#24766f", light: "#e7f3ef", dark: "#195b55" },
    warning: { main: "#775522", light: "#f3e8d2" },
    error: { main: "#9e3545", light: "#fae9eb", dark: "#762735" },
  },
  spacing: 8,
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: '"DM Sans", system-ui, sans-serif',
    h1: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 800, fontSize: "var(--text-page)", lineHeight: 1.3 },
    h2: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 750, fontSize: "var(--text-title)", lineHeight: 1.3 },
    h3: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 700, fontSize: "var(--text-section)", lineHeight: 1.3 },
    h4: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 700, fontSize: "var(--text-section)", lineHeight: 1.3 },
    h5: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 800, fontSize: "var(--text-title)", lineHeight: 1.3 },
    h6: { fontFamily: '"Manrope", system-ui, sans-serif', fontWeight: 750, fontSize: "var(--text-section)", lineHeight: 1.3 },
    body1: { fontSize: "var(--text-body)", lineHeight: 1.6 },
    body2: { fontSize: "var(--text-small)", lineHeight: 1.5 },
    caption: { fontSize: "var(--text-small)", lineHeight: 1.5 },
    subtitle1: { fontSize: "var(--text-subheading)", lineHeight: 1.5 },
    subtitle2: { fontSize: "var(--text-small)", fontWeight: 600, lineHeight: 1.5 },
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
      styleOverrides: { root: { backgroundColor: "#ffffff" } },
    },
    MuiTableCell: {
      styleOverrides: {
        head: { background: "#eef3f6", color: "#405873", fontWeight: 600, fontSize: "var(--text-small)", textTransform: "none", letterSpacing: "normal" },
        body: { paddingTop: 16, paddingBottom: 16, fontSize: "var(--text-body)", background: "transparent", textTransform: "none", letterSpacing: "normal", whiteSpace: "normal" },
      },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 6, fontSize: "var(--text-small)", alignItems: "center" } },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 5 }, label: { fontSize: "var(--text-small)" } },
    },
    MuiDialog: {
      defaultProps: { maxWidth: false, transitionDuration: { enter: 200, exit: 150 } },
      styleOverrides: { paper: {
        ...popupPaper,
        width: "var(--dialog-width)",
        maxWidth: "none",
        maxHeight: "calc(100dvh - 32px)",
        margin: "16px",
        overflow: "hidden",
        "@media print": { width: "100%", maxHeight: "none", margin: 0, overflow: "visible" },
      } },
    },
    MuiDialogContent: { styleOverrides: { root: { "@media print": { overflow: "visible" } } } },
    MuiPopover: { styleOverrides: { paper: popupPaper } },
  },
});
