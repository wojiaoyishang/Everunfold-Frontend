"use client";
import { useState } from "react";
import { Modal } from "../../components/ui/modal";
import { UiText } from "@/core/i18n/provider";
import { OptionalPluginBoundary } from "@/core/plugins/runtime/optional-component";
import { PluginAdminSettings } from "@/core/plugins/admin-settings";
import styles from "./plugins.module.css";
export function PluginConfiguration({
  id,
  title,
  onClose,
}: {
  id: string;
  title: string;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const close = () => setClosing(true);
  return (
    <Modal
      title={title}
      className={`admin-density-controls ${styles.configurationDialog}`}
      closeLabel="关闭插件配置"
      closing={closing}
      onClose={close}
      onExited={onClose}
    >
      <div className={styles.configurationBody}>
        <OptionalPluginBoundary
          fallback={
            <p role="alert">
              <UiText text="暂时无法打开插件配置。" />
            </p>
          }
        >
          <PluginAdminSettings pluginId={id} onClose={close} />
        </OptionalPluginBoundary>
      </div>
    </Modal>
  );
}
