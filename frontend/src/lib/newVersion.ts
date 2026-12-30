/**
 * Moving an open tab onto a new release without anyone pressing refresh.
 *
 * Each release replaces the page's code files. The opening page is always checked with the server
 * (`firebase.json`), so a fresh visit is current. A tab that stays open is handled here: it looks
 * for a new release now and then, and takes it the next time a link is followed. It never reloads
 * under someone who is working, or while a change is still being saved.
 */
import type { ComponentType } from "react";

const RELOADED = "myolens-reloaded";
const CHECK_EVERY_MS = 5 * 60_000;
const ENTRY = /\/assets\/index-[\w-]+\.js/;

let stale = false;
let lastCheck = Date.now();
let saving = 0;

/** Counts a change on its way to the server, so that a reload cannot cut it off. */
export async function whileSaving<T>(work: () => Promise<T>): Promise<T> {
  saving += 1;
  try {
    return await work();
  } finally {
    saving -= 1;
  }
}

/** Ask the server which release is live. Does nothing when served by the development server. */
export async function checkForNewVersion(now = Date.now()): Promise<void> {
  const running = document.querySelector<HTMLScriptElement>("script[type=module][src]")?.src.match(ENTRY)?.[0];
  if (!running || stale || now - lastCheck < CHECK_EVERY_MS) return;
  lastCheck = now;
  try {
    const response = await fetch("/", { cache: "no-store" });
    const live = response.ok ? (await response.text()).match(ENTRY)?.[0] : undefined;
    if (live && live !== running) stale = true;
  } catch {
    // Offline: look again later.
  }
}

/** True when a new release is known and nothing would be lost by reloading now. */
export function shouldReload(): boolean {
  return stale && saving === 0;
}

/**
 * Load one page's code. A tab from before a release asks for a file that is gone, so it reloads
 * itself, once. If that does not help, the error goes to `PageBoundary`, which says so.
 */
export async function loadPage<T extends ComponentType>(
  load: () => Promise<T>,
  reload = () => window.location.reload(),
): Promise<{ default: T }> {
  try {
    const page = await load();
    sessionStorage.removeItem(RELOADED);
    return { default: page };
  } catch (error) {
    if (!navigator.onLine || saving > 0 || sessionStorage.getItem(RELOADED)) throw error;
    sessionStorage.setItem(RELOADED, "1");
    reload();
    // Keep showing "loading" until the browser has reloaded.
    return new Promise(() => undefined);
  }
}
