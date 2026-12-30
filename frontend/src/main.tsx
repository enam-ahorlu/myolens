import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// Served by us, so no visitor's address goes to a font host.
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "./styles/global.css";

// Each page's code is its own file, and a new release replaces those files. A tab left open from
// before then asks for one that is gone, so it reloads itself, once.
const RELOADED = "myolens-reloaded";
window.addEventListener("vite:preloadError", (event) => {
  if (sessionStorage.getItem(RELOADED)) return;
  sessionStorage.setItem(RELOADED, "1");
  event.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () => {
  // Working again, so a later release may reload the tab once more.
  setTimeout(() => sessionStorage.removeItem(RELOADED), 10_000);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
