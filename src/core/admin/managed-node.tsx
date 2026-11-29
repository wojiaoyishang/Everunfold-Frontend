"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  Fragment,
  type ReactNode,
} from "react";
import { readNodePresence, type NodePresence } from "@/core/contracts/settings";
import { useAdminAccount, useAdminRequest } from "./account-context";
import { can } from "@/core/accounts/permissions";

import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { ConfirmDialog } from "@/themes/argon/components/ui/confirm-dialog";
import type { AdminPreferences } from "./preferences";
import { resolveMotion } from "@/core/browser/motion-policy";
import { nodeSwitchGuard } from "./node-switch-guard";

type Selection = {
  local: string;
  selected: string;
  switchedPath: string | null;
  nodes: NodePresence[];
  select: (id: string) => void;
  workspaceReady: (id: string) => void;
  error: boolean;
};
const ManagedNode = createContext<Selection | null>(null);
export const useManagedNode = () => useContext(ManagedNode);
export function ManagedNodeProvider({
  local,
  storageKey,
  preferences,
  children,
}: {
  local: string;
  storageKey: string;
  preferences: AdminPreferences;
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
  const frame = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const [transition, setTransition] = useState<{
    node: string;
    phase: "leaving" | "loading" | "entering";
    height: number;
  } | null>(null);
  const apply = (node: string) => {
    setTransition({
      node,
      phase: "leaving",
      height: frame.current?.offsetHeight ?? 0,
    });
  };
  const workspaceReady = useCallback((node: string) => {
    setTransition((current) =>
      current?.phase === "loading" && current.node === node
        ? { ...current, phase: "entering" }
        : current,
    );
  }, []);
  useLayoutEffect(() => {
    if (!transition || transition.phase === "loading") return;
    const leaving = transition.phase === "leaving";
    const animate = resolveMotion(
      preferences.motion,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    const animation =
      animate && cover.current?.animate
        ? cover.current.animate(
            [{ opacity: leaving ? 0 : 1 }, { opacity: leaving ? 1 : 0 }],
            {
              duration: leaving ? 150 : 210,
              easing: leaving ? "ease-in" : "ease-out",
              fill: "both",
            },
          )
        : undefined;
    let active = true;
    const finish = () => {
      if (!active) return;
      if (leaving) {
        setSwitchedPath(window.location.pathname);
        setSelected(transition.node);
        try {
          sessionStorage.setItem(key, transition.node);
        } catch {}
        setTransition({ ...transition, phase: "loading" });
      } else {
        setTransition(null);
      }
    };
    (animation?.finished ?? Promise.resolve()).then(finish, finish);
    return () => {
      active = false;
      animation?.cancel();
    };
  }, [transition, preferences.motion, key]);
  useLayoutEffect(() => {
    if (!transition && switchedPath && document.activeElement === document.body)
      document
        .getElementById("admin-managed-node")
        ?.focus({ preventScroll: true });
  }, [transition, switchedPath]);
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
      transition ||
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
      value={{
        local,
        selected,
        nodes,
        select,
        error,
        switchedPath,
        workspaceReady,
      }}
    >
      <div
        ref={frame}
        inert={!!transition}
        aria-busy={!!transition}
        style={transition ? { minHeight: transition.height } : undefined}
      >
        <Fragment key={selected}>{children}</Fragment>
      </div>
      {transition && (
        <div
          ref={cover}
          className="admin-root admin-node-transition"
          data-surface="admin"
          data-admin-mode={preferences.mode}
          data-admin-motion={preferences.motion}
        >
          {transition.phase !== "leaving" && (
            <div
              className="admin-node-transition-progress"
              data-entering={transition.phase === "entering" || undefined}
            >
              <AdminLoadingState
                label={`正在载入 ${transition.node} 的工作区…`}
                compact
              />
            </div>
          )}
        </div>
      )}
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
