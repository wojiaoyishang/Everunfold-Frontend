"use client";
import { useId, useLayoutEffect } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import { useT } from "@/core/i18n/provider";
import {
  pluginChangeNotice,
  pluginChangeProgress,
  type usePluginChange,
} from "@/core/plugins/use-plugin-change";
import { useToast } from "../../components/ui/toast/toast-provider";

export function usePluginChangeToast() {
  const t = useT();
  const toast = useToast();
  const id = useId();
  const { baseUrl } = useAdminRequest();
  useLayoutEffect(() => () => toast.remove(id), [toast, id, baseUrl]);

  return (change: ReturnType<typeof usePluginChange>, node: string) => {
    const placement = { id, placement: "top-center" } as const;
    return change.apply(
      (phase, workers) => {
        toast.show({
          ...placement,
          title: t(pluginChangeProgress[phase]),
          description: workers
            ? t("已确认 {ready}/{total} 个工作进程", workers)
            : undefined,
          tone: "loading",
          duration: 0,
          dismissible: false,
        });
      },
      (result) => {
        if ("error" in result) {
          toast.show({
            ...placement,
            title: result.error,
            tone: "error",
            duration: 7500,
          });
          return;
        }
        const { outcome } = result;
        const waiting = outcome === "pending" || outcome === "blocked";
        toast.show({
          ...placement,
          title: t(pluginChangeNotice[outcome], { node }),
          tone: waiting ? "info" : "success",
          duration: waiting ? 7500 : 4500,
        });
      },
    );
  };
}
