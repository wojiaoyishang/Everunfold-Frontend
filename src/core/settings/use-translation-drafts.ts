"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  readTranslationDrafts,
  writeTranslationDrafts,
} from "./translation-draft-storage";

type Drafts = Record<string, string>;

/** The translation workspace remounts when the site or account changes. */
export function useTranslationDrafts(key: string) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [draftStorage, setDraftStorage] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const latest = useRef(drafts);
  const timer = useRef<number | null>(null);
  const mounted = useRef(false);

  const flush = useCallback(() => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    try {
      writeTranslationDrafts(window.localStorage, key, latest.current);
      setDraftStorage(Object.keys(latest.current).length ? "saved" : "idle");
    } catch {
      setDraftStorage("error");
    }
  }, [key]);

  useEffect(() => {
    mounted.current = true;
    queueMicrotask(() => {
      if (!mounted.current) return;
      try {
        const restored = readTranslationDrafts(window.localStorage, key);
        if (restored) {
          latest.current = restored;
          setDrafts(restored);
          setDraftStorage("saved");
        }
      } catch {
        // Sandboxed documents may deny access to the storage object itself.
        setDraftStorage("error");
      }
    });
    window.addEventListener("pagehide", flush);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush, key]);

  const updateDrafts = useCallback(
    (update: (current: Drafts) => Drafts) => {
      if (!mounted.current) return;
      const next = update(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      setDrafts(next);
      setDraftStorage("saving");
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 160);
    },
    [flush],
  );

  return { drafts, updateDrafts, draftStorage };
}
