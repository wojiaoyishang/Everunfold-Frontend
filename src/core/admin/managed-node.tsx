"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  Fragment,
  type ReactNode,
} from "react";
import { readNodePresence, type NodePresence } from "@/core/contracts/settings";
import { useAdminAccount, useAdminRequest } from "./account-context";
import { can } from "@/core/accounts/permissions";

import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { ConfirmDialog } from "@/themes/argon/components/ui/confirm-dialog";
import { nodeSwitchGuard } from "./node-switch-guard";

type Selection = {
  local: string;
  selected: string;
  switchedPath: string | null;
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
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState("");
  const [switchedPath, setSwitchedPath] = useState<string | null>(null);
  const [nodes, setNodes] = useState<NodePresence[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let initial = local;
    try {
      const saved = allowed && sessionStorage.getItem(key);
      if (saved && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(saved))
        initial = saved;
    } catch {}
    queueMicrotask(() => setSelected(initial));
  }, [key, local, allowed]);
  const apply = useCallback(
    (id: string) => {
      setSwitchedPath(window.location.pathname);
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
  const select = (id: string) => {
    if (
      id === selected ||
      !allowed ||
      (!nodes.some((n) => n.node_id === id) && id !== local)
    )
      return;
    const guard = nodeSwitchGuard();
    if (guard.busy) return;
    if (guard.dirty) setPending(id);
    else apply(id);
  };
  if (!selected) return <AdminLoadingState label="正在打开管理节点…" />;
  return (
    <ManagedNode
      value={{ local, selected, nodes, select, error, switchedPath }}
    >
      <Fragment key={selected}>{children}</Fragment>
      <ConfirmDialog
        open={!!pending}
        title="切换管理节点？"
        description="当前页面有未保存的修改。切换后会在目标节点重新打开此页面。"
        confirmLabel="放弃修改并切换"
        onConfirm={() => true}
        onCancel={() => setPending("")}
        onConfirmed={() => {
          apply(pending);
          setPending("");
        }}
      />
    </ManagedNode>
  );
}
