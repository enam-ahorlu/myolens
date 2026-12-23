/**
 * Browser tests of the whole application (TD-09).
 *
 * Everything is real except Google's servers: Chrome, the front end, the API, the models, and the
 * Firebase sign-in and Firestore emulators. Uploads go to a separate origin that enforces the
 * bucket's own CORS file. Run from the repository root, after installing both halves:
 *
 *   npx --prefix firestore firebase emulators:exec --project demo-myolens \
 *     --only auth,firestore "npm --prefix frontend run test:e2e"
 */

import { defineConfig } from "@playwright/test";

const PROJECT = "demo-myolens";
const PYTHON = process.env.PYTHON ?? "python";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  // One journey at a time: they share the emulators.
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: `${PYTHON} -m tests.e2e_server`,
      cwd: "../backend",
      url: "http://localhost:8000/v1/health",
      timeout: 60_000,
      env: {
        GOOGLE_CLOUD_PROJECT: PROJECT,
        MYOLENS_GCP_PROJECT_ID: PROJECT,
        FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080",
        FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099",
      },
    },
    {
      command: "npm run dev -- --strictPort",
      url: "http://localhost:5173",
      env: {
        VITE_API_BASE_URL: "http://localhost:8000",
        VITE_FIREBASE_API_KEY: "emulator",
        VITE_FIREBASE_AUTH_DOMAIN: "localhost",
        VITE_FIREBASE_PROJECT_ID: PROJECT,
        VITE_FIREBASE_APP_ID: "emulator",
        VITE_FIREBASE_AUTH_EMULATOR_URL: "http://127.0.0.1:9099",
      },
    },
  ],
});
