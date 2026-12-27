"use client";

import { useCallback, useEffect, useState } from "react";
import {
  NAVIGATION_FAILURE_HOLD_MS,
  NAVIGATION_TIMEOUT_MS,
  type NavigationFeedback,
} from "@/core/navigation/transaction";

type Book = typeof import("./book").default;
type Load = NavigationFeedback & { Book?: Book };
const initial: Load = { id: 0, phase: "idle" };

export function useBookLoader() {
  const [load, setLoad] = useState<Load>(initial);
  const open = useCallback(
    () =>
      setLoad((current) =>
        current.phase === "idle" || current.phase === "failed"
          ? { id: current.id + 1, phase: "loading" }
          : current,
      ),
    [],
  );
  const close = useCallback(
    () => setLoad((current) => ({ id: current.id, phase: "idle" })),
    [],
  );
  const ready = useCallback(
    () =>
      setLoad((current) =>
        current.Book ? { ...current, phase: "complete" } : current,
      ),
    [],
  );
  const { id, phase } = load;
  const pending = phase === "loading" || phase === "slow";
  useEffect(() => {
    if (!pending) return;
    let active = true;
    const fail = () => {
      if (active)
        setLoad((current) =>
          current.id === id &&
          (current.phase === "loading" || current.phase === "slow")
            ? { id, phase: "failed" }
            : current,
        );
    };
    const slow = window.setTimeout(
      () =>
        setLoad((current) =>
          current.id === id && current.phase === "loading"
            ? { ...current, phase: "slow" }
            : current,
        ),
      300,
    );
    const timeout = window.setTimeout(fail, NAVIGATION_TIMEOUT_MS);
    // Let the header paint before the first pagination pass on long articles.
    const frame = requestAnimationFrame(() => {
      void import("./book").then(({ default: Book }) => {
        if (active)
          setLoad((current) =>
            current.id === id &&
            (current.phase === "loading" || current.phase === "slow")
              ? { ...current, Book }
              : current,
          );
      }, fail);
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      clearTimeout(slow);
      clearTimeout(timeout);
    };
  }, [pending, id]);
  useEffect(() => {
    if (phase !== "failed" && phase !== "complete") return;
    const timer = window.setTimeout(
      () =>
        setLoad((current) =>
          current.id === id && current.phase === phase
            ? { ...current, phase: "idle" }
            : current,
        ),
      phase === "failed" ? NAVIGATION_FAILURE_HOLD_MS : 450,
    );
    return () => clearTimeout(timer);
  }, [phase, id]);
  return { load, open, close, ready };
}
