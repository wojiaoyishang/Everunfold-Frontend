"use client";
import { useEffect, useRef, useState } from "react";
import {
  readMediaMirrorConfiguration,
  readMediaMirrorProgress,
  saveBackendPlugin,
  saveNodePlugin,
  startMediaMirrorFullSync,
  syncMediaMirror,
  type MediaMirrorNode,
  type MediaMirrorProgressNode,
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
type ReadFailure = { message: string; automatic: boolean };
type MirrorNode = Omit<MediaMirrorNode, "receiver_settings"> &
  Partial<
    Pick<
      MediaMirrorProgressNode,
      "full_sync" | "default_receive_directory" | "effective_receive_directory"
    >
  > & {
    receiver_settings: MediaMirrorNode["receiver_settings"] | null;
  };
type MirrorState = Omit<
  MediaMirrorSettingsState,
  "sender_settings" | "nodes"
> & {
  sender_settings: MediaMirrorSettingsState["sender_settings"] | null;
  nodes: MirrorNode[];
};

export function isFullSyncActive(progress: MirrorNode["full_sync"]) {
  return progress?.status === "queued" || progress?.status === "running";
}

function readFailure(error: unknown): ReadFailure {
  if (error instanceof RequestError) {
    if (error.kind === "invalid")
      return {
        message: "媒体同步接口响应异常，请检查后台是否已更新。",
        automatic: false,
      };
    if (error.status === 401)
      return { message: "登录已失效，请重新登录。", automatic: false };
    if (error.status === 403)
      return { message: "没有读取媒体同步状态的权限。", automatic: false };
    if (error.status === 404)
      return { message: "当前后端未提供媒体同步接口。", automatic: false };
  }
  return { message: "读取同步状态失败。", automatic: true };
}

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

export function useMediaMirror(selected?: string) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [state, setState] = useState<MirrorState>();
  const [generation, setGeneration] = useState(0);
  const [readError, setReadError] = useState<ReadFailure>();
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef<AbortController | null>(null);
  const writeStamp = useRef(0);
  useNodeSwitchGuard(false, busy);
  useEffect(() => () => writing.current?.abort(), []);
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    let suspended = false;
    let progressSupported = !!selected;
    let pollDelay = 10_000;
    let timer: ReturnType<typeof setTimeout>;
    async function readState() {
      if (selected && progressSupported) {
        try {
          const { data } = await readMediaMirrorProgress(baseUrl, selected, {
            signal: abort.signal,
          });
          return data;
        } catch (error) {
          if (
            !(error instanceof RequestError) ||
            error.status === undefined ||
            ![404, 405, 501].includes(error.status)
          )
            throw error;
          progressSupported = false;
        }
      }
      const { data } = await readMediaMirrorConfiguration(
        baseUrl,
        { view: "configuration" },
        { signal: abort.signal },
      );
      return data;
    }
    async function read() {
      if (loading || suspended || writing.current || document.hidden) return;
      clearTimeout(timer);
      const stamp = writeStamp.current;
      loading = true;
      setChecking(true);
      try {
        const data = await readState();
        if (!abort.signal.aborted && stamp === writeStamp.current) {
          const next: MirrorState =
            "sender_settings" in data
              ? data
              : {
                  ...data,
                  sender_settings: null,
                  nodes: data.nodes.map((node) => ({
                    ...node,
                    receiver_settings: null,
                    paths_configurable: false,
                  })),
                };
          pollDelay = isFullSyncActive(
            next.nodes.find((node) => node.node_id === selected)?.full_sync,
          )
            ? 3_000
            : 10_000;
          setState(next);
          setReadError(undefined);
        }
      } catch (error) {
        if (!abort.signal.aborted && stamp === writeStamp.current) {
          const failure = readFailure(error);
          suspended = !failure.automatic;
          pollDelay = 10_000;
          setReadError(failure);
        }
      } finally {
        loading = false;
        if (!abort.signal.aborted) {
          setChecking(false);
          if (!suspended) timer = setTimeout(() => void read(), pollDelay);
        }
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
  }, [baseUrl, generation, selected]);

  function refresh() {
    setGeneration((n) => n + 1);
  }

  async function run(
    act: (snapshot: MirrorState, signal: AbortSignal) => Promise<string>,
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
        refresh();
      }
    }
  }

  async function updateSender(
    snapshot: MirrorState,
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
    node: MirrorNode,
    change: Pick<NodePluginChange, "enabled" | "options">,
  ) {
    const build = node.build;
    if (!build || (change.options && !node.paths_configurable)) return;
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

  function sync(node: MirrorNode) {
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

  function fullSync(node: MirrorNode, requestId: string) {
    if (node.full_sync === undefined || isFullSyncActive(node.full_sync))
      return;
    return run(async (snapshot, signal) => {
      const { data } = await startMediaMirrorFullSync(
        baseUrl,
        node.node_id,
        {
          source_epoch: snapshot.source_epoch,
          expected_revision: node.policy_revision,
          request_id: requestId,
        },
        csrfToken,
        { signal },
      );
      if (!signal.aborted)
        setState(
          (current) =>
            current && {
              ...current,
              nodes: current.nodes.map((item) =>
                item.node_id === node.node_id
                  ? { ...item, full_sync: data.progress }
                  : item,
              ),
            },
        );
      return data.created ? "已提交全量同步请求。" : "已取得全量同步记录。";
    });
  }

  return {
    state,
    busy,
    checking,
    readError,
    refresh,
    toggleSender,
    changeReceiver,
    sync,
    fullSync,
  };
}
