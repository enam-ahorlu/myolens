import { useEffect } from "react";

/** Name the browser tab after the page, the specific part first (WCAG 2.4.2). */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · MyoLens`;
  }, [title]);
}
