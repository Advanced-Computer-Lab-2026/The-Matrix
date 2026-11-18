import React from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@mui/material/styles";
import { universityTheme } from "./theme.js";
import App from "./App.jsx";
import "./styles.css";
import "./visual-system.css";
createRoot(document.getElementById("root")).render(
  <ThemeProvider theme={universityTheme}>
    <App />
  </ThemeProvider>,
);
