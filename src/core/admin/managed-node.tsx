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
import { useDocumentAwareRouter } from "@/core/navigation/document-mode";
import {
  AdminEntryNodeContext,
  rememberAdminEntryNode,
} from "./entry-preference";
import { workspacePath } from "./workspace-path";
import { readNodePresence, type NodePresence } from "@/core/contracts/settings";
import { useAdminAccount, useAdminRequest } from "./account-context";
import { can } from "@/core/accounts/permissions";

import { ConfirmDialog } from "@/themes/argon/components/ui/confirm-dialog";
import type { AdminPreferences } from "./preferences";
import { resolveMotion } from "@/core/browser/motion-policy";
import { nodeSwitchGuard } from "./node-switch-guard";

type Selection = {
  local: string;
  pinned: boolean;
  parentOrigin: string | null;
  selected: string;
  switchedPath: string | null;
  reportPath: (path: string) => void;
  nodes: NodePresence[];
  select: (id: string) => void;
  error: boolean;
};
const noEntryNodes: readonly string[] = [];
const ManagedNode = createContext<Selection | null>(null);
export const useManagedNode = () => useContext(ManagedNode);
export function ManagedNodeProvider({
  local,
  entryNodes = noEntryNodes,
  parentOrigin = null,
  storageKey,
  preferences,
  children,
}: {
  local: string;
  entryNodes?: readonly string[];
  parentOrigin?: string | null;
  storageKey: string;
  preferences: AdminPreferences;
  children: ReactNode;
}) {
  const router = useDocumentAwareRouter();
  const pinned = !!parentOrigin;
  const remotePath = useRef<string | null>(null);
  const reportPath = useCallback((value: string) => {
    remotePath.current = workspacePath(value);
  }, []);
  const { baseUrl } = useAdminRequest();
  const allowed = can(useAdminAccount(), "settings:read");
  const key = storageKey + ".managed-node";
  // This provider mounts after client-side authentication and is keyed by account.
  const [savedNode, setSavedNode] = useState<string | null>(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (!saved || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(saved))
        return null;
      // The entry document reached the requested node. Only restore a paired-only
      // workspace when this history entry actually opened it under this account.
      if (
        entryNodes.length &&
        (entryNodes.includes(saved) ||
          history.state?.everunfoldWorkspace !== saved)
      )
        return null;
      return saved;
    } catch {}
    return null;
  });
  const selected = allowed && !pinned ? (savedNode ?? local) : local;
  const [pending, setPending] = useState("");
  const [switchedPath, setSwitchedPath] = useState<string | null>(null);
  const [nodes, setNodes] = useState<NodePresence[]>([]);
  const [error, setError] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const [transition, setTransition] = useState<{
    node: string;
    phase: "leaving" | "entering";
  } | null>(null);
  const apply = (node: string) => setTransition({ node, phase: "leaving" });
  useLayoutEffect(() => {
    if (!transition) return;
    const leaving = transition.phase === "leaving";
    const animate = resolveMotion(
      preferences.motion,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    const content = frame.current?.querySelector<HTMLElement>(
      "[data-node-transition-content]",
    );
    const animation =
      animate && content?.animate
        ? content.animate(
            [{ opacity: leaving ? 1 : 0 }, { opacity: leaving ? 0 : 1 }],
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
        const currentPath =
          window.location.pathname +
          window.location.search +
          window.location.hash;
        const nextPath =
          remotePath.current ?? workspacePath(currentPath) ?? "/admin";
        remotePath.current = null;

        try {
          sessionStorage.setItem(key, transition.node);
        } catch {}
        if (entryNodes.includes(transition.node)) {
          const destination = new URL(nextPath, window.location.origin);
          destination.searchParams.set("__ew_node", transition.node);
          rememberAdminEntryNode(transition.node);
          setTransition(null);
          window.location.assign(destination.href);
          return;
        }
        if (entryNodes.length) {
          history.replaceState(
            { ...history.state, everunfoldWorkspace: transition.node },
            "",
          );
        }
        setSwitchedPath(nextPath);
        if (transition.node === local && currentPath !== nextPath)
          router.replace(nextPath);
        setSavedNode(transition.node);
        setTransition({ ...transition, phase: "entering" });
      } else {
        setTransition(null);
      }
    };
    (animation?.finished ?? Promise.resolve()).then(finish, finish);
    return () => {
      active = false;
      animation?.cancel();
    };
  }, [transition, preferences.motion, entryNodes, key, local, router]);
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
            headers: { Accept: "application/json; connection-ip=1" },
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
    if (transition || id === selected || !allowed) return;
    const guard = nodeSwitchGuard();
    if (guard.busy) return;
    if (parentOrigin) {
      window.parent.postMessage(
        { type: "everunfold:workspace-select", node: local, target: id },
        parentOrigin,
      );
      return;
    }
    if (!nodes.some((n) => n.node_id === id) && id !== local) return;
    if (guard.dirty) setPending(id);
    else apply(id);
  };
  return (
    <ManagedNode
      value={{
        local,
        pinned,
        parentOrigin,
        selected,
        nodes,
        select,
        error,
        switchedPath,
        reportPath,
      }}
    >
      <AdminEntryNodeContext
        value={!pinned && entryNodes.includes(local) ? local : null}
      >
        <div ref={frame} inert={!!transition} aria-busy={!!transition}>
          <Fragment key={selected}>{children}</Fragment>
        </div>
      </AdminEntryNodeContext>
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
