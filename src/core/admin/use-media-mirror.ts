"use client";
import { useEffect, useRef, useState } from "react";
import {
  readMediaMirrorSettings,
  saveBackendPlugin,
  saveNodePlugin,
  syncMediaMirror,
  type MediaMirrorNode,
  type MediaMirrorSettingsState,
  type NodePluginChange,
} from "@/core/contracts/settings";
import { RequestError } from "@/core/http/request";
import { useAdminRequest } from "./account-context";
import { useNodeSwitchGuard } from "./node-switch-guard";

const SENDER = "core.media-mirror-sender";
const RECEIVER = "core.media-mirror";
const RECEIVER_SAVED = Symbol();

type Notice = { message: string; tone: "success" | "error" };

function actionFailure(error: unknown) {
  if (error === RECEIVER_SAVED) return "节点接收已启用，后端发送未确认。";
  if (error instanceof RequestError) {
    if (error.status === 401) return "登录已失效，请重新登录。";
    if (error.status === 403) return "没有执行此操作的权限。";
    if (error.status === 409) return "状态已变化，请核对最新配置后再操作。";
    if (error.status === 422) return "接收目录或前端资源路径无效。";
  }
  return "操作未确认，请核对最新状态。";
}

export function useMediaMirror() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [state, setState] = useState<MediaMirrorSettingsState>();
  const [generation, refresh] = useState(0);
  const [readError, setReadError] = useState("");
  const [busy, setBusy] = useState(false);
  const writing = useRef<AbortController | null>(null);
  const writeStamp = useRef(0);
  useNodeSwitchGuard(false, busy);
  useEffect(() => () => writing.current?.abort(), []);
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (loading || writing.current || document.hidden) return;
      clearTimeout(timer);
      const stamp = writeStamp.current;
      loading = true;
      try {
        const { data } = await readMediaMirrorSettings(baseUrl, {
          signal: abort.signal,
        });
        if (!abort.signal.aborted && stamp === writeStamp.current) {
          setState(data);
          setReadError("");
        }
      } catch {
        if (!abort.signal.aborted && stamp === writeStamp.current)
          setReadError("读取同步状态失败。");
      } finally {
        loading = false;
        if (!abort.signal.aborted) timer = setTimeout(() => void read(), 10000);
      }
    }
    void read();
    document.addEventListener("visibilitychange", read);
    window.addEventListener("focus", read);
    return () => {
      abort.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("focus", read);
    };
  }, [baseUrl, generation]);

  async function run(
    act: (
      snapshot: MediaMirrorSettingsState,
      signal: AbortSignal,
    ) => Promise<string>,
    changesWorkspace = false,
  ): Promise<Notice | undefined> {
    if (!state || writing.current || readError) return;
    const controller = new AbortController();
    const { signal } = controller;
    writing.current = controller;
    writeStamp.current++;
    setBusy(true);
    try {
      const message = await act(state, signal);
      if (!signal.aborted) return { message, tone: "success" };
    } catch (error) {
      if (!signal.aborted)
        return { message: actionFailure(error), tone: "error" };
    } finally {
      writing.current = null;
      if (!signal.aborted) {
        if (changesWorkspace)
          window.dispatchEvent(new Event("everunfold:workspace-updated"));
        setBusy(false);
        refresh((n) => n + 1);
      }
    }
  }

  async function updateSender(
    snapshot: MediaMirrorSettingsState,
    enabled: boolean,
    signal: AbortSignal,
  ) {
    const { data } = await saveBackendPlugin(
      baseUrl,
      SENDER,
      {
        expected_revision: snapshot.revision,
        enabled,
        include_dependencies: false,
      },
      csrfToken,
      { signal },
    );
    if (!signal.aborted)
      setState(
        (current) =>
          current && {
            ...current,
            revision: data.site_revision ?? current.revision,
            sender_enabled: data.backend_enabled?.includes(SENDER) ?? enabled,
          },
      );
  }

  function toggleSender(enabled: boolean) {
    return run(async (snapshot, signal) => {
      await updateSender(snapshot, enabled, signal);
      return enabled ? "已启用后端发送。" : "已停用后端发送。";
    }, true);
  }

  function changeReceiver(
    node: MediaMirrorNode,
    change: Pick<NodePluginChange, "enabled" | "options">,
  ) {
    const build = node.build;
    if (!build) return;
    return run(async (snapshot, signal) => {
      const { data } = await saveNodePlugin(
        baseUrl,
        node.node_id,
        RECEIVER,
        {
          source_epoch: snapshot.source_epoch,
          expected_revision: node.policy_revision,
          expected_build: build,
          ...change,
        },
        csrfToken,
        { signal },
      );
      if (signal.aborted) return "";
      setState(
        (current) =>
          current && {
            ...current,
            nodes: current.nodes.map((item) => {
              if (item.node_id !== node.node_id) return item;
              const enabled = change.enabled ?? item.receiver_enabled;
              const directory =
                data.value.plugins?.options?.[RECEIVER]?.receive_directory;
              return {
                ...item,
                receiver_enabled: enabled,
                policy_revision: data.revision,
                connection: "not_checked",
                readiness: enabled ? "awaiting_receiver" : "disabled",
                receiver_settings: change.options
                  ? {
                      receive_directory:
                        typeof directory === "string" ? directory : "",
                      public_prefix:
                        data.value.media_mirror_public_prefix ?? null,
                    }
                  : item.receiver_settings,
              };
            }),
          },
      );
      if (
        change.enabled &&
        !snapshot.sender_enabled &&
        snapshot.sender_available
      )
        await updateSender(snapshot, true, signal).catch(() => {
          throw RECEIVER_SAVED;
        });
      if (change.options) return "已保存前端接收设置。";
      return change.enabled
        ? "已启用，正在检测接收端。"
        : "已停用此节点的媒体同步。";
    }, true);
  }

  function sync(node: MediaMirrorNode) {
    return run(async (snapshot, signal) => {
      await syncMediaMirror(
        baseUrl,
        node.node_id,
        {
          source_epoch: snapshot.source_epoch,
          expected_revision: node.policy_revision,
        },
        csrfToken,
        { signal },
      );
      return "已提交同步请求，等待投递回执。";
    });
  }
  return { state, busy, readError, toggleSender, changeReceiver, sync };
}
