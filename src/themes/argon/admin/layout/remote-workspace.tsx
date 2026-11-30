"use client";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { openNodeWorkspace } from "@/core/contracts/settings";
import { useAdminRequest, useAdminAccount } from "@/core/admin/account-context";
import type { AdminPreferences } from "@/core/admin/preferences";
import { useManagedNode } from "@/core/admin/managed-node";
import {
  nodeSwitchGuard,
  useNodeSwitchGuard,
} from "@/core/admin/node-switch-guard";
import {
  readWorkspacePluginAction,
  workspacePluginMessages,
  type WorkspacePluginAction,
} from "@/core/admin/workspace-plugin-actions";
import { workspacePath } from "@/core/admin/workspace-path";
import { randomUUID } from "@/core/browser/crypto";
import { workspaceDraftBroker } from "@/core/admin/workspace-drafts";
import { UiText } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import { NodeSwitcher } from "./node-switcher";
import { AdminLoadingState } from "../components/loading-state";
import { RemotePluginAction } from "../settings/remote-plugin-action";
import { usePluginChangeToast } from "../settings/use-plugin-change-toast";
import styles from "./remote-workspace.module.css";

type Props = {
  preferences: AdminPreferences;
  children: ReactNode;
  onSignOut: () => Promise<void>;
};
type Lease = { session: string; assets: string };
export function WorkspaceSurface(props: Props) {
  const node = useManagedNode();
  if (!node || node.local === node.selected) return props.children;
  return (
    <RemoteWorkspace key={node.selected} {...props} node={node.selected} />
  );
}

