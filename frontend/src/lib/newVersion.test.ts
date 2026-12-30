import { afterEach, beforeEach, expect, it, vi } from "vitest";

const LATER = Date.now() + 10 * 60_000;
const page = () => null;

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  document.head.innerHTML = '<script type="module" src="/assets/index-old1.js"></script>';
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
});

const serve = (entry: string) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(`<script type="module" src="/assets/index-${entry}.js">`)));

it("reloads for a new release, but not for the same one", async () => {
  const { checkForNewVersion, shouldReload } = await import("./newVersion");
  serve("old1");
  await checkForNewVersion(LATER);
  expect(shouldReload()).toBe(false);
  serve("new2");
  await checkForNewVersion(LATER * 2);
  expect(shouldReload()).toBe(true);
});

it("does not ask again within five minutes", async () => {
  const { checkForNewVersion } = await import("./newVersion");
  serve("old1");
  await checkForNewVersion(LATER);
  await checkForNewVersion(LATER + 60_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("waits while a change is being saved", async () => {
  const { checkForNewVersion, shouldReload, whileSaving } = await import("./newVersion");
  serve("new2");
  await checkForNewVersion(LATER);
  let finish = () => {};
  const saving = whileSaving(() => new Promise<void>((done) => (finish = done)));
  expect(shouldReload()).toBe(false);
  finish();
  await saving;
  expect(shouldReload()).toBe(true);
});

it("reloads once when a page's code is gone, then gives up", async () => {
  const { loadPage } = await import("./newVersion");
  const reload = vi.fn();
  const gone = () => Promise.reject(new Error("gone"));
  void loadPage(gone, reload);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  await expect(loadPage(gone, reload)).rejects.toThrow("gone");
  expect(reload).toHaveBeenCalledTimes(1);
  // A page that loads clears the mark, so a later release can reload the tab again.
  await loadPage(async () => page, reload);
  void loadPage(gone, reload);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
});
