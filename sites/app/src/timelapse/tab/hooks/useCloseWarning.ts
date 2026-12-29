import { useEffect } from "react";

/**
 * While `active`, asks before the tab is closed or reloaded. Browsers ask only once the user has
 * clicked in the tab, so the page has to say in words what would be lost.
 */
export function useCloseWarning(active: boolean): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);

    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active]);
}
