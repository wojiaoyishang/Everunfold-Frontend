"use client";
import { AdminPageHeading } from "@/themes/argon/admin/components/page-heading";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { SenderSettings } from "@/themes/argon/admin/settings/mirror-sender";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { UiText } from "@/core/i18n/provider";

export default function Page() {
  const { backendPlugins, components, loading } = useAdminPluginRuntime();
  const sender = backendPlugins?.includes("core.media-mirror-sender");
  const Receiver =
    components.get("core.media-mirror")?.["core.media-mirror.settings"];
  return (
    <div className="admin-settings-page admin-density-controls">
      <AdminPageHeading title="媒体镜像" />
      {sender && <SenderSettings />}
      {Receiver && <Receiver />}
      {!sender &&
        !Receiver &&
        (loading ? (
          <AdminLoadingState compact />
        ) : (
          <p className="admin-settings-hint">
            <UiText
              text={
                backendPlugins === null
                  ? "暂时无法读取已启用的后端插件。"
                  : "当前工作区未启用媒体镜像。"
              }
            />
          </p>
        ))}
    </div>
  );
}
