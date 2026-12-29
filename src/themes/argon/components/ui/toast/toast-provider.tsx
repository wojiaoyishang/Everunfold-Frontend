"use client";
import {
  createContext,
  useContext,
  useEffect,
  createElement,
  useId,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useT } from "@/core/i18n/provider";
import { isEmbeddedEditor } from "@/core/preview/bridge";
import { ToastStore, type ToastEntry } from "./store";
import { afterDialogMotion } from "../../../hooks/dialog-motion";
import { LoadingRing } from "../loading-ring";
import { Button } from "../primitives";
import { Icon } from "../../icon";
import styles from "./toast.module.css";
const ToastContext = createContext<ToastStore | null>(null);
export function useToast() {
  const store = useContext(ToastContext);
  if (!store) throw new Error("ToastProvider is required");
  return store;
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new ToastStore());
  return (
    <ToastContext.Provider value={store}>
      {children}
      <ToastViewport store={store} />
    </ToastContext.Provider>
  );
}
function ToastViewport({ store }: { store: ToastStore }) {
  const entries = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    store.snapshot,
  );
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const active = entries.length > 0;
  const dialog =
    active && typeof document !== "undefined"
      ? Array.from(document.querySelectorAll("dialog[open]")).at(-1)
      : undefined;
  useEffect(() => {
    if (!active) return;
    // Confirmation results can arrive before the native dialog exits.
    // React may remove a dialog before its native close event bubbles to the document.
    const observer = new MutationObserver(() => {
      if (dialog && !dialog.isConnected) refresh();
    });
    if (dialog)
      observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("close", refresh, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("close", refresh, true);
    };
  }, [active, dialog]);
  if (!entries.length || typeof document === "undefined") return null;
  const surface =
    document.querySelector(
      "[data-surface='admin'], [data-public-theme], .blog-shell, .auth-root, [data-surface='auth']",
    ) ?? document.body;
  let liveSurface: Element | null = null;
  if (isEmbeddedEditor()) {
    try {
      liveSurface = window.parent.document.querySelector(
        "[data-live-workspace]",
      );
    } catch {
      /* An unrelated parent cannot host private feedback. */
    }
  }
  return ([undefined, "top-center"] as const).map((placement) => {
    const placed = entries.filter((entry) => entry.placement === placement);
    if (!placed.length) return null;
    const target =
      placement === "top-center"
        ? (liveSurface ?? surface)
        : (dialog ?? surface);
    return createPortal(
      <ToastLane placement={placement} entries={placed} store={store} />,
      target,
      placement ?? "default",
    );
  });
}

function ToastLane({
  placement,
  entries,
  store,
}: {
  placement: ToastEntry["placement"];
  entries: ToastEntry[];
  store: ToastStore;
}) {
  return (
    <section
      className={styles.viewport}
      data-placement={placement}
      data-task={
        entries.some(
          (entry) => entry.expandable || entry.category === "publication",
        ) || undefined
      }
      aria-label="通知"
      tabIndex={-1}
    >
      {entries.map((entry) => (
        <Toast key={entry.id} entry={entry} store={store} />
      ))}
    </section>
  );
}

function Toast({ entry, store }: { entry: ToastEntry; store: ToastStore }) {
  const element = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false);
  const tone = entry.tone ?? "info";
  const duration =
    entry.duration ?? (tone === "loading" || tone === "error" ? 0 : 4000);
  const t = useT();
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const fold = entry.expandable && !!entry.details;
  const customIcon = store.iconFor(entry.category ?? tone);
  const countdown = duration > 0 && (entry.countdown ?? !!entry.category);
  const delay = countdown && entry.category ? 340 : 0;
  const paused = hovered || focused || entry.closing;
  const persistent =
    entry.dismissible !== false && !duration && tone !== "loading";
  const remaining = useRef(duration + delay);
  useEffect(() => {
    remaining.current = duration + delay;
  }, [duration, delay, tone, entry.version]);
  useEffect(() => {
    if (!duration || paused) return;
    const started = performance.now();
    const timer = setTimeout(() => store.dismiss(entry.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (performance.now() - started),
      );
    };
  }, [duration, entry.id, entry.version, paused, delay, store, tone]);
  useEffect(() => {
    if (entry.closing)
      return afterDialogMotion(
        element.current,
        () => store.remove(entry.id),
        300,
      );
  }, [entry.closing, entry.id, store]);
  return (
    <div
      className={styles.toast}
      data-fold={fold || undefined}
      data-category={entry.category}
      data-tone={tone}
      data-state={entry.closing ? "closing" : "open"}
      ref={element}
      onPointerEnter={(e) => setHovered(e.pointerType === "mouse")}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={(e) => setFocused(e.target.matches(":focus-visible"))}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
    >
      {fold && entry.placement !== "top-center" && (
        <div className={styles.fold} id={panelId} hidden={!expanded}>
          {expanded && entry.details}
        </div>
      )}
      <span className={styles.mark} aria-hidden="true">
        {entry.icon ??
          (customIcon ? (
            createElement(customIcon, { tone, progress: entry.progress })
          ) : tone === "loading" ? (
            <LoadingRing size={17} />
          ) : (
            <Icon
              name={
                tone === "success"
                  ? "check"
                  : tone === "error"
                    ? "close"
                    : "bell"
              }
            />
          ))}
      </span>
      <div className={styles.content}>
        <div role={tone === "error" ? "alert" : "status"} aria-atomic="true">
          <strong>{entry.title}</strong>
          {entry.description && <p>{entry.description}</p>}
          {!fold && entry.details}
        </div>
        {(!!entry.actions?.length || persistent) && (
          <div className={styles.actions}>
            {entry.actions?.map((action) => (
              <Button key={action.label} onClick={action.onClick}>
                {action.label}
              </Button>
            ))}
            {persistent && (
              <Button onClick={() => store.dismiss(entry.id)}>
                {t("关闭")}
              </Button>
            )}
          </div>
        )}
      </div>
      {fold && (
        <Button
          className={styles.toggle}
          aria-controls={panelId}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? "收起" : "展开")}
          <Icon name="chevron-down" />
        </Button>
      )}
      {entry.dismissible !== false && duration > 0 && (
        <Button
          className={styles.close}
          aria-label={`关闭通知：${entry.title}`}
          onClick={() => store.dismiss(entry.id)}
        >
          <Icon name="close" />
        </Button>
      )}
      {fold && entry.placement === "top-center" && (
        <div
          className={styles.drawer}
          id={panelId}
          inert={!expanded}
          aria-hidden={!expanded}
          data-expanded={expanded}
        >
          <div>
            <div className={styles.fold}>{entry.details}</div>
          </div>
        </div>
      )}
      {(entry.progress !== undefined || countdown) && (
        <div
          className={styles.progress}
          role={countdown ? undefined : "progressbar"}
          aria-hidden={countdown || undefined}
          aria-label={countdown ? undefined : entry.title}
          aria-valuenow={countdown ? undefined : (entry.progress ?? undefined)}
          data-indeterminate={!countdown && entry.progress === null}
        >
          <span
            style={{
              transform:
                "scaleX(" +
                (countdown
                  ? 1
                  : Math.max(0, Math.min(100, entry.progress ?? 0)) / 100) +
                ")",
            }}
          >
            {countdown && (
              <span
                className={styles.countdown}
                key={entry.version}
                style={{
                  animationDuration: duration + "ms",
                  animationDelay: delay + "ms",
                  animationPlayState: paused ? "paused" : "running",
                }}
              />
            )}
          </span>
        </div>
      )}
    </div>
  );
}
