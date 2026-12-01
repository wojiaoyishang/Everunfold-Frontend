"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAdminRequest } from "@/core/admin/account-context";

type Reply<State> = Promise<{ data: State }>;
type Options = { signal: AbortSignal };

export interface SettingsDraftSource<State, Draft> {
  read: (url: string, options: Options) => Reply<State>;
  write: (
    url: string,
    draft: Draft,
    csrf: string,
    options: Options,
  ) => Reply<State>;
  toDraft: (state: State) => Draft;
  readError: string;
  writeError: (reason: unknown) => string;
  savedMessage: string;
}

/** Keep the acknowledged server state separate from the editable, revisioned request. */
export function useSettingsDraft<State, Draft>(
  source: SettingsDraftSource<State, Draft>,
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [snapshot, setSnapshot] = useState<{
    url: string;
    value: State;
  } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<"read" | "write" | "idle">("read");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  const saved = snapshot?.url === baseUrl ? snapshot.value : null;

  const accept = useCallback(
    (data: State) => {
      setSnapshot({ url: baseUrl, value: data });
      setDraft(source.toDraft(data));
    },
    [baseUrl, source],
  );

  const reload = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPhase("read");
    setError("");
    setMessage("");
    try {
      const { data } = await source.read(baseUrl, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) accept(data);
    } catch {
      if (!controller.signal.aborted) setError(source.readError);
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setPhase("idle");
      }
    }
  }, [accept, baseUrl, source]);

  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) void reload();
    });
    return () => {
      disposed = true;
      active.current?.abort();
    };
  }, [reload]);

  const reset = () => {
    if (saved) setDraft(source.toDraft(saved));
    setError("");
    setMessage("");
  };

  const save = async () => {
    if (!saved || !draft || active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    setPhase("write");
    setError("");
    setMessage("");
    try {
      const { data } = await source.write(baseUrl, draft, csrfToken, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return false;
      accept(data);
      setMessage(source.savedMessage);
      return true;
    } catch (reason) {
      if (!controller.signal.aborted) setError(source.writeError(reason));
      return false;
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setPhase("idle");
      }
    }
  };

  return {
    saved,
    draft: saved ? draft : null,
    setDraft,
    reload,
    reset,
    save,
    error,
    message,
    busy: phase === "write",
    loading: phase === "read",
    dirty: !!(
      saved &&
      draft &&
      JSON.stringify(draft) !== JSON.stringify(source.toDraft(saved))
    ),
  };
}
