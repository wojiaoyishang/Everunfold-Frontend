"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  readTranslations,
  saveTranslations,
  type TranslationChange,
  type TranslationOverrideItem,
  type TranslationState,
} from "@/core/contracts/settings";
import { useAdminRequest } from "@/core/admin/account-context";
import { RequestError } from "@/core/http/request";
import { draftIdentity } from "./translation-transfer";
import { useTranslationDrafts } from "./use-translation-drafts";

export function useTranslationSettings(draftKey: string) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const { drafts, updateDrafts, draftStorage } = useTranslationDrafts(draftKey);
  const [snapshot, setSnapshot] = useState<{
    data: TranslationState;
    overrides: Map<string, TranslationOverrideItem>;
  } | null>(null);
  const [phase, setPhase] = useState<"read" | "write" | "idle">("read");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);

  const accept = useCallback(
    (data: TranslationState, acknowledged?: TranslationChange[]) => {
      const overrides = new Map(
        data.overrides.map((item) => [
          draftIdentity(item.scope, item.locale, item.key),
          item,
        ]),
      );
      setSnapshot({ data, overrides });
      // Retire acknowledged values before the next batch can encounter a conflict.
      updateDrafts((current) => {
        let next = current;
        const ids =
          acknowledged?.map((item) =>
            draftIdentity(item.scope, item.locale, item.key),
          ) ?? Object.keys(current);
        for (const id of ids) {
          const value = current[id];
          if (value === undefined) continue;
          if (value.trim() !== (overrides.get(id)?.value ?? "")) continue;
          if (next === current) next = { ...current };
          delete next[id];
        }
        return next;
      });
    },
    [updateDrafts],
  );

  const reload = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPhase("read");
    setError("");
    setMessage("");
    try {
      const response = await readTranslations(baseUrl, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) accept(response.data);
    } catch {
      if (!controller.signal.aborted) setError("无法读取翻译设置，请重试。");
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setPhase("idle");
      }
    }
  }, [accept, baseUrl]);

  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) void reload();
    });
    return () => {
      disposed = true;
      active.current?.abort();
      active.current = null;
    };
  }, [reload]);

  const save = async (changes: TranslationChange[]) => {
    if (!snapshot || !changes.length || active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    setPhase("write");
    setError("");
    setMessage("");
    let revision = snapshot.data.revision;
    try {
      for (let offset = 0; offset < changes.length; offset += 500) {
        const batch = changes.slice(offset, offset + 500);
        const response = await saveTranslations(
          baseUrl,
          {
            expected_revision: revision,
            changes: batch,
          },
          csrfToken,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return false;
        revision = response.data.revision;
        accept(response.data, batch);
      }
      setMessage("翻译已发布，正在等待前端节点应用。");
      return true;
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(
          reason instanceof RequestError && reason.status === 409
            ? "翻译已在其他窗口修改。当前输入已保留，请重新读取后合并。"
            : "保存结果尚未确认，当前输入已保留，请重新检查服务器设置。",
        );
      }
      return false;
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setPhase("idle");
      }
    }
  };

  return {
    saved: snapshot?.data,
    overrides: snapshot?.overrides,
    loading: phase === "read",
    busy: phase === "write",
    error,
    message,
    reload,
    save,
    drafts,
    updateDrafts,
    draftStorage,
  };
}
