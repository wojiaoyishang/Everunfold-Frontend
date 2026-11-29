"use client";
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { openNodeWorkspace } from "@/core/contracts/settings";
import { useAdminRequest, useAdminAccount } from "@/core/admin/account-context";
import type { AdminPreferences } from "@/core/admin/preferences";
import { useManagedNode } from "@/core/admin/managed-node";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { workspacePath } from "@/core/admin/workspace-path";
import { RequestError } from "@/core/http/request";
import { UiText } from "@/core/i18n/provider";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Button } from "../../components/ui/primitives";
import { NodeSwitcher } from "./node-switcher";
import { AdminLoadingState } from "../components/loading-state";
import styles from "./remote-workspace.module.css";

export function WorkspaceSurface({
  children,
  onSignOut,
  preferences,
}: {
  preferences: AdminPreferences;
  children: ReactNode;
  onSignOut: () => Promise<void>;
}) {
  const node = useManagedNode();
  if (!node || node.local === node.selected) return children;
  return (
    <RemoteWorkspace
      key={node.selected}
      node={node.selected}
      preferences={preferences}
      onSignOut={onSignOut}
    />
  );
}

function submitTicket(
  target: string,
  origin: string,
  ticket: string,
  path: string,
) {
  const form = document.createElement("form");
  form.method = "POST";
  form.target = target;
  form.action = origin + "/__workspace/open";
  for (const [name, value] of Object.entries({ ticket, path })) {
    const input = document.createElement("input");
    Object.assign(input, { type: "hidden", name, value });
    form.append(input);
  }
  form.hidden = true;
  document.body.append(form);
  try {
    form.submit();
  } finally {
    form.remove();
  }
}

