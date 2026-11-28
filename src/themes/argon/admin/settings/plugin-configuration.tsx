"use client";
import { CdnSettingsPage, SenderSettings } from "@/sdk/site-settings";
import { useState } from "react";
import { Modal } from "../../components/ui/modal";
import { Button } from "../../components/ui/primitives";
import { Icon } from "../../components/icon";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount } from "@/core/admin/account-context";
import { UiText } from "@/core/i18n/provider";
import { OptionalPluginBoundary } from "@/core/plugins/runtime/optional-component";
import {
  PluginAdminSettings,
  useHasPluginAdminSettings,
} from "@/core/plugins/admin-settings";
import styles from "./plugins.module.css";
export function PluginConfiguration({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const hasSettings = useHasPluginAdminSettings(id);
  const writable = can(useAdminAccount(), "settings:write");
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const SiteForm =
    id === "core.media-mirror-sender"
      ? SenderSettings
      : id === "core.cdn"
        ? CdnSettingsPage
        : null;
  if ((!SiteForm && !hasSettings) || !writable) return null;
  const close = () => setClosing(true);
  return (
    <>
      <Button
        className="admin-button"
        onClick={() => {
          setClosing(false);
          setOpen(true);
        }}
      >
        <Icon name="settings" />
        <UiText text="站点配置" />
      </Button>
      {open && (
        <Modal
          title={title}
          className={`admin-density-controls ${styles.configurationDialog}`}
          closeLabel="关闭插件配置"
          closing={closing}
          onClose={close}
          onExited={() => setOpen(false)}
        >
          <div className={styles.configurationBody}>
            <OptionalPluginBoundary
              fallback={
                <p role="alert">
                  <UiText text="暂时无法打开插件配置。" />
                </p>
              }
            >
              {SiteForm ? (
                <SiteForm />
              ) : (
                <PluginAdminSettings pluginId={id} onClose={close} />
              )}
            </OptionalPluginBoundary>
          </div>
        </Modal>
      )}
    </>
  );
}
