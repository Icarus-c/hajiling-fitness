import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { Capacitor } from "@capacitor/core";
import { initTheme } from "./core/theme";
import { applyAppearance } from "./core/appearance";

// 渲染前先应用主题，避免深色用户看到浅色闪烁
initTheme();
applyAppearance();
if (Capacitor.isNativePlatform()) document.documentElement.classList.add("native");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
