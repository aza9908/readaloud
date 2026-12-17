import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource/pt-serif/400.css";
import "@fontsource/pt-serif/400-italic.css";
import "@fontsource-variable/source-sans-3";
import "./index.css";
import "./reading-room.css";
import "./controls.css";
import "./reading-guide.css";
import "./onboarding.css";
import "./own-tale.css";
import "./my-books.css";
import "./child-shell.css";
import "./polish.css";
import "./motion.css";
import "./rhythm.css";
import "./literacy.css";
import { installTapSounds } from "./lib/tapSound";
import { installAudioSession } from "@/lib/audioSession";
import { installTapOrigin } from "@/lib/motion";

// Follow the device appearance until the reader chooses a theme.
const appearance = window.matchMedia("(prefers-color-scheme: dark)");
function applyAppearance() {
  let saved: string | null = null;
  try { saved = localStorage.getItem("theme"); } catch { /* Private browsing may disable storage. */ }
  document.documentElement.classList.toggle("dark", saved === "dark" || (saved !== "light" && appearance.matches));
}
applyAppearance();
installAudioSession();
installTapSounds();
installTapOrigin();
appearance.addEventListener("change", applyAppearance);
window.addEventListener("storage", event => {
  if (event.key === "theme" || event.key === null) applyAppearance();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