function RemoteWorkspace({
  node,
  onSignOut,
  preferences,
}: {
  preferences: AdminPreferences;
  node: string;
  onSignOut: () => Promise<void>;
}) {
  const management = useManagedNode();
  const { baseUrl, csrfToken } = useAdminRequest();
  const account = useAdminAccount();
  const key = [baseUrl, account.id, node, "workspace-path"].join("/");
  const frame = useRef<HTMLIFrameElement>(null);
  const name = "everunfold-workspace-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const origin = useRef("");
  const path = useRef("");
  const renewal = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(true);
  const [guard, setGuard] = useState({ dirty: false, busy: false });
  useNodeSwitchGuard(guard.dirty, guard.busy);
  const restoreSession = useRef(false);
  const approvedOrigin = useRef("");
  const [replacement, setReplacement] = useState("");
  const allowReplacement = useEffectEvent((next: string) => {
    if (guard.busy) {
      setError("工作区域名已变更，请在当前操作结束后重新连接。");
      return false;
    }
    if (guard.dirty && approvedOrigin.current !== next) {
      setReplacement(next);
      return false;
    }
    return true;
  });
  const initialPath = useRef(management?.switchedPath);
  const actions = useRef(management);
  useEffect(() => {
    actions.current = management;
  }, [management]);
  const signOut = useRef(onSignOut);
  useEffect(() => {
    signOut.current = onSignOut;
  }, [onSignOut]);
  useEffect(() => {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    const receive = (event: MessageEvent) => {
      const data = event.data;
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== origin.current ||
        !data ||
        data.node !== node
      )
        return;
      if (
        data.type === "everunfold:workspace-state" &&
        typeof data.busy === "boolean" &&
        typeof data.dirty === "boolean"
      ) {
        clearTimeout(timeout);
        setGuard({ dirty: data.dirty, busy: data.busy });
        setReady(true);
        setError("");
        const nextPath = workspacePath(data.path);
        if (nextPath) {
          path.current = nextPath;
          actions.current?.reportPath(nextPath);
          try {
            sessionStorage.setItem(key, path.current);
          } catch {}
        }
      } else if (data.type === "everunfold:workspace-connection") {
        setConnected(data.online === true);
        if (data.online === true) {
          restoreSession.current = false;
          setError("");
        }
      } else if (
        data.type === "everunfold:workspace-select" &&
        typeof data.target === "string"
      ) {
        actions.current?.select(data.target);
      } else if (data.type === "everunfold:workspace-signout") {
        void signOut.current();
      }
    };
    window.addEventListener("message", receive);
    async function open() {
      try {
        const { data } = await openNodeWorkspace(baseUrl, node, csrfToken, {
          signal: controller.signal,
          timeoutMs: 15000,
        });
        if (controller.signal.aborted) return;
        const gateway = new URL(data.origin);
        if (
          gateway.origin !== data.origin ||
          gateway.origin === location.origin ||
          !["https:", "http:"].includes(gateway.protocol)
        )
          throw new Error();
        if (origin.current && origin.current !== gateway.origin) {
          if (!allowReplacement(gateway.origin)) return;
          restoreSession.current = false;
          setReady(false);
          setConnected(true);
          setGuard({ dirty: false, busy: false });
        }
        approvedOrigin.current = "";
        origin.current = gateway.origin;
        let initial = path.current || initialPath.current;
        try {
          initial ||= sessionStorage.getItem(key) ?? "";
        } catch {}
        initial ||= location.pathname + location.search + location.hash;
        if (restoreSession.current && renewal.current) {
          submitTicket(
            renewal.current.name,
            gateway.origin,
            data.ticket,
            "/__workspace/renew",
          );
          return;
        }
        submitTicket(
          name,
          gateway.origin,
          data.ticket,
          workspacePath(initial) ?? "/admin",
        );
        timeout = setTimeout(
          () =>
            setError(
              "目标后台未响应。请检查工作区域名、HTTPS 反代和浏览器 Cookie 设置。",
            ),
          20000,
        );
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof RequestError && e.code === 40927
              ? "请在入口站点的「设置 → 节点状态与维护」或后端 /_nodes 中配置远程后台工作区域名模板。"
              : "无法连接目标后台，请检查节点配对和内部接收地址。",
          );
      }
    }
    void open();
    return () => {
      controller.abort();
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
    };
  }, [attempt, baseUrl, csrfToken, node, key, name]);
  const state = management?.nodes.find((n) => n.node_id === node)?.state;
  const offline =
    !connected ||
    ["offline", "disabled", "rejected", "unconfigured"].includes(state ?? "");
  return (
    <main
      className={"admin-root " + styles.surface}
      data-surface="admin"
      data-admin-mode={preferences.mode}
      data-density={preferences.density}
      data-motion={preferences.motion}
    >
      <ConfirmDialog
        open={!!replacement}
        title="在新域名重新打开工作区？"
        description="工作区域名已变更。重新打开会放弃当前页面未保存的修改。"
        confirmLabel="放弃修改并重新打开"
        onCancel={() => setReplacement("")}
        onConfirm={() => true}
        onConfirmed={() => {
          approvedOrigin.current = replacement;
          setReplacement("");
          setAttempt((value) => value + 1);
        }}
      />
      <header className={styles.toolbar}>
        <span>
          <UiText text="远程后台" />
        </span>
        <NodeSwitcher />
      </header>
      <div data-node-transition-content className={styles.body}>
        {ready && offline && (
          <div className={styles.notice} role="status">
            <UiText text="节点连接已中断，当前编辑内容已保留。" />
            <Button
              className="admin-button"
              onClick={() => {
                restoreSession.current = true;
                setAttempt((v) => v + 1);
              }}
            >
              <UiText text="重新连接" />
            </Button>
          </div>
        )}
        <iframe
          hidden
          ref={renewal}
          name={name + "-renew"}
          title="工作区会话续期"
          referrerPolicy="no-referrer"
          onLoad={() => {
            if (restoreSession.current && origin.current)
              frame.current?.contentWindow?.postMessage(
                { type: "everunfold:workspace-renew" },
                origin.current,
              );
          }}
        />
        {error && (
          <div role="alert" className={styles.notice}>
            <UiText text={error} />{" "}
            <Button
              className="admin-button"
              onClick={() => {
                setError("");
                setAttempt((v) => v + 1);
              }}
            >
              <UiText text="重新连接" />
            </Button>
          </div>
        )}
        {!ready && !error && (
          <AdminLoadingState label="正在连接目标后台…" compact />
        )}
        <iframe
          ref={frame}
          className={styles.frame}
          data-ready={ready}
          inert={!ready || offline}
          title={node + " · 管理后台"}
          name={name}
          sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          onLoad={() => {
            if (origin.current)
              frame.current?.contentWindow?.postMessage(
                { type: "everunfold:workspace-check" },
                origin.current,
              );
          }}
        />
      </div>
    </main>
  );
}
