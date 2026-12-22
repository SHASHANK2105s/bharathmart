import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import "./i18n";
import { ThemeProvider } from "./context/ThemeContext";
import { GstModeProvider } from "./context/GstModeContext";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <GstModeProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </GstModeProvider>
    </ThemeProvider>
  </React.StrictMode>
);
