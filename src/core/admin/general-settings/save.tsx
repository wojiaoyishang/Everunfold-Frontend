"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useNodeSwitchGuard } from "../node-switch-guard";
import { UiText } from "@/core/i18n/provider";
import { UnsavedAccountChanges } from "@/themes/argon/account/unsaved";
import { SettingsSaveButtons } from "@/themes/argon/admin/components/settings-save-buttons";

import {
  saveSources,
  type GeneralSaveSource,
  type ReadSource,
} from "./save-sources";
export type { GeneralSaveSource } from "./save-sources";
const SaveContext = createContext<
  ((id: string, source?: ReadSource) => void) | null
>(null);

const DeliverySlot = createContext<HTMLElement | null>(null);

export function GeneralSaveDelivery({ children }: { children: ReactNode }) {
  const target = useContext(DeliverySlot);
  return target ? createPortal(children, target) : null;
}

/** Keep page-specific status and actions with the buttons that save the same draft. */
export function GeneralSaveFooter({ children }: { children: ReactNode }) {
  return useContext(SaveContext) ? (
    <GeneralSaveDelivery>{children}</GeneralSaveDelivery>
  ) : (
    <div className="admin-settings-savebar">{children}</div>
  );
}

/** A standalone plugin dialog keeps its existing actions; the page has one host-owned bar. */
export function useGeneralSaveSource(
  source: GeneralSaveSource,
  participate = true,
) {
  const context = useContext(SaveContext);
  const register = participate ? context : null;
  const id = useId();
  const latest = useRef(source);
  useLayoutEffect(() => {
    latest.current = source;
  });
  const read = useCallback(() => latest.current, []);
  useLayoutEffect(() => () => register?.(id), [register, id]);
  useLayoutEffect(() => {
    register?.(id, read);
  }, [register, id, read, source.dirty, source.busy, source.invalid]);
  return Boolean(register);
}

export function GeneralSaveFrame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [deliverySlot, setDeliverySlot] = useState<HTMLDivElement | null>(null);
  const sources = useRef(new Map<string, ReadSource>());
  const [flags, setFlags] = useState({
    dirty: false,
    busy: false,
    invalid: false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const active = useRef(false);
  const register = useCallback((id: string, read?: ReadSource) => {
    if (read) sources.current.set(id, read);
    else sources.current.delete(id);
    const all = [...sources.current.values()].map((read) => read());
    const next = {
      dirty: all.some((s) => s.dirty),
      busy: all.some((s) => s.busy),
      invalid: all.some((s) => s.dirty && s.invalid),
    };
    setFlags((old) =>
      old.dirty === next.dirty &&
      old.busy === next.busy &&
      old.invalid === next.invalid
        ? old
        : next,
    );
  }, []);
  const busy = saving || flags.busy;
  useNodeSwitchGuard(flags.dirty, busy);
  async function submit() {
    const all = [...sources.current.values()].map((read) => read());
    if (active.current || all.some((s) => s.busy || (s.dirty && s.invalid)))
      return;
    for (const form of frame.current?.querySelectorAll<HTMLFormElement>(
      "form[data-general-submit]",
    ) ?? []) {
      if (
        !form.noValidate &&
        !form.closest('[role="dialog"]') &&
        !form.reportValidity()
      )
        return;
    }
    active.current = true;
    setSaving(true);
    setError(false);
    try {
      setError(!(await saveSources(sources.current)));
    } finally {
      active.current = false;
      setSaving(false);
    }
  }
  return (
    <SaveContext.Provider value={register}>
      <UnsavedAccountChanges dirty={flags.dirty} busy={busy} />
      <div
        ref={frame}
        onSubmitCapture={(e) => {
          const form = e.target as HTMLFormElement;
          if (
            form.matches("form[data-general-submit]") &&
            !form.closest('[role="dialog"]')
          ) {
            e.preventDefault();
            e.stopPropagation();
            void submit();
          }
        }}
        onKeyDown={(e) => {
          if (
            !e.defaultPrevented &&
            !e.nativeEvent.isComposing &&
            (e.ctrlKey || e.metaKey) &&
            e.key.toLowerCase() === "s" &&
            !(e.target as Element).closest('[role="dialog"]')
          ) {
            e.preventDefault();
            if (flags.dirty) void submit();
          }
        }}
      >
        <DeliverySlot.Provider value={deliverySlot}>
          {children}
        </DeliverySlot.Provider>
        <div className="admin-settings-savebar" data-general-save-bar>
          <div className="admin-settings-save-status">
            {(flags.invalid || (error && flags.dirty)) && (
              <span role="alert">
                <UiText
                  text={flags.invalid ? "请检查设置项" : "部分修改尚未保存"}
                />
              </span>
            )}
            <div className="admin-settings-delivery" ref={setDeliverySlot} />
          </div>
          <SettingsSaveButtons
            {...flags}
            busy={busy}
            onReset={() => {
              for (const read of sources.current.values())
                if (read().dirty) read().reset();
              setError(false);
            }}
            onSave={() => void submit()}
          />
        </div>
      </div>
    </SaveContext.Provider>
  );
}

/** Resolve only after the domain dialog finishes or cancels. Unmount also releases the page save. */
export function useGeneralSaveConfirmation(open: () => void) {
  const waiting = useRef<((ok: boolean) => void) | null>(null);
  const finish = useCallback((ok: boolean) => {
    waiting.current?.(ok);
    waiting.current = null;
  }, []);
  useEffect(() => () => finish(false), [finish]);
  return {
    request: () =>
      new Promise<boolean>((resolve) => {
        finish(false);
        waiting.current = resolve;
        open();
      }),
    finish,
  };
}
