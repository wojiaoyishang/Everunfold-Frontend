"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import { useEffect, useEffectEvent, useId, useState } from "react";
import { useDocumentAwareRouter } from "@/core/navigation/document-mode";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { randomUUID } from "@/core/browser/crypto";
import {
  applyPageTemplate,
  readPageTemplate,
  savePageTemplate,
  type PageTemplateItem,
  type TitledPageCode,
} from "@/core/contracts/pages";
import { RequestError } from "@/core/http/request";
import { UiText } from "@/core/i18n/provider";
import { pagesFailure } from "@/core/pages/failure";
import { AccountField } from "../../account/fields";
import { UnsavedAccountChanges } from "../../account/unsaved";
import { Icon } from "../../components/icon";
import { Button, Form } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { AdminPageHeading } from "../components/page-heading";
import { AuthoredCssField } from "../components/authored-css-field";
import { ScrollHeaderActions } from "../layout/scroll-header-actions";
import { PageCodeFields } from "./code-fields";
import { useEmbeddedPreviewPublisher } from "@/core/preview/use-embedded-publisher";
import { templatePreviewPage } from "@/core/preview/template";
import { livePreviewPath } from "@/core/preview/routes";
import { EmbeddedEditorActions } from "../components/embedded-editor-actions";
import { useAppliedShortcodes } from "@/core/shortcodes/use-library";
import { useEditorResources } from "@/core/content-management/use-editor-resources";
import { PageEditOptions } from "./edit-mode";
import { usePageAction } from "./feedback";
import { TemplateImpactList, useTemplateImpact } from "./template-impact";
import versionStyles from "./versions.module.css";
import styles from "./pages.module.css";

const emptyDocument = { version: 1 as const, nodes: [] };
const emptyTemplate: TitledPageCode = {
  title: "",
  description: "",
  edit_mode: "components",
  component_document: emptyDocument,
  layout: "wide",
};

