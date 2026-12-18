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
import { SHELL } from "./lib/shell";
import { applyAppearance, appearance } from "./lib/appearance";
// The campfire shell: tokens and the reader's look (small); its fonts load only where they are used.
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/roboto-slab/700.css";
import "./shyrak/warm-remap.css";
import "./shyrak/theme.css";
import "./shyrak/sheets.css";
import { installTapSounds } from "./lib/tapSound";
import { installAudioSession } from "@/lib/audioSession";
import { installTapOrigin } from "@/lib/motion";
import { installNativeChrome } from "@/lib/nativeChrome";

document.documentElement.dataset.shell = SHELL;
applyAppearance();
installAudioSession();
installTapSounds();
installTapOrigin();
installNativeChrome();
appearance.addEventListener("change", applyAppearance);
window.addEventListener("storage", event => {
  if (event.key === "theme" || event.key === null) applyAppearance();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