function RemoteWorkspace({
  node,
  preferences,
  onSignOut,
}: Props & { node: string }) {
  const management = useManagedNode();
  const entry = management?.local;
  const { baseUrl, csrfToken } = useAdminRequest();
  const account = useAdminAccount();
  const canManagePlugins =
    account.role === "admin" && !account.must_change_password;
  const key = JSON.stringify([baseUrl, account.id, node]);
  const [broker] = useState(() => workspaceDraftBroker(key));
  useEffect(() => () => broker.close(), [broker]);
  const frame = useRef<HTMLIFrameElement>(null);
  const lease = useRef<Lease | null>(null);
  const transport = useRef<MessagePort | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [frameSwitcher, setFrameSwitcher] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState(false);
  const [guard, setGuard] = useState({ dirty: false, busy: false });
  const [pluginAction, setPluginAction] =
    useState<WorkspacePluginAction | null>();
  const pluginActionBusy = pluginAction != null;
  const channel = useRef("");
  const initial = useRef(management?.switchedPath);
  useNodeSwitchGuard(guard.dirty, guard.busy || pluginActionBusy);
  const report = useEffectEvent((path: string) => management?.reportPath(path));
  const select = useEffectEvent((target: string) => management?.select(target));
  const signOut = useEffectEvent(() => onSignOut());
  const openPluginAction = useEffectEvent((data: unknown) => {
    if (!ready || offline || error || nodeSwitchGuard().busy) return;
    const action = readWorkspacePluginAction(data, node);
    if (action) setPluginAction((previous) => previous ?? action);
  });
  const publishPluginControls = useEffectEvent(() => {
    frame.current?.contentWindow?.postMessage(
      {
        type: workspacePluginMessages.available,
        node,
        busy: pluginActionBusy,
      },
      "*",
    );
  });
  useEffect(() => {
    if (canManagePlugins && lease.current) publishPluginControls();
  }, [canManagePlugins, pluginActionBusy]);
  useEffect(() => {
    channel.current ||= randomUUID();
    const controller = new AbortController();
    const el = frame.current;
    const post = (data: object) => el?.contentWindow?.postMessage(data, "*");
    const refreshPluginCatalog = () =>
      post({ type: workspacePluginMessages.refresh, node });
    const receive = (event: MessageEvent) => {
      if (
        !el?.contentWindow ||
        event.source !== el.contentWindow ||
        event.origin !== "null"
      )
        return;
      const data = event.data;
      if (
        data?.type === "ew:connect" &&
        data.channel === channel.current &&
        lease.current
      ) {
        const port = event.ports[0];
        if (!port) return;
        if (transport.current) broker.disconnect(transport.current);
        transport.current = port;
        broker.connect(port);
        port.postMessage({
          type: "ew:lease",
          channel: channel.current,
          node,
          ...lease.current,
        });
      } else if (
        data?.node === node &&
        lease.current &&
        canManagePlugins &&
        data.type === workspacePluginMessages.check
      ) {
        publishPluginControls();
      } else if (
        data?.node === node &&
        lease.current &&
        canManagePlugins &&
        data.type === workspacePluginMessages.open
      ) {
        // The sandbox can ask to open an editor, but only the entry UI can save.
        openPluginAction(data);
      } else if (
        data?.node === node &&
        data.type === "everunfold:workspace-switcher"
      ) {
        setFrameSwitcher(data.visible === true);
        if (data.visible === true)
          post({ type: "everunfold:workspace-entry", node, entry });
      } else if (
        data?.node === node &&
        data.type === "everunfold:workspace-state"
      ) {
        setGuard({ dirty: data.dirty === true, busy: data.busy === true });
        setReady(true);
        setOffline(false);
        setError(false);
        const path = workspacePath(data.path);
        if (path) {
          report(path);
          try {
            sessionStorage.setItem(key + ":path", path);
          } catch {}
        }
      } else if (
        data?.node === node &&
        data.type === "everunfold:workspace-connection"
      ) {
        setOffline(data.online !== true);
      } else if (
        data?.node === node &&
        data.type === "everunfold:workspace-select" &&
        typeof data.target === "string"
      ) {
        select(data.target);
      } else if (
        data?.node === node &&
        data.type === "everunfold:workspace-signout"
      ) {
        void signOut();
      } else if (data?.type === "ew:error" && data.channel === channel.current)
        setError(true);
    };
    window.addEventListener("message", receive);
    window.addEventListener(
      "everunfold:workspace-updated",
      refreshPluginCatalog,
    );
    let timeout: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const { data } = await openNodeWorkspace(baseUrl, node, csrfToken, {
        signal: controller.signal,
      });
      const result = await fetch("/__workspace/open", {
        method: "POST",
        credentials: "omit",
        headers: { "x-workspace-ticket": data.ticket },
        signal: controller.signal,
        redirect: "error",
      });
      if (!result.ok) throw new Error();
      const value: Lease = await result.json();
      if (
        ![value.session, value.assets].every(
          (v) => typeof v === "string" && /^[\w-]{43}$/.test(v),
        )
      )
        throw new Error();
      if (controller.signal.aborted || !el) return;
      lease.current = value;
      let path = initial.current;
      try {
        path ||= sessionStorage.getItem(key + ":path") ?? undefined;
      } catch {}
      if (el.hasAttribute("src") && el.dataset.loaded === "yes") {
        transport.current?.postMessage({
          type: "ew:lease",
          channel: channel.current,
          node,
          ...value,
        });
        post({ type: "everunfold:workspace-renew" });
      } else {
        const url = new URL(
          workspacePath(
            path ?? location.pathname + location.search + location.hash,
          ) ?? "/admin",
          location.origin,
        );
        url.searchParams.set("__ew_frame", channel.current);
        el.src = url.href;
      }
      timeout = setTimeout(() => {
        if (el.dataset.loaded !== "yes") setError(true);
      }, 25000);
    })().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => {
      controller.abort();
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      window.removeEventListener(
        "everunfold:workspace-updated",
        refreshPluginCatalog,
      );
    };
  }, [node, entry, baseUrl, csrfToken, key, attempt, broker, canManagePlugins]);
  return (
    <main
      className={"admin-root " + styles.surface}
      data-surface="admin"
      data-admin-mode={preferences.mode}
      data-density={preferences.density}
      data-admin-motion={preferences.motion}
    >
      {(!ready || !frameSwitcher || error || offline) && (
        <header className={styles.toolbar}>
          <span>
            <UiText text="远程后台" />
          </span>
          <NodeSwitcher />
        </header>
      )}
      <div data-node-transition-content className={styles.body}>
        {(error || offline) && (
          <div role="alert" className={styles.notice}>
            <UiText
              text={
                ready
                  ? "节点连接已中断，当前编辑内容已保留。"
                  : "无法连接目标后台，请检查节点配对和内部接收地址。"
              }
            />{" "}
            <Button
              className="admin-button"
              onClick={() => {
                setError(false);
                setAttempt((v) => v + 1);
              }}
            >
              <UiText text="重新连接" />
            </Button>
          </div>
        )}
        {!ready && !error && !offline && (
          <div className={styles.waiting}>
            <AdminLoadingState label="等待远程服务器响应……" showLabel />
          </div>
        )}
        <iframe
          ref={frame}
          className={styles.frame}
          data-loaded={ready ? "yes" : "no"}
          data-ready={ready}
          inert={!ready || offline}
          title={node + " · 管理后台"}
          sandbox="allow-scripts allow-forms allow-downloads allow-popups"
          referrerPolicy="no-referrer"
        />
      </div>
      {canManagePlugins && pluginAction !== undefined && (
        <RemotePluginActions
          request={pluginAction}
          onClose={() => setPluginAction(null)}
        />
      )}
    </main>
  );
}

function RemotePluginActions({
  request,
  onClose,
}: {
  request: WorkspacePluginAction | null;
  onClose: () => void;
}) {
  // Keep the result toast visible after the single-action controller exits.
  const applyWithToast = usePluginChangeToast();
  return request ? (
    <RemotePluginAction {...{ request, onClose, applyWithToast }} />
  ) : null;
}
