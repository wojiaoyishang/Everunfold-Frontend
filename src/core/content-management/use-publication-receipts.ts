"use client";

import { useEffect, useState } from "react";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import {
  readPublicationReceipts,
  type PublicationReceipt,
} from "@/core/contracts/content-admin";
import { currentReceipt, receiptTargets } from "./publication-receipts";

type Result = {
  key: string;
  items: PublicationReceipt[];
};

export function usePublicationReceipts(
  items: Parameters<typeof receiptTargets>[0],
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const user = useAdminAccount();
  const targets = receiptTargets(items);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>();
  const ids = targets.map(({ id }) => id).join(",");
  const key = JSON.stringify([user.id, baseUrl, targets, attempt]);
  useEffect(() => {
    if (!ids) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reading = false;
    let checks = 0;
    const read = async () => {
      clearTimeout(timer);
      if (signal.aborted || reading || document.hidden) return;
      reading = true;
      try {
        const { data } = await readPublicationReceipts(
          baseUrl,
          { ids: ids.split(",") },
          csrfToken,
          { signal },
        );
        if (signal.aborted) return;
        setResult({ key, items: data.items });
        if (data.items.some((item) => item.pending > 0))
          timer = setTimeout(read, ++checks < 12 ? 2500 : 15000);
      } catch {
        if (signal.aborted) return;
        setResult({ key, items: [] });
        if (++checks < 12) timer = setTimeout(read, 5000);
      } finally {
        reading = false;
      }
    };
    void read();
    document.addEventListener("visibilitychange", read);
    window.addEventListener("online", read);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("online", read);
    };
  }, [baseUrl, csrfToken, ids, key]);
  const current = result?.key === key ? result.items : undefined;
  return {
    get: (item: Parameters<typeof currentReceipt>[0]) =>
      currentReceipt(item, current),
    loading: !current,
    refresh: () => setAttempt((n) => n + 1),
  };
}
