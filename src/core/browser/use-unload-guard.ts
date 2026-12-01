"use client";

import { useCallback, useEffect, useRef } from "react";

/** An explicitly confirmed document navigation may consume one native unload warning. */
export function useUnloadGuard(active: boolean) {
  const allowOnce = useRef(false);
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (allowOnce.current) {
        allowOnce.current = false;
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      allowOnce.current = false;
    };
  }, [active]);
  return useCallback(() => {
    allowOnce.current = true;
  }, []);
}
