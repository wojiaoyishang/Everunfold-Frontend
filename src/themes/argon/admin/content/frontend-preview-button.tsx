"use client";

import { useEffect, useRef, useState } from "react";
import type { DraftDetail } from "@/core/contracts/content-admin";
import { contentPreviewPath } from "@/core/content-management/preview";
import { useToast } from "../../components/ui/toast/toast-provider";
import { PreviewAction } from "../components/preview-action";
import { livePreviewPath } from "@/core/preview/routes";

export function FrontendPreviewButton({
  needsSave,
  onActivate,
  disabled,
  prepare,
  mode = "preview",
}: {
  mode?: "preview" | "live";
  needsSave: boolean;
  disabled: boolean;
  onActivate?: () => void;
  prepare: () => Promise<DraftDetail | null>;
}) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const opening = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const open = async () => {
    if (opening.current) return;
    onActivate?.();
    // Reserve the tab in the click gesture; only navigate after a confirmed draft save.
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      toast.show({
        id: "content:preview",
        title: "请允许此站点打开新标签页后重试。",
        tone: "error",
      });
      return;
    }
    popup.opener = null;
    opening.current = true;
    setPending(true);
    try {
      const draft = await prepare();
      if (!draft) {
        popup.close();
        return;
      }
      popup.location.replace(
        mode === "live" &&
          (draft.type_id === "article" || draft.type_id === "shuoshuo")
          ? livePreviewPath(draft.type_id, draft.id)
          : contentPreviewPath(draft.type_id, draft.id),
      );
    } catch {
      popup.close();
      toast.show({
        id: "content:preview",
        title: "未能打开前台预览，请重试。",
        tone: "error",
      });
    } finally {
      opening.current = false;
      if (mounted.current) setPending(false);
    }
  };
  return (
    <PreviewAction
      icon={pending ? "refresh" : mode === "live" ? "sidebar" : "external"}
      label={
        pending
          ? "正在准备预览"
          : mode === "live"
            ? "打开实时编辑"
            : needsSave
              ? "保存草稿并预览"
              : "预览已保存版本"
      }
      description={
        mode === "live" ? "在独立窗口打开已保存版本并编辑" : undefined
      }
      disabled={disabled || pending}
      aria-busy={pending}
      onClick={() => void open()}
    />
  );
}
