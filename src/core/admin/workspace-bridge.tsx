"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { nodeSwitchGuard } from "./node-switch-guard";

export function WorkspaceBridge({
  parent,
  node,
}: {
  parent: string;
  node: string;
}) {
  const pathname = usePathname();
  useEffect(() => {
    if (window.parent === window) return;
    const report = () =>
      window.parent.postMessage(
        {
          type: "everunfold:workspace-state",
          node,
          path: location.pathname + location.search + location.hash,
          ...nodeSwitchGuard(),
        },
        parent,
      );
    const listen = (event: MessageEvent) => {
      if (
        event.origin === parent &&
        event.source === window.parent &&
        event.data?.type === "everunfold:workspace-check"
      )
        report();
    };
    report();
    window.addEventListener("everunfold:guard-changed", report);
    window.addEventListener("popstate", report);
    window.addEventListener("hashchange", report);
    window.addEventListener("message", listen);
    return () => {
      window.removeEventListener("everunfold:guard-changed", report);
      window.removeEventListener("popstate", report);
      window.removeEventListener("hashchange", report);
      window.removeEventListener("message", listen);
    };
  }, [parent, node, pathname]);
  useEffect(() => {
    // The gateway checks the original session, role, pairing epoch and node on renewal.
    if (window.parent === window) return;
    const controller = new AbortController();
    const renew = async () => {
      try {
        const response = await fetch("/__workspace/renew", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        window.parent.postMessage(
          { type: "everunfold:workspace-connection", node, online: true },
          parent,
        );
      } catch {
        if (!controller.signal.aborted)
          window.parent.postMessage(
            { type: "everunfold:workspace-connection", node, online: false },
            parent,
          );
      }
    };
    const onMessage = (event: MessageEvent) => {
      if (
        event.source === window.parent &&
        event.origin === parent &&
        event.data?.type === "everunfold:workspace-renew"
      )
        void renew();
    };
    window.addEventListener("message", onMessage);
    void renew();
    const timer = setInterval(() => {
      if (!document.hidden) void renew();
    }, 60000);
    window.addEventListener("online", renew);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("online", renew);
      window.removeEventListener("message", onMessage);
    };
  }, [parent, node]);
  return null;
}
