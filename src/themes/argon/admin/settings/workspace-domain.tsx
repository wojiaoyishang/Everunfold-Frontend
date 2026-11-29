"use client";

import { useEffect, useId, useState } from "react";
import { accountFailure, useAccountAction } from "@/core/accounts/use-action";
import { useAdminRequest } from "@/core/admin/account-context";
import { useManagedNode } from "@/core/admin/managed-node";
import {
  readWorkspaceDomain,
  saveWorkspaceDomain,
  type SettingsContract,
} from "@/core/contracts/settings";
import { RequestError } from "@/core/http/request";
import { UiText } from "@/core/i18n/provider";
import { UnsavedAccountChanges } from "../../account/unsaved";
import { Icon } from "../../components/icon";
import { Button, Form } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { Select } from "../../components/ui/select";
import { AdminLoadingState } from "../components/loading-state";
import { SettingsSection, SettingsText } from "./shared";

type State = SettingsContract["workspace_domain"]["data"];
const modes = [
  { value: "deployment", label: "使用部署默认值" },
  { value: "custom", label: "自定义域名模板" },
  { value: "disabled", label: "停用远程后台" },
] as const;

function draftFrom(state: State) {
  return {
    mode: state.mode,
    template: state.template ?? state.deployment_template ?? "",
  };
}

function failure(error: unknown) {
  if (error instanceof RequestError && error.status === 422)
    return "请填写包含 {node} 的 HTTPS 域名模板，例如 https://{node}.workspace.example.com。";
  return accountFailure(error);
}

export function WorkspaceDomainSection() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const parent = useManagedNode()?.parentOrigin;
  const id = useId();
  const [state, setState] = useState<State>();
  const [draft, setDraft] = useState<ReturnType<typeof draftFrom>>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [reading, setReading] = useState(true);
  const save = useAccountAction(failure);
  const dirty =
    !!state &&
    !!draft &&
    (draft.mode !== state.mode ||
      (draft.mode === "custom" && draft.template.trim() !== state.template));

  function apply(value: State) {
    setState(value);
    setDraft(draftFrom(value));
  }
  useEffect(() => {
    const controller = new AbortController();
    void readWorkspaceDomain(baseUrl, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) apply(data);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(accountFailure(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setReading(false);
      });
    return () => controller.abort();
  }, [baseUrl, reload]);

  function refresh() {
    setError("");
    save.setMessage("");
    setReading(true);
    setReload((value) => value + 1);
  }
  function submit() {
    if (!state || !draft || !dirty || reading || parent) return;
    void save.run(async (signal) => {
      const result = await saveWorkspaceDomain(
        baseUrl,
        {
          expected_revision: state.revision,
          mode: draft.mode,
          template: draft.mode === "custom" ? draft.template.trim() : null,
        },
        csrfToken,
        { signal },
      );
      if (!signal.aborted) apply(result.data);
    });
  }
  return (
    <SettingsSection
      id="workspace-domain"
      title="远程后台工作区域名模板"
      group="节点管理"
      action={
        <Button
          className="admin-button"
          disabled={reading || save.busy}
          onClick={refresh}
        >
          <Icon name="refresh" />
          <UiText text="重新读取" />
        </Button>
      }
    >
      <UnsavedAccountChanges dirty={dirty} busy={save.busy} />
      {error && (
        <p className="admin-settings-message is-error" role="alert">
          <UiText text={error} />
        </p>
      )}
      {reading && <AdminLoadingState compact label="正在读取工作区域名…" />}
      {state && draft && (
        <>
          <div className="admin-settings-field">
            <span>
              <UiText text="当前生效模板" />
            </span>
            <div>
              {state.effective_template ? (
                <code className="admin-workspace-domain-value">
                  {state.effective_template}
                </code>
              ) : (
                <UiText text="未启用" />
              )}
            </div>
          </div>
          {parent ? (
            <RouteLink
              className="admin-button"
              href={parent + "/admin/settings/nodes#workspace-domain"}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="external" />
              <UiText text="在入口站点管理工作区域名" />
            </RouteLink>
          ) : (
            <Form
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              <fieldset
                className="admin-settings-form admin-workspace-domain-form"
                disabled={save.busy || reading}
              >
                <div className="admin-settings-field">
                  <label htmlFor={id}>
                    <UiText text="配置方式" />
                  </label>
                  <Select
                    id={id}
                    name="workspace-domain-mode"
                    label="配置方式"
                    options={modes}
                    programOptions
                    value={draft.mode}
                    disabled={save.busy || reading}
                    onValueChange={(mode) => {
                      save.setMessage("");
                      setDraft({ ...draft, mode: mode as State["mode"] });
                    }}
                  />
                </div>
                {draft.mode === "custom" && (
                  <SettingsText
                    label="域名模板"
                    value={draft.template}
                    onChange={(template) => {
                      save.setMessage("");
                      setDraft({ ...draft, template });
                    }}
                    maxLength={300}
                    required
                    placeholder="https://{node}.workspace.example.com"
                    hint="将 {node} 放在最左侧子域，并将通配 DNS、HTTPS 证书和反向代理配置到后端。"
                  />
                )}
                {draft.mode === "deployment" && (
                  <p className="admin-settings-hint">
                    <UiText text="部署默认值" />　
                    {state.deployment_template ? (
                      <code className="admin-workspace-domain-value">
                        {state.deployment_template}
                      </code>
                    ) : (
                      <UiText text="未配置" />
                    )}
                  </p>
                )}
                {dirty && (
                  <p className="admin-settings-hint">
                    <UiText text="生效域名变更后，已打开的远程后台需要重新连接。" />
                  </p>
                )}
                <div className="admin-settings-inline-actions">
                  <Button
                    className="admin-button admin-button-primary"
                    type="submit"
                    disabled={!dirty || save.busy || reading}
                  >
                    <Icon name="check" />
                    <UiText text={save.busy ? "正在保存" : "保存更改"} />
                  </Button>
                  {dirty && (
                    <Button
                      className="admin-button"
                      onClick={() => {
                        setDraft(draftFrom(state));
                        save.setMessage("");
                      }}
                    >
                      <UiText text="撤销修改" />
                    </Button>
                  )}
                </div>
              </fieldset>
            </Form>
          )}
          {save.message && (
            <p className="admin-settings-message" role="status">
              <UiText text={save.message} />
            </p>
          )}
        </>
      )}
    </SettingsSection>
  );
}
