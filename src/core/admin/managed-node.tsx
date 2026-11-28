"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { readNodePresence, type NodePresence } from "@/core/contracts/settings";
import { useAdminAccount, useAdminRequest } from "./account-context";
import { can } from "@/core/accounts/permissions";

type Selection = {
  local: string;
  selected: string;
  nodes: NodePresence[];
  select: (id: string) => void;
  error: boolean;
};
const ManagedNode = createContext<Selection | null>(null);
export const useManagedNode = () => useContext(ManagedNode);
export function ManagedNodeProvider({
  local,
  storageKey,
  children,
}: {
  local: string;
  storageKey: string;
  children: ReactNode;
}) {
  const { baseUrl } = useAdminRequest();
  const allowed = can(useAdminAccount(), "settings:read");
  const key = storageKey + ".managed-node";
  const [selected, setSelected] = useState(local);
  const [nodes, setNodes] = useState<NodePresence[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) queueMicrotask(() => setSelected(saved));
    } catch {}
  }, [key]);
  const select = useCallback(
    (id: string) => {
      setSelected(id);
      try {
        sessionStorage.setItem(key, id);
      } catch {}
    },
    [key],
  );
  useEffect(() => {
    if (!allowed) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (document.visibilityState !== "hidden") {
        try {
          const response = await readNodePresence(baseUrl, {
            signal: abort.signal,
          });
          if (!abort.signal.aborted) {
            setNodes(response.data);
            setError(false);
          }
        } catch {
          if (!abort.signal.aborted) setError(true);
        }
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void poll(), 30000);
    }
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [baseUrl, allowed]);
  return (
    <ManagedNode value={{ local, selected, nodes, select, error }}>
      {children}
    </ManagedNode>
  );
}
