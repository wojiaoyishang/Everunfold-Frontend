"use client";
import { useId, useState } from "react";
import dynamic from "next/dynamic";
import type {
  FrontendPluginInfo,
  NodeExtensionInventory,
} from "@/core/contracts/settings";
import { RequestError } from "@/core/http/request";
import { saveNodePlugin } from "@/core/contracts/settings";
import { useAdminRequest } from "@/core/admin/account-context";
import { UiText, useT } from "@/core/i18n/provider";
import { Button, Form, TextField } from "../../components/ui/primitives";
import { Modal } from "../../components/ui/modal";
import { ColorPicker } from "../../components/ui/color-picker";
import { Select } from "../../components/ui/select";
import { Switch } from "../../components/ui/switch";
import { AdminLoadingState } from "../components/loading-state";
import { IsolatedSettingsPanel, type PluginValues } from "./node-plugin-panel";
const SourceEditor = dynamic(() => import("../components/source-editor"), {
  loading: () => <AdminLoadingState label="正在载入编辑器…" compact />,
});
export type PluginDraft = {
  values: PluginValues;
  revision: number;
  epoch: string;
  build: string;
};
export function NodePluginSettings({
  node,
  plugin,
  latestNode,
  latestPlugin,
  refresh,
  initial,
  remember,
  onSaved,
  onClose,
}: {
  latestNode?: NodeExtensionInventory;
  latestPlugin?: FrontendPluginInfo;
  refresh: () => Promise<void>;
  node: NodeExtensionInventory;
  plugin: FrontendPluginInfo;
  initial?: PluginDraft;
  remember: (draft?: PluginDraft) => void;
  onSaved: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { baseUrl, csrfToken } = useAdminRequest(),
    id = useId();
  const current = latestNode ?? node;
  const base = current.policy?.options?.[plugin.id] ?? {};
  const [draft, setDraft] = useState<PluginDraft>(
    () =>
      initial ?? {
        values: base,
        revision: node.revision!,
        epoch: node.source_epoch!,
        build: plugin.build,
      },
  );
  const [saving, setSaving] = useState(false),
    [closing, close] = useState(false),
    [error, setError] = useState("");
  const dirty = JSON.stringify(draft.values) !== JSON.stringify(base);
  const changedBuild = !latestPlugin || latestPlugin.build !== draft.build;
  const conflict =
    changedBuild ||
    current.revision !== draft.revision ||
    current.source_epoch !== draft.epoch;
  const descriptor =
    latestPlugin?.build === draft.build ? latestPlugin : plugin;
  const fields = descriptor.management?.fields ?? [];
  function reread() {
    if (!latestPlugin || !current.source_epoch || !current.revision) return;
    const next = {
      values: base,
      revision: current.revision,
      epoch: current.source_epoch,
      build: latestPlugin.build,
    };
    setDraft(next);
    remember();
    setError("");
  }
  function change(values: PluginValues) {
    const next = { ...draft, values };
    setDraft(next);
    remember(next);
  }
  async function save() {
    if (saving || conflict) return;
    setSaving(true);
    setError("");
    try {
      await saveNodePlugin(
        baseUrl,
        node.node_id,
        plugin.id,
        {
          source_epoch: draft.epoch,
          expected_revision: draft.revision,
          expected_build: draft.build,
          options: draft.values,
        },
        csrfToken,
      );
      remember();
      onSaved();
      close(true);
    } catch (e) {
      setError(
        e instanceof RequestError && e.status === 409
          ? "目标插件或配置版本已更改。"
          : e instanceof Error
            ? e.message
            : "保存失败",
      );
      await refresh();
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      title={plugin.title + " · " + node.node_id}
      closeLabel="关闭配置"
      closing={closing}
      onClose={() => {
        if (!saving) close(true);
      }}
      onExited={onClose}
      className="admin-density-controls"
    >
      <Form
        className="admin-settings-page admin-settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {descriptor.management?.panel_html ? (
          <IsolatedSettingsPanel
            html={descriptor.management.panel_html}
            fields={fields}
            values={draft.values}
            onChange={change}
          />
        ) : (
          fields.map((field) => {
            const value = draft.values[field.key],
              inputId = id + field.key;
            const update = (v: string | boolean) =>
              change({ ...draft.values, [field.key]: v });
            return (
              <div key={field.key} className="admin-settings-field">
                <label htmlFor={inputId}>{t(field.label)}</label>
                {field.kind === "switch" ? (
                  <Switch
                    id={inputId}
                    aria-label={field.label}
                    checked={value === true}
                    onCheckedChange={update}
                  />
                ) : field.kind === "color" ? (
                  <ColorPicker
                    value={String(value ?? "")}
                    onChange={update}
                    label={field.label}
                  />
                ) : field.kind === "html" || field.kind === "css" ? (
                  <SourceEditor
                    inputId={inputId}
                    kind={field.kind}
                    value={String(value ?? "")}
                    onChange={update}
                    limit={8192}
                    label={field.label}
                  />
                ) : field.kind === "select" ? (
                  <Select
                    id={inputId}
                    name={field.key}
                    label={field.label}
                    value={String(value ?? "")}
                    options={[
                      { value: "", label: t("沿用默认值") },
                      ...(field.choices ?? []).map((c) => ({
                        value: c,
                        label: c,
                      })),
                    ]}
                    onValueChange={(choice) => {
                      if (choice) update(choice);
                      else {
                        const values = { ...draft.values };
                        delete values[field.key];
                        change(values);
                      }
                    }}
                  />
                ) : (
                  <TextField
                    id={inputId}
                    type={field.kind === "url" ? "url" : "text"}
                    placeholder={value === undefined ? "沿用默认值" : undefined}
                    maxLength={8192}
                    value={String(value ?? "")}
                    onChange={(e) => update(e.target.value)}
                  />
                )}
                {field.hint && <small>{t(field.hint)}</small>}
              </div>
            );
          })
        )}
        {error && <p role="alert">{error}</p>}
        {conflict && (
          <div className="admin-settings-message" role="status">
            {latestPlugin
              ? "节点配置已更新，你的编辑已保留。"
              : "目标节点已卸载此插件，你的编辑已保留。"}
            {latestPlugin && (
              <Button className="admin-button" onClick={reread}>
                放弃本地修改并载入最新配置
              </Button>
            )}
          </div>
        )}
        <div className="admin-settings-actions">
          <Button
            className="admin-button"
            disabled={saving}
            onClick={() => change({})}
          >
            <UiText text="恢复默认值" />
          </Button>
          <Button
            className="admin-button admin-button-primary"
            type="submit"
            disabled={saving || !dirty || conflict}
          >
            {saving
              ? t("正在保存")
              : t("保存到 {node}", { node: node.node_id })}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
