/**
 * A5: 30-minute idle timeout (SRS §4.2 A5, "Should" -- may be manual/documented, but a real
 * timeout is cheaper and more defensible than a documentation-only answer for a clinical tool
 * left signed in on a shared workstation).
 *
 * The last two minutes are announced, so nobody loses their place while reading (WCAG 2.2.1). Any
 * activity, the warning's own button included, starts the thirty minutes again.
 *
 * Kept independent of the Firebase auth wiring in `auth.tsx` and of React so it can be unit
 * tested with fake timers against a bare callback, rather than through `onAuthStateChanged`.
 */

import { useEffect, useRef, useState } from "react";

export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const IDLE_WARNING_MS = 2 * 60 * 1000;

/** DOM events that count as "the operator is here." Deliberately broad: a clinician reading a
 * long recording without touching the mouse for a while is a false positive this list is meant
 * to avoid, but reading in this product always involves scrolling or clicking through bouts. */
const ACTIVITY_EVENTS: readonly (keyof WindowEventMap)[] = [
  "mousedown",
  "mousemove",
  "keydown",
  "scroll",
  "touchstart",
  "click",
];

/**
 * Calls `onTimeout` once, after `timeoutMs` of no activity event on `window`, but only while
 * `active` is true. Returns the seconds left during the warning before it, and `null` otherwise.
 *
 * It compares clock times once a second instead of waiting on one long timer, because timers stop
 * while a laptop sleeps: waking it up must not hand the next person a signed-in session.
 */
export function useIdleTimeout(
  active: boolean,
  onTimeout: () => void,
  timeoutMs: number = IDLE_TIMEOUT_MS,
): number | null {
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!active) return;

    let deadline = Date.now() + timeoutMs;
    let fired = false;

    function check() {
      const left = deadline - Date.now();
      if (left <= 0 && !fired) {
        fired = true;
        setSecondsLeft(null);
        onTimeoutRef.current();
      }
      if (!fired) setSecondsLeft(left <= IDLE_WARNING_MS ? Math.ceil(left / 1000) : null);
    }

    function reset() {
      // Too late: the time ran out while the machine slept, before this first sign of life.
      if (Date.now() < deadline) deadline = Date.now() + timeoutMs;
      check();
    }

    const timer = setInterval(check, 1000);
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, reset, { passive: true });
    }

    return () => {
      clearInterval(timer);
      setSecondsLeft(null);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, reset);
      }
    };
  }, [active, timeoutMs]);

  return secondsLeft;
}
