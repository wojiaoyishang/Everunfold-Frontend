"use client";

import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useT } from "@/core/i18n/provider";
import { useOptionalRouteState } from "../route-state";
import { Button } from "../ui/primitives";
import { Icon } from "../icon";

const Reader = lazy(() => import("./book"));
type Entry = { id: string; open: () => void };
const EntryContext = createContext<Entry | null>(null);
const RegisterContext = createContext<((entry: Entry) => () => void) | null>(
  null,
);

export function ImmersiveProvider({ children }: { children: ReactNode }) {
  const [entry, setEntry] = useState<Entry | null>(null);
  const register = useCallback((next: Entry) => {
    setEntry(next);
    return () => setEntry((current) => (current === next ? null : current));
  }, []);
  const route = useOptionalRouteState();
  const current =
    route && (route.embeddedPreview || route.presentationId !== entry?.id)
      ? null
      : entry;
  return (
    <RegisterContext.Provider value={register}>
      <EntryContext.Provider value={current}>{children}</EntryContext.Provider>
    </RegisterContext.Provider>
  );
}

export function ReaderButton({
  place,
  id,
}: {
  place: "header" | "tools" | "meta";
  id?: string;
}) {
  const entry = useContext(EntryContext);
  const t = useT();
  if (!entry || (id && entry.id !== id)) return null;
  const label = t("沉浸阅读");
  const classes = {
    header: "icon-button",
    tools: "floating-button",
    meta: "reader-shortcut",
  };
  return (
    <Button
      className={classes[place]}
      title={label}
      aria-label={label}
      aria-haspopup="dialog"
      data-reader-entry={place}
      onClick={entry.open}
    >
      <Icon name="book" />
      {place === "meta" && label}
    </Button>
  );
}

// Keep the original markup mounted, including its glossary and media listeners.
export function ReaderArticle({
  id,
  title,
  revision,
  enabled,
  children,
}: {
  id: string;
  title: string;
  revision: string;
  enabled: boolean;
  children: ReactNode;
}) {
  const register = useContext(RegisterContext);
  const host = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useLayoutEffect(() => {
    const body = host.current?.querySelector(".article-content");
    if (
      !enabled ||
      !register ||
      !body ||
      !body.textContent?.trim() ||
      body.querySelector(
        "form,iframe,video,audio,canvas,[data-inline-pdf],[data-ef-embed],[data-shortcode-region],input:not([disabled]),textarea,select",
      )
    )
      return;
    return register({ id, open: () => setOpen(true) });
  }, [enabled, id, revision, register]);
  if (!enabled) return children;
  return (
    <div ref={host} className="reader-host">
      <div className="reader-viewport">
        <div className="reader-pages">
          <div className="reader-title">{title}</div>
          {children}
        </div>
      </div>
      {open && (
        <Suspense fallback={null}>
          <Reader
            host={host}
            id={id}
            title={title}
            revision={revision}
            close={close}
          />
        </Suspense>
      )}
    </div>
  );
}
