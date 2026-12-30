/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The example recording is served from the backend, so there is one copy of it.
  server: { port: 5173, fs: { allow: [".."] } },
  test: {
    environment: "jsdom",
    // The browser tests in e2e/ belong to Playwright.
    include: ["src/**/*.test.{ts,tsx}"],
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: true,
  },
});