export function PageTemplateEditor({ id }: { id?: string }) {
  const actor = useAdminAccount();
  const { baseUrl, csrfToken } = useAdminRequest();
  const router = useDocumentAwareRouter();
  const formId = useId();
  const [draftId] = useState(randomUUID);
  const [saved, setSaved] = useState<PageTemplateItem | null>(null);
  const [value, setValue] = useState(emptyTemplate);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [applying, setApplying] = useState(false);
  const action = usePageAction();
  const impact = useTemplateImpact(applying ? saved?.id : undefined);
  const shortcodes = useAppliedShortcodes();
  const resources = useEditorResources();
  const notifyLoadError = useEffectEvent((error: unknown) =>
    action.notify(pagesFailure(error)),
  );
  const ready = !id || Boolean(saved);
  const allowScripts = actor.role === "admin";
  const write =
    can(actor, "pages:write") &&
    (allowScripts ||
      (!saved?.value.javascript_enabled &&
        !saved?.applied_value?.javascript_enabled));
  const dirty =
    JSON.stringify(value) !== JSON.stringify(saved?.value ?? emptyTemplate);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void readPageTemplate(baseUrl, id, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setSaved(data);
        setValue(data.value);
        setLoadFailed(false);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLoadFailed(true);
        notifyLoadError(error);
      });
    return () => controller.abort();
  }, [baseUrl, id, attempt]);

  useEmbeddedPreviewPublisher(
    id ?? draftId,
    ready
      ? {
          type: "everunfold:page-preview",
          page: templatePreviewPage(id ?? draftId, value, saved?.revision, {
            ...saved?.media_urls,
            ...resources.media,
          }),
        }
      : null,
    { dirty, busy: action.busy },
    value.edit_mode === "components"
      ? {
          value: {
            document: value.component_document ?? emptyDocument,
            parameters: {},
            linked: false,
            disabled: !write || action.busy,
            allowComments: true,
            canSaveTemplate: false,
            media: { ...saved?.media_urls, ...resources.media },
            shortcodes: shortcodes ?? [],
          },
          onChange: (change) => {
            if (change.media) resources.remember(change.media);
            if (change.mediaUrls)
              resources.rememberResolvedMedia(change.mediaUrls);
            if (change.document)
              setValue((current) => ({
                ...current,
                component_document: change.document,
              }));
          },
        }
      : undefined,
  );

  async function openLive() {
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      action.notify("预览窗口被浏览器拦截，请允许弹出窗口后重试。");
      return;
    }
    popup.opener = null;
    if ((dirty || !saved) && !(await save())) {
      popup.close();
      return;
    }
    popup.location.replace(livePreviewPath("template", id ?? draftId));
  }
  async function save() {
    if (!write || !ready || (!dirty && saved)) return false;
    if (!value.title.trim()) {
      action.notify("请输入模板名称。");
      return false;
    }
    const input = {
      id: id ?? draftId,
      expected_revision: saved?.revision ?? 0,
      value,
      apply: !saved,
    };
    let destination: string | undefined;
    const completed = await action.run(
      async (signal) => {
        const { data } = await savePageTemplate(
          baseUrl,
          { ...input, operation_id: action.operation(input) },
          csrfToken,
          { signal },
        );
        if (signal.aborted) return;
        setSaved(data);
        setValue(data.value);
        if (!id) destination = `/admin/pages/templates/${data.id}`;
      },
      saved ? "模板草稿已保存。" : "模板已保存。",
    );
    if (completed && destination) router.replace(destination);
    return completed;
  }

  async function reviewApply() {
    if (!saved || !write || action.busy || (dirty && !(await save()))) return;
    action.clearDialogError();
    impact.reload();
    setApplying(true);
  }

  async function apply() {
    if (!saved || impact.data?.revision !== saved.revision) return false;
    const input = {
      expected_revision: saved.revision,
      digest: impact.data.digest,
    };
    return action.runInDialog(async (signal) => {
      try {
        const { data } = await applyPageTemplate(
          baseUrl,
          saved.id,
          {
            ...input,
            operation_id: action.operation({ ...input, id: saved.id }),
          },
          csrfToken,
          { signal },
        );
        if (signal.aborted) return;
        setSaved(data);
        setValue(data.value);
      } catch (error) {
        if (error instanceof RequestError && error.code === 40988)
          impact.reload();
        throw error;
      }
    });
  }

  return (
    <>
      <div className="admin-editor-back admin-page-editor-toolbar">
        <RouteLink href="/admin/pages" className="admin-button">
          <Icon name="arrow-left" />
          <UiText text="返回页面列表" />
        </RouteLink>
        <ScrollHeaderActions className={styles.editorActions}>
          {saved && (
            <RouteLink
              className="admin-button"
              href={`/admin/pages/templates/${saved.id}/versions`}
            >
              <Icon name="clock" />
              <UiText text="版本" />
            </RouteLink>
          )}
          {saved && write && (
            <RouteLink
              className="admin-button"
              href={`/admin/pages/new?type=${encodeURIComponent(saved.type_id)}`}
            >
              <Icon name="plus" />
              <UiText text="使用模板新建页面" />
            </RouteLink>
          )}
          <Button
            className="admin-button admin-editor-preview-action"
            disabled={!ready || !write || action.busy}
            onClick={() => void openLive()}
          >
            <Icon name="sidebar" />
            <UiText
              text={dirty || !saved ? "保存草稿并打开实时编辑" : "打开实时编辑"}
            />
          </Button>
          <EmbeddedEditorActions
            primary={
              ready &&
              write && (
                <Button
                  type="button"
                  onClick={() => void (saved ? reviewApply() : save())}
                  className="admin-button admin-button-primary"
                  disabled={action.busy || (!dirty && !saved?.applied_value)}
                >
                  <Icon name="save" />
                  <UiText text={saved ? "应用模板" : "保存模板"} />
                </Button>
              )
            }
          >
            {saved && write && (
              <Button
                className="admin-button"
                disabled={action.busy || !dirty}
                onClick={() => void save()}
              >
                <Icon name="save" />
                <UiText text="保存草稿" />
              </Button>
            )}
          </EmbeddedEditorActions>
        </ScrollHeaderActions>
      </div>
      <AdminPageHeading
        title={id ? "编辑自定义页面模板" : "创建自定义页面模板"}
      />
      <ConfirmDialog
        open={applying}
        className={versionStyles.confirmation}
        title="应用模板？"
        description="应用后，使用此模板的页面将使用新版本。已发布的页面会同步到前端。"
        intent="warning"
        confirmLabel="确认应用"
        error={
          impact.error ||
          (impact.data && impact.data.revision !== saved?.revision
            ? "页面模板已被修改，请刷新后合并输入。"
            : action.dialogError)
        }
        confirmDisabled={
          !impact.data || impact.data.revision !== saved?.revision
        }
        auxiliaryAction={
          impact.error && (
            <Button className="ui-confirm-button" onClick={impact.reload}>
              <UiText text="重新读取" />
            </Button>
          )
        }
        onCancel={() => setApplying(false)}
        onConfirm={apply}
        onConfirmed={() => {
          setApplying(false);
          action.notify("模板已应用。", "success");
        }}
      >
        {!impact.error && <TemplateImpactList impact={impact.data} />}
      </ConfirmDialog>
      {ready ? (
        <Form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset
            className="account-fieldset"
            disabled={!write || action.busy}
          >
            <section className="account-card" data-live-part="settings">
              <div className="account-form-grid">
                <AccountField
                  label="模板名称"
                  value={value.title}
                  required
                  maxLength={120}
                  onChange={(title) => setValue({ ...value, title })}
                />
                <AccountField
                  label="模板说明"
                  value={value.description ?? ""}
                  maxLength={500}
                  onChange={(description) =>
                    setValue({ ...value, description })
                  }
                />
              </div>
            </section>
            <section className="account-card" data-live-part="settings">
              <PageEditOptions
                mode={value.edit_mode ?? "source"}
                layout={value.layout}
                onMode={(edit_mode) =>
                  setValue((current) => ({
                    ...current,
                    edit_mode,
                    component_document:
                      edit_mode === "components"
                        ? (current.component_document ?? emptyDocument)
                        : null,
                  }))
                }
                onLayout={(layout) =>
                  setValue((current) => ({ ...current, layout }))
                }
              />
            </section>
            {value.edit_mode === "components" && (
              <section className="account-card" data-live-part="settings">
                <AuthoredCssField
                  label="全局 CSS"
                  value={value.component_css}
                  disabled={!write || action.busy}
                  onChange={(component_css) =>
                    setValue({ ...value, component_css })
                  }
                />
              </section>
            )}
            {value.edit_mode !== "components" && (
              <PageCodeFields
                value={value}
                disabled={!write || action.busy}
                onChange={(patch) => setValue({ ...value, ...patch })}
                allowScripts={allowScripts}
              />
            )}
          </fieldset>
        </Form>
      ) : (
        <section className="account-card">
          {loadFailed ? (
            <Button
              className="admin-button"
              onClick={() => {
                setLoadFailed(false);
                setAttempt((current) => current + 1);
              }}
            >
              <UiText text="重新读取模板" />
            </Button>
          ) : (
            <AdminLoadingState label="正在读取模板…" />
          )}
        </section>
      )}
      <UnsavedAccountChanges dirty={dirty} busy={action.busy} />
    </>
  );
}
