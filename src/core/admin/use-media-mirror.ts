"use client";
import { useEffect, useRef, useState } from "react";
import {
  readMediaMirrorSettings,
  saveBackendPlugin,
  saveNodePlugin,
  syncMediaMirror,
  type MediaMirrorNode,
  type MediaMirrorSettingsState,
} from "@/core/contracts/settings";
import { useAdminRequest } from "./account-context";
import { useNodeSwitchGuard } from "./node-switch-guard";

export function useMediaMirror() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [state, setState] = useState<MediaMirrorSettingsState>();
  const [generation, refresh] = useState(0);
  const [readError, setReadError] = useState("");
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  useNodeSwitchGuard(false, busy);
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (loading || document.hidden) return;
      clearTimeout(timer);
      loading = true;
      try {
        const { data } = await readMediaMirrorSettings(baseUrl, {
          signal: abort.signal,
        });
        if (!abort.signal.aborted) {
          setState(data);
          setReadError("");
        }
      } catch (error) {
        if (!abort.signal.aborted)
          setReadError(
            error instanceof Error ? error.message : "读取同步状态失败",
          );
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

  async function act(node: MediaMirrorNode, enabled?: boolean) {
    if (!state || !node.build || writing.current || readError) return;
    writing.current = true;
    setBusy(true);
    setMessage("");
    setActionError("");
    let receiverChanged = false;
    try {
      if (enabled === undefined) {
        await syncMediaMirror(
          baseUrl,
          node.node_id,
          {
            source_epoch: state.source_epoch,
            expected_revision: node.policy_revision,
          },
          csrfToken,
        );
        setMessage("已提交同步请求，等待投递回执。");
      } else {
        if (node.receiver_enabled !== enabled) {
          await saveNodePlugin(
            baseUrl,
            node.node_id,
            "core.media-mirror",
            {
              source_epoch: state.source_epoch,
              expected_revision: node.policy_revision,
              expected_build: node.build,
              enabled,
            },
            csrfToken,
          );
          receiverChanged = true;
        }
        if (enabled && !state.sender_enabled)
          await saveBackendPlugin(
            baseUrl,
            "core.media-mirror-sender",
            {
              expected_revision: state.revision,
              enabled: true,
              include_dependencies: false,
            },
            csrfToken,
          );
        setMessage(
          enabled ? "已启用，正在检测接收端。" : "已停用此节点的媒体同步。",
        );
      }
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "操作未确认，请核对最新状态。";
      setActionError(
        (receiverChanged ? "节点接收设置已保存。发送端未确认：" : "") + detail,
      );
    } finally {
      if (enabled !== undefined)
        window.dispatchEvent(new Event("everunfold:workspace-updated"));
      writing.current = false;
      setBusy(false);
      refresh((n) => n + 1);
    }
  }
  return { state, busy, readError, actionError, message, act };
}
