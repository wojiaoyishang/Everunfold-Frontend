"use client";
import { useEffect, useState } from "react";
import { readActiveBackendPlugins } from "@/core/contracts/settings";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";

export function useActiveBackendPlugins() {
  const { baseUrl } = useAdminRequest();
  const allowed = can(useAdminAccount(), "settings:read");
  const [ids, setIds] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (!allowed) return;
    const abort = new AbortController();
    let latest = 0;
    const read = async () => {
      const version = ++latest;
      try {
        const { data } = await readActiveBackendPlugins(baseUrl, {
          signal: abort.signal,
        });
        if (!abort.signal.aborted && version === latest) setIds(data);
      } catch {
        if (!abort.signal.aborted && version === latest) setIds(null);
      }
    };
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, 30000);
    window.addEventListener("everunfold:workspace-updated", read);
    window.addEventListener("focus", read);
    return () => {
      abort.abort();
      clearInterval(timer);
      window.removeEventListener("everunfold:workspace-updated", read);
      window.removeEventListener("focus", read);
    };
  }, [baseUrl, allowed]);
  return ids;
}
