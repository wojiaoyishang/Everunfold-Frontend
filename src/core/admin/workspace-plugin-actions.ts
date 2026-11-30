"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const workspacePluginMessages = {
  check: "everunfold:workspace-plugin-check",
  available: "everunfold:workspace-plugin-available",
  open: "everunfold:workspace-plugin-open",
  refresh: "everunfold:workspace-plugin-refresh",
} as const;

export type WorkspacePluginAction = {
  action: "enable" | "disable" | "configure";
  targetNode: string;
  pluginId: string;
};

export function readWorkspacePluginAction(
  value: unknown,
  sourceNode: string,
): WorkspacePluginAction | undefined {
  if (!value || typeof value !== "object") return;
  const { type, node, action, targetNode, pluginId } = value as Record<
    string,
    unknown
  >;
  if (
    type !== workspacePluginMessages.open ||
    node !== sourceNode ||
    (action !== "enable" && action !== "disable" && action !== "configure") ||
    typeof targetNode !== "string" ||
    targetNode === sourceNode ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(targetNode) ||
    typeof pluginId !== "string" ||
    !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(pluginId)
  )
    return;
  return { action, targetNode, pluginId };
}

export function useWorkspacePluginActions(
  node: string | undefined,
  parent: string | null | undefined,
  refresh: () => Promise<void>,
) {
  const scope = JSON.stringify([node, parent]);
  const [controls, setControls] = useState<{ scope: string; busy: boolean }>();
  const trigger = useRef<HTMLElement | null>(null);
  const busy = controls?.scope === scope && controls.busy;
  useEffect(() => {
    if (!node || !parent || window.parent === window) return;
    const receive = (event: MessageEvent) => {
      if (
        event.source !== window.parent ||
        event.origin !== parent ||
        event.data?.node !== node
      )
        return;
      if (event.data.type === workspacePluginMessages.available)
        setControls({ scope, busy: event.data.busy === true });
      else if (event.data.type === workspacePluginMessages.refresh)
        void refresh();
    };
    window.addEventListener("message", receive);
    window.parent.postMessage(
      { type: workspacePluginMessages.check, node },
      parent,
    );
    return () => window.removeEventListener("message", receive);
  }, [node, parent, refresh, scope]);

  useLayoutEffect(() => {
    if (busy) return;
    const element = trigger.current;
    trigger.current = null;
    // The entry dialog can restore its iframe, but cannot focus a control inside it.
    if (
      element?.isConnected &&
      document.hasFocus() &&
      (document.activeElement === document.body ||
        document.activeElement === document.documentElement)
    )
      element.focus({ preventScroll: true });
  }, [busy, scope]);

  if (!node || !parent || controls?.scope !== scope) return { busy: false };
  return {
    busy,
    request: (request: WorkspacePluginAction) => {
      if (busy) return;
      trigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      window.parent.postMessage(
        { ...request, type: workspacePluginMessages.open, node },
        parent,
      );
    },
  };
}
