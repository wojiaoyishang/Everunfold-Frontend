"use client";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { TargetPluginFields } from "./target-plugin-fields";
import { useEffect, useId, useState } from "react";
import type { CdnSettings, CdnState } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import {
  Button,
  TextField,
  TextLink,
  Form,
} from "@/themes/argon/components/ui/primitives";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { Icon } from "@/themes/argon/components/icon";
import { Switch } from "@/themes/argon/components/ui/switch";
import { useToast } from "@/themes/argon/components/ui/toast/toast-provider";
import { ConfirmDialog } from "@/themes/argon/components/ui/confirm-dialog";
import { useAdminRequest } from "@/core/admin/account-context";
import { readCdnSettings, saveCdnSettings } from "@/core/contracts/settings";

const media = [
  ["images", "图片"],
  ["videos", "视频"],
  ["audio", "音频"],
  ["fonts", "上传字体"],
  ["attachments", "附件"],
] as const satisfies readonly [
  keyof NonNullable<CdnSettings["media"]>,
  string,
][];

const frontend = [
  ["javascript", "JavaScript"],
  ["css", "CSS"],
  ["fonts", "前端字体"],
  ["images", "前端图片"],
] as const satisfies readonly [
  keyof NonNullable<CdnSettings["frontend"]>,
  string,
][];

export function CdnSettingsPage() {
  const { baseUrl } = useAdminRequest();
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState<CdnState>();
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    void readCdnSettings(baseUrl, { signal: abort.signal })
      .then(({ data }) => {
        if (!abort.signal.aborted) setLoaded(data);
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "读取 CDN 设置失败",
          );
      });
    return () => abort.abort();
  }, [baseUrl, version]);
  if (loaded) return <Editor initial={loaded} />;
  if (!error) return <AdminLoadingState label="正在载入 CDN 设置…" />;
  return (
    <div className="admin-settings-page">
      <div className="admin-settings-message is-error" role="alert">
        {error}
        <Button
          className="admin-button"
          onClick={() => {
            setError("");
            setVersion((value) => value + 1);
          }}
        >
          <UiText text="重试" />
        </Button>
      </div>
    </div>
  );
}

function Origins<Key extends string>({
  title,
  fields,
  value,
  onChange,
  saving,
}: {
  title: string;
  fields: readonly (readonly [Key, string])[];
  value?: Partial<Record<Key, string>>;
  onChange: (key: Key, address: string) => void;
  saving: boolean;
}) {
  const id = useId();
  return (
    <section className="admin-settings-section" aria-labelledby={id}>
      <div className="admin-settings-section-heading">
        <h2 id={id}>
          <UiText text={title} />
        </h2>
      </div>
      <div className="admin-settings-fields">
        <div className="admin-settings-two-col">
          {fields.map(([key, label]) => (
            <div className="admin-settings-field" key={key}>
              <label htmlFor={`${id}-${key}`}>
                <UiText text={label} />
              </label>
              <TextField
                id={`${id}-${key}`}
                type="url"
                maxLength={512}
                spellCheck={false}
                autoComplete="off"
                placeholder="https://cdn.example.com"
                disabled={saving}
                value={value?.[key] ?? ""}
                onChange={(event) => onChange(key, event.target.value)}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Editor({ initial }: { initial: CdnState }) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const t = useT();
  const toast = useToast();
  const enabledId = useId();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState<CdnSettings>(initial.settings ?? {});
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(saved.settings ?? {}) !== JSON.stringify(draft);
  useNodeSwitchGuard(dirty, saving);
  const addsJavascript =
    draft.enabled &&
    draft.frontend?.javascript &&
    (!saved.settings?.enabled ||
      saved.settings.frontend?.javascript !== draft.frontend.javascript);

  async function save() {
    if (!dirty || saving) return false;
    setError("");
    setSaving(true);
    try {
      const { data } = await saveCdnSettings(
        baseUrl,
        { expected_revision: saved.revision ?? 0, settings: draft },
        csrfToken,
      );
      setSaved(data);
      setDraft(data.settings ?? {});
      toast.show({
        id: "cdn-settings-saved",
        title: "CDN 设置已保存",
        tone: "success",
      });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("保存 CDN 设置失败"));
      return false;
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Form
        className="admin-settings-page admin-settings-form admin-density-controls"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          if (addsJavascript) setConfirm(true);
          else void save();
        }}
      >
        <section className="admin-settings-section" aria-labelledby={enabledId}>
          <div className="admin-settings-fields">
            <div className="admin-settings-toggle">
              <div>
                <label id={enabledId} htmlFor={`${enabledId}-switch`}>
                  <UiText text="启用 CDN 分发" />
                </label>
                <small id={`${enabledId}-hint`}>
                  <UiText text="留空的资源类型继续使用原站。CDN 回源路径以 /_cdn/origin/ 开头。" />
                </small>
              </div>
              <Switch
                id={`${enabledId}-switch`}
                aria-labelledby={enabledId}
                aria-describedby={`${enabledId}-hint`}
                checked={draft.enabled ?? false}
                disabled={saving}
                onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
              />
            </div>
          </div>
        </section>
        <Origins
          title="媒体库资源"
          fields={media}
          value={draft.media}
          saving={saving}
          onChange={(key, address) =>
            setDraft({ ...draft, media: { ...draft.media, [key]: address } })
          }
        />
        <Origins
          title="前端静态文件 · 全站默认"
          fields={frontend}
          value={draft.frontend}
          saving={saving}
          onChange={(key, address) =>
            setDraft({
              ...draft,
              frontend: { ...draft.frontend, [key]: address },
            })
          }
        />
        {error && !confirm ? (
          <p className="admin-settings-message is-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="admin-settings-savebar">
          <TextLink
            className="admin-text-action"
            href="/_cdn/local"
            target="_blank"
            rel="noopener"
          >
            <Icon name="external" />
            <UiText text="用原站资源打开后台" />
          </TextLink>
          <div className="admin-settings-actions">
            <Button
              className="admin-button admin-button-primary"
              type="submit"
              disabled={!dirty || saving}
            >
              <Icon name={saving ? "refresh" : "check"} />
              <UiText text={saving ? "正在保存…" : "保存设置"} />
            </Button>
          </div>
        </div>
        <ConfirmDialog
          open={confirm}
          intent="warning"
          title="启用 JavaScript CDN"
          description="请确认 CDN 域名可信，并能读取当前版本的脚本文件。配置错误可能导致前端无法加载。"
          confirmLabel="确认保存"
          error={error}
          busy={saving}
          onConfirm={save}
          onConfirmed={() => setConfirm(false)}
          onCancel={() => {
            setError("");
            setConfirm(false);
          }}
        />
      </Form>
      <TargetPluginFields
        pluginId="core.cdn"
        inherited={{ ...saved.settings?.frontend }}
      />
    </>
  );
}
