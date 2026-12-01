"use client";
import { useGeneralSaveSource } from "@/core/admin/general-settings/save";

import { useEffect, useState } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import {
  readFrontendNodes,
  saveNodeSiteOverrides,
  type NodeSiteOverrides,
  type PolicyState,
  type SitePreferences,
} from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import { SettingsSection, SettingsText, SettingsToggle } from "./shared";
import { AdminLoadingState } from "../components/loading-state";

const fields = [
  { key: "author_tagline", label: "作者格言", limit: 160 },
  { key: "notice_title", label: "公告标题", limit: 120 },
  { key: "notice", label: "公告内容", limit: 1000 },
] as const;

export function NodeSiteFields({ site }: { site: SitePreferences }) {
  const managed = useManagedNode(),
    node = managed?.selected;
  const online =
    !managed?.error &&
    managed?.nodes.some((n) => n.node_id === node && n.state === "online");
  const account = useAdminAccount();
  const writable = online && can(account, "settings:write");
  const { baseUrl, csrfToken } = useAdminRequest(),
    t = useT();
  const [base, setBase] = useState<PolicyState>(),
    [draft, setDraft] = useState<NodeSiteOverrides>({});
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!node) return;
    const controller = new AbortController();
    void readFrontendNodes(baseUrl, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const value = data.nodes.find((n) => n.node_id === node);
        if (!value) throw new Error("节点未登记");
        setBase(value);
        setDraft(value.value.site_overrides ?? {});
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [baseUrl, node, reload]);
  const dirty = fields.some(
    ({ key }) =>
      (draft[key] ?? null) !== (base?.value.site_overrides?.[key] ?? null),
  );
  useNodeSwitchGuard(dirty, busy);
  const hosted = useGeneralSaveSource({
    dirty,
    busy,
    invalid: !writable || !base,
    save,
    reset: () => {
      setDraft(base?.value.site_overrides ?? {});
      setMessage("");
    },
  });
  if (!node) return null;
  async function save() {
    if (!base || !writable || busy || !dirty) return;
    setBusy(true);
    setMessage("");
    try {
      const { data } = await saveNodeSiteOverrides(
        baseUrl,
        base.node_id,
        {
          source_epoch: base.source_epoch,
          expected_revision: base.revision,
          overrides: draft,
        },
        csrfToken,
      );
      setBase(data);
      setDraft(data.value.site_overrides ?? {});
      setMessage("已保存节点设置");
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "保存失败");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsSection
      id="settings-node-display"
      title="节点展示"
      description={t("当前管理 {node}。每个字段默认沿用全站值。", { node })}
    >
      {failed ? (
        <p role="alert">
          <UiText text="无法读取节点配置" />
          <Button
            className="admin-button"
            onClick={() => setReload((i) => i + 1)}
          >
            重新读取
          </Button>
        </p>
      ) : !base ? (
        <AdminLoadingState compact />
      ) : (
        <>
          {!online && (
            <p role="status">
              <UiText text="正在显示最近的节点配置，节点在线后可修改。" />
            </p>
          )}
          <fieldset
            className="admin-settings-form"
            disabled={!writable || busy}
          >
            {fields.map(({ key, label, limit }) => (
              <div key={key} className="admin-settings-field">
                <SettingsToggle
                  label={t("{field} · 使用节点值", { field: t(label) })}
                  value={draft[key] != null}
                  onChange={(enabled) =>
                    setDraft((current) => ({
                      ...current,
                      [key]: enabled ? (site[key] ?? "") : null,
                    }))
                  }
                />
                {draft[key] != null ? (
                  <SettingsText
                    label={label}
                    multiline={key === "notice"}
                    maxLength={limit}
                    value={draft[key] ?? ""}
                    onChange={(v) =>
                      setDraft((current) => ({ ...current, [key]: v }))
                    }
                  />
                ) : (
                  <small>
                    {t("沿用全站值")} · {site[key] || t("留空")}
                  </small>
                )}
              </div>
            ))}
          </fieldset>
          <div className="admin-settings-actions">
            <Button
              type="button"
              className="admin-button"
              disabled={busy}
              onClick={() => {
                setMessage("");
                setReload((i) => i + 1);
              }}
            >
              重新读取
            </Button>
            {!hosted && (
              <Button
                type="button"
                className="admin-button admin-button-primary"
                disabled={!dirty || !writable || busy}
                onClick={() => void save()}
              >
                {t("保存到 {node}", { node })}
              </Button>
            )}
          </div>
          {message && <small role="status">{message}</small>}
        </>
      )}
    </SettingsSection>
  );
}
