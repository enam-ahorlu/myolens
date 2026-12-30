import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// Served by us, so no visitor's address goes to a font host.
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/newsreader/opsz.css";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
