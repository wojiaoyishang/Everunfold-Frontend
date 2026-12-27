"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";

import {
  readGlossaryTerm,
  type GlossaryContract,
} from "@/core/contracts/glossary";
import {
  blankFields,
  detailFields,
  slugify,
  saveTermFields,
  confirmPendingHooks,
  type GlossaryTerm as Detail,
  type TermFields as Fields,
  type PendingGlossaryHook,
} from "@/core/glossary/term-draft";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { randomUUID } from "@/core/browser/crypto";
import { UiText, useLanguageCatalog, useT } from "@/core/i18n/provider";
import { can } from "@/core/accounts/permissions";
import { RequestError } from "@/core/http/request";
import type {
  ContentTypeDefinition,
  DraftBlock,
  DraftFields,
} from "@/core/contracts/content-admin";
import { commandBody, type BlockCommand } from "@/core/editor/block-commands";
import { hasUploadMarkers } from "@/core/editor/upload-placeholders";
import { useEditorResources } from "@/core/content-management/use-editor-resources";
import { useInlineImageUploads } from "@/core/content-management/use-inline-image-uploads";
import { useAppliedShortcodes } from "@/core/shortcodes/use-library";
import { useTermCatalog } from "@/core/glossary/use-term-catalog";
import { glossaryEditorId, glossaryTermPath } from "@/core/glossary/routes";
import { authoringProse, glossaryScene } from "@/core/forms/authoring-source";
import { AuthoringField } from "../components/authoring-field";
import { InlineUploadToasts } from "../content/inline-upload-toasts";
import { SeoFieldsEditor } from "../components/seo-fields";
import { TagAuthoringActions } from "../components/tag-authoring-actions";
import { mediaReferenceId } from "@/core/media/references";
import { AdminPageHeading } from "../components/page-heading";
import { AdminActionButton } from "../components/action-button";
import { PermalinkField } from "../components/permalink-field";
import {
  SettingsSection,
  SettingsText,
  SettingsToggle,
} from "../settings/shared";
import { SettingsMediaField } from "../settings/media-field";
import { MediaPreview } from "../media/media-preview";
import { BlockComposer } from "../content/block-composer";
import { DraftPreview } from "../content/draft-preview";
import { EditorBody } from "../content/editor-body";
import { CodePreferencesProvider } from "../../components/code-preferences";
import { RouteLink } from "../../components/ui/route-link";
import { Button, Form, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import { TokenField } from "../../components/ui/token-field";
import { Icon } from "../../components/icon";
import { UnsavedAccountChanges } from "../../account/unsaved";
import { SettingsSaveBar } from "../settings/settings-save-bar";
import { useGlossarySelection } from "./discard-changes";
import { MatchingRulesEditor } from "./matching-rules";
import { TermRelationsEditor, TermArticlesEditor } from "./term-relations";
import { GlossaryTermHooks } from "./term-hooks";
import styles from "./glossary.module.css";

function reflectTerm(id: string | null) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("term") === id) return;
  if (id) url.searchParams.set("term", id);
  else url.searchParams.delete("term");
  window.history.replaceState(null, "", url);
}

const glossaryContentType = {
  id: "glossary",
  owner: "everunfold.glossary",
  label: "术语",
  description: "文章正文中的名词、别名与说明。",
  icon: "glossary",
  order: 0,
  title_required: true,
  supports_excerpt: false,
  editor: "core.markdown",
  panels: [],
} satisfies ContentTypeDefinition;

const statusMeta = {
  draft: { label: "草稿", icon: "edit", tone: "neutral" },
  published: { label: "已发布", icon: "check", tone: "positive" },
  archived: { label: "已归档", icon: "archive", tone: "warning" },
} as const;

function failureMessage(error: unknown) {
  if (error instanceof RequestError) {
    if (error.status === 409)
      return error.code === 40936
        ? "标题或别名与其他词条冲突。"
        : "内容已在其他窗口更新，请刷新词条后重试。";
    if (error.code === 42245)
      return "请检查关联术语的语言和发布状态，移除不可用的词条后重试。";
    if (error.status === 422)
      return "请检查带 * 标记的必填项、匹配规则和长度限制。";
    if (error.status === 404) return "术语插件未启用或词条已不存在。";
  }
  return "暂时无法确认保存结果，当前输入已保留。";
}

export function GlossaryAdminPage() {
  const { baseUrl } = useAdminRequest();
  return <GlossaryEditor key={baseUrl} />;
}

function GlossaryEditor() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const user = useAdminAccount();
  const writable = can(user, "content:write", null);
  const t = useT();
  const languages = useLanguageCatalog();
  const languageId = useId();
  const languageHintId = useId();
  const statusId = useId();
  const statusHintId = useId();
  const resources = useEditorResources();
  const shortcodes = useAppliedShortcodes();

  const [selected, setSelected] = useState<Detail | null>(null);
  const [fields, setFields] = useState<Fields>(() => blankFields());
  const [baselineFields, setBaselineFields] = useState<Fields>(() => fields);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [appliedTag, setAppliedTag] = useState("");
  const [status, setStatus] =
    useState<GlossaryContract["query"]["status"]>("all");
  const {
    catalog,
    loading,
    error: catalogError,
    reload,
  } = useTermCatalog(baseUrl, csrfToken, appliedSearch, status, appliedTag);
  const [selecting, setSelecting] = useState(false);
  const editor = useRef<HTMLFormElement>(null);
  const detailRequest = useRef<AbortController | null>(null);
  const saveInFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [featurePick, setFeaturePick] = useState<{
    id: string;
    url: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [newTermSession, setNewTermSession] = useState(() => randomUUID());
  const termAuthoring = {
    scene: glossaryScene,
    resourceKey: `${selected?.id ?? newTermSession}:${fields.language ?? "*"}`,
    source: () => ({
      resourceId: selected?.id,
      language:
        !fields.language || fields.language === "*"
          ? languages.default_code
          : fields.language,
      title: fields.title,
      body: authoringProse(fields.body),
      summary: authoringProse([
        { type: "html", content: fields.summary ?? "" },
      ]),
    }),
  };
  const slugTouched = useRef(false);
  const [pendingHooks, setPendingHooks] = useState<PendingGlossaryHook[]>([]);
  const [hookState, setHookState] = useState({ dirty: false, busy: false });
  const operation = useRef<{ fingerprint: string; id: string } | null>(null);
  const transformBlock = useCallback(
    (id: string, change: (block: DraftBlock) => string) =>
      setFields((current) => ({
        ...current,
        body: current.body.map((block) =>
          block.id === id
            ? { ...block, content: change(block as DraftBlock) }
            : block,
        ),
      })),
    [],
  );
  const updateBlockContent = (id: string, content: string) =>
    transformBlock(id, () => content);
  const uploads = useInlineImageUploads({
    onTransform: transformBlock,
    onMedia: resources.remember,
  });
  const media = {
    ...selected?.media_urls,
    ...resources.media,
  };
  const normalizedFeatureId = fields.feature_media_id
    ? mediaReferenceId(fields.feature_media_id)
    : "";
  const pickedFeatureImage =
    featurePick && normalizedFeatureId === mediaReferenceId(featurePick.id)
      ? featurePick.url
      : "";
  const featureImage =
    pickedFeatureImage ||
    (fields.feature_media_id
      ? (media[fields.feature_media_id]?.original ??
        media[`media:${fields.feature_media_id}`]?.original ??
        selected?.feature_image?.original ??
        "")
      : "");
  const richValue = {
    title: fields.title,
    excerpt: fields.summary,
    body: fields.body,
  } as DraftFields;

  useEffect(() => () => detailRequest.current?.abort(), []);
  const cancelUploads = () => {
    for (const entry of uploads.queue.snapshot())
      uploads.queue.cancel(entry.id);
    uploads.queue.clearFinished();
  };

  const startNew = () => {
    detailRequest.current?.abort();
    reflectTerm(null);
    setSelecting(false);
    cancelUploads();
    const value = blankFields();
    setSelected(null);
    setFields(value);
    setBaselineFields(value);
    setError("");
    setMessage("");
    setPreviewing(false);
    setFeaturePick(null);
    slugTouched.current = false;
    setPendingHooks([]);
    setNewTermSession(randomUUID());
    operation.current = null;
  };

  const edit = async (id: string) => {
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setSelecting(true);
    setError("");
    setMessage("");
    try {
      const response = await readGlossaryTerm(baseUrl, id, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      cancelUploads();
      setPendingHooks([]);
      setNewTermSession(randomUUID());
      setSelected(response.data);
      reflectTerm(response.data.id);
      const savedValue = detailFields(response.data);
      setFields(savedValue);
      setBaselineFields(savedValue);
      setPreviewing(false);
      setFeaturePick(null);
      slugTouched.current = true;
      operation.current = null;
      requestAnimationFrame(() => {
        if (
          !controller.signal.aborted &&
          window.matchMedia("(max-width: 860px)").matches
        )
          editor.current?.scrollIntoView({ block: "start" });
      });
    } catch (cause) {
      if (!controller.signal.aborted) setError(failureMessage(cause));
    } finally {
      if (!controller.signal.aborted) setSelecting(false);
    }
  };

  const openLinkedTerm = useEffectEvent(() => {
    const termId = glossaryEditorId(
      new URL(window.location.href).searchParams.get("term"),
    );
    if (termId) void edit(termId);
  });
  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) openLinkedTerm();
    });
    return () => {
      disposed = true;
    };
  }, []);

  const update = (patch: Partial<Fields>) =>
    setFields((current) => ({ ...current, ...patch }));
  const uploading = hasUploadMarkers(fields.body as DraftBlock[]);
  const fieldsDirty = JSON.stringify(fields) !== JSON.stringify(baselineFields);
  const dirty = fieldsDirty || pendingHooks.length > 0 || hookState.dirty;
  const busy = saving || hookState.busy;
  const selection = useGlossarySelection(dirty, busy || dragging);
  const reset = () => {
    cancelUploads();
    setFields(baselineFields);
    setFeaturePick(null);
    setError("");
    setMessage("");
    setPendingHooks([]);
    setNewTermSession(randomUUID());
    slugTouched.current = Boolean(selected);
    operation.current = null;
  };

  async function save() {
    if (
      !writable ||
      !dirty ||
      saveInFlight.current ||
      selecting ||
      busy ||
      uploading ||
      dragging ||
      hookState.dirty
    )
      return;
    const value: Fields = {
      ...fields,
      summary: (fields.summary ?? "").trim(),
      slug: fields.slug.trim() || slugify(fields.title),
    };
    if (!value.title.trim() || !value.slug) {
      setError("请填写带 * 标记的必填项：术语标题和路径片段。");
      return;
    }
    const fingerprint = JSON.stringify([
      selected?.id ?? "new",
      selected?.revision ?? 0,
      value,
    ]);
    if (operation.current?.fingerprint !== fingerprint)
      operation.current = { fingerprint, id: randomUUID() };
    saveInFlight.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      let savedTerm = selected;
      if (!selected || fieldsDirty) {
        savedTerm = await saveTermFields(
          baseUrl,
          csrfToken,
          {
            id: selected?.id ?? newTermSession,
            revision: selected?.revision ?? null,
          },
          value,
          operation.current.id,
        );
        const savedValue = detailFields(savedTerm);
        setSelected(savedTerm);
        reflectTerm(savedTerm.id);
        setBaselineFields(savedValue);
        setFields(savedValue);
        setFeaturePick(null);
        slugTouched.current = true;
        operation.current = null;
        reload();
      }
      if (!savedTerm) return;
      if (pendingHooks.length) {
        const remaining = await confirmPendingHooks(
          baseUrl,
          csrfToken,
          savedTerm.id,
          pendingHooks,
        );
        setPendingHooks(remaining);
        setNewTermSession(randomUUID());
        if (remaining.length) {
          setError(
            remaining[0].failure === "invalid"
              ? t("术语已保存。请修正未通过校验的页面触发，再次保存。")
              : t("术语已保存。还有 {count} 个页面触发等待确认，请再次保存。", {
                  count: remaining.length,
                }),
          );
          return;
        }
      }
      setMessage(
        pendingHooks.length
          ? t("术语与 {count} 个页面触发已保存。", {
              count: pendingHooks.length,
            })
          : savedTerm.status === "published"
            ? "术语已发布。"
            : "术语已保存。",
      );
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  const items = catalog?.items ?? [];
  const command = (change: BlockCommand) => {
    const body = commandBody(fields.body as DraftBlock[], change);
    if (!body) return false;
    update({ body });
    return true;
  };
  return (
    <div className={`admin-settings-page ${styles.page}`}>
      <InlineUploadToasts uploads={uploads} />
      {selection.dialog}
      <UnsavedAccountChanges dirty={dirty} busy={busy || dragging} />
      <AdminPageHeading
        title="术语表"
        description="维护正文自动命中的术语、标题规则、别名与正文提示。"
        action={
          writable ? (
            <AdminActionButton
              icon="plus"
              tone="accent"
              disabled={busy || dragging}
              onClick={() => selection.request(startNew)}
            >
              <UiText text="新建术语" />
            </AdminActionButton>
          ) : undefined
        }
      />
      <div className={styles.workspace}>
        <section
          className={`admin-panel ${styles.catalog}`}
          aria-label="术语目录"
        >
          <header className={styles.catalogHeader}>
            <div>
              <span className="admin-eyebrow">
                <UiText text="术语目录" />
              </span>
              <h2>
                <UiText text="已维护词条" />
              </h2>
            </div>
            <div className={styles.catalogActions}>
              {catalog && !loading && !catalogError && (
                <span className="admin-badge">
                  {catalog.total} <UiText text="项" />
                </span>
              )}
              <Button
                className="admin-icon-button"
                aria-label="刷新术语目录"
                title="刷新术语目录"
                disabled={loading}
                onClick={reload}
              >
                <Icon name="refresh" busy={loading} />
              </Button>
            </div>
          </header>
          <div className={styles.catalogTools}>
            <Form
              className={styles.search}
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedSearch(search.trim());
                setAppliedTag(tagSearch.trim());
              }}
            >
              <label className="admin-search">
                <Icon name="search" />
                <TextField
                  type="search"
                  aria-label="搜索术语"
                  placeholder="标题、路径或说明"
                  maxLength={200}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <AdminActionButton type="submit" icon="search">
                <UiText text="搜索" />
              </AdminActionButton>
            </Form>
            <label className="admin-search">
              <Icon name="search" />
              <TextField
                type="search"
                aria-label="按标签筛选"
                placeholder="按标签筛选"
                maxLength={80}
                value={tagSearch}
                onChange={(event) => {
                  setTagSearch(event.target.value);
                  if (!event.target.value) setAppliedTag("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    setAppliedTag(tagSearch.trim());
                  }
                }}
                onBlur={() => setAppliedTag(tagSearch.trim())}
              />
            </label>
            <div
              className={`admin-draft-tabs ${styles.filters}`}
              aria-label="术语状态"
            >
              {(["all", "draft", "published", "archived"] as const).map(
                (value) => (
                  <Button
                    key={value}
                    aria-pressed={status === value}
                    onClick={() => setStatus(value)}
                  >
                    <UiText
                      text={value === "all" ? "全部" : statusMeta[value].label}
                    />
                  </Button>
                ),
              )}
            </div>
          </div>
          {catalogError && (
            <p className="admin-settings-message is-error" role="alert">
              <UiText text="暂时无法读取术语目录，请刷新重试。" />
            </p>
          )}
          <div className={styles.list} aria-busy={loading}>
            {loading && !catalog ? (
              <div className="admin-draft-empty" role="status">
                <AdminLoadingState label="正在读取术语…" />
              </div>
            ) : null}
            {!loading && !catalogError && items.length === 0 ? (
              <div className="admin-draft-empty">
                <Icon name="glossary" />
                <h2>
                  <UiText text="还没有匹配的术语" />
                </h2>
                <p>
                  <UiText text="新建词条后，正文中命中的文字会自动出现提示。" />
                </p>
              </div>
            ) : null}
            {items.map((item) => {
              const meta = statusMeta[item.status];
              const featureImage =
                item.feature_image?.webp || item.feature_image?.original;
              return (
                <Button
                  key={item.id}
                  className={styles.row}
                  aria-current={selected?.id === item.id ? "true" : undefined}
                  disabled={busy || dragging}
                  onClick={() => selection.request(() => void edit(item.id))}
                >
                  <span
                    className={styles.rowGlyph}
                    data-has-image={Boolean(featureImage)}
                  >
                    {featureImage ? (
                      <MediaPreview
                        url={featureImage}
                        kind="image"
                        label={item.title}
                      />
                    ) : (
                      <Icon name="glossary" />
                    )}
                  </span>
                  <span className={styles.rowCopy}>
                    <span className={styles.rowHeading}>
                      <strong>{item.title}</strong>
                      <span
                        className="admin-badge admin-status-badge"
                        data-tone={meta.tone}
                      >
                        <Icon name={meta.icon} />
                        <UiText text={meta.label} />
                      </span>
                    </span>
                    <small>/glossary/{item.slug}</small>
                    {!!item.tags?.length && (
                      <small>
                        {item.tags.map((tag) => `#${tag}`).join("  ")}
                      </small>
                    )}
                  </span>
                  <Icon name="chevron" />
                </Button>
              );
            })}
          </div>
        </section>
        <Form
          className={styles.editor}
          ref={editor}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <header className={styles.editorHeader}>
            <div>
              <span className="admin-eyebrow">
                <UiText text={selected ? "词条编辑" : "新词条"} />
              </span>
              <h2>{selected ? selected.title : "新建术语"}</h2>
              <p>
                <UiText
                  text={
                    selected
                      ? "修改会作用于后续文章匹配；已打开页面的本地缓存到期后更新。"
                      : "术语标题默认作为第一条匹配规则，别名与其他规则可补充不同写法。"
                  }
                />
              </p>
            </div>
            <div className={styles.editorActions}>
              {selected?.status === "published" && (
                <RouteLink
                  className="admin-button admin-action-button"
                  href={
                    glossaryTermPath(selected, languages) ??
                    `/glossary/${encodeURIComponent(selected.slug)}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="external" />
                  <UiText text="查看词条" />
                </RouteLink>
              )}
              {selected && (
                <span
                  className="admin-badge admin-status-badge"
                  data-tone={statusMeta[selected.status].tone}
                >
                  <Icon name={statusMeta[selected.status].icon} />
                  <UiText text={statusMeta[selected.status].label} />
                </span>
              )}
            </div>
          </header>
          <fieldset
            className={`admin-settings-form ${styles.form}`}
            disabled={!writable || saving || selecting}
          >
            <SettingsSection
              id="glossary-basics"
              title="基本信息"
              description="标题、地址和语言共同确定词条的公开身份。"
            >
              <div className="admin-settings-two-col">
                <SettingsText
                  label="术语标题"
                  required
                  hint="标题默认参与匹配，可在下方规则中关闭。"
                  value={fields.title}
                  maxLength={120}
                  placeholder="例如：专有名词"
                  onChange={(title) =>
                    setFields((current) => ({
                      ...current,
                      title,
                      slug: slugTouched.current ? current.slug : slugify(title),
                    }))
                  }
                />
                <div className="admin-settings-field">
                  <label htmlFor={languageId}>
                    <UiText text="内容语言" />
                  </label>
                  <Select
                    id={languageId}
                    name="glossary-language"
                    label="内容语言"
                    aria-describedby={languageHintId}
                    value={fields.language}
                    options={[
                      {
                        value: "*",
                        label: "全部语言匹配",
                        flag: "🌐",
                      },
                      ...languages.languages.map((item) => ({
                        value: item.code,
                        label: item.name,
                        flag: item.flag,
                      })),
                    ]}
                    onValueChange={(language) => update({ language })}
                  />
                  <small id={languageHintId}>
                    <UiText text="选择具体语言时只匹配该语言；全部语言会对任意文章生效。" />
                  </small>
                </div>
              </div>
              <PermalinkField
                key={selected?.id ?? newTermSession}
                value={fields.slug}
                displayValue={
                  fields.slug
                    ? decodeURI(
                        glossaryTermPath(
                          {
                            slug: fields.slug,
                            language: fields.language ?? "*",
                          },
                          languages,
                        ) ?? "",
                      ) || `/glossary/${fields.slug}`
                    : ""
                }
                disabled={!writable || saving || selecting}
                maxLength={120}
                placeholder="例如：proper-noun"
                validate={(slug) =>
                  /[\s/?#%<>\\]/u.test(slug) || slug === "." || slug === ".."
                    ? "请输入有效的术语路径片段。"
                    : ""
                }
                onChange={(slug) => {
                  slugTouched.current = Boolean(slug);
                  update({ slug: slug || slugify(fields.title) });
                }}
              />
              <SettingsMediaField
                allowUrl={false}
                label="特色图片"
                hint="可留空；从媒体库选择后会显示在术语目录和词条详情中。"
                kind="image"
                value={featureImage}
                mediaId={
                  fields.feature_media_id
                    ? `media:${fields.feature_media_id}`
                    : undefined
                }
                onChange={(url, id) => {
                  setFeaturePick(
                    id
                      ? {
                          id: mediaReferenceId(id),
                          url,
                        }
                      : null,
                  );
                  update({
                    feature_media_id: id ? mediaReferenceId(id) : null,
                  });
                }}
              />
              <SettingsToggle
                label="特色图片与正文图片点击查看"
                hint="关闭后只影响当前术语；图片仍正常显示，但不会打开查看器。"
                value={fields.show_image_viewer !== false}
                onChange={(show_image_viewer) => update({ show_image_viewer })}
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-aliases"
              title="术语别名"
              description="别名独立于匹配规则，会参与正文命中、全局搜索和公开词条展示。"
            >
              <TokenField
                label="术语别名"
                value={fields.aliases ?? []}
                onChange={(aliases) => update({ aliases })}
                multiple
                limit={20}
                compactLabel
                disabled={!writable || saving || selecting}
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-body"
              title="术语正文"
              description="与文章共用富文本区块、格式、代码、公式、媒体和预览能力。"
              action={
                <AdminActionButton
                  icon={previewing ? "edit" : "eye"}
                  aria-pressed={previewing}
                  onClick={() => setPreviewing((value) => !value)}
                >
                  <UiText text={previewing ? "返回编辑" : "正文预览"} />
                </AdminActionButton>
              }
            >
              <CodePreferencesProvider value={resources.codePreferences}>
                {previewing ? (
                  <div className={styles.preview}>
                    <DraftPreview
                      fields={richValue}
                      media={media}
                      shortcodes={shortcodes}
                    />
                  </div>
                ) : (
                  <div className={styles.richEditor}>
                    <BlockComposer
                      body={fields.body as DraftBlock[]}
                      disabled={!writable || saving || selecting}
                      command={command}
                      onBusyChange={setDragging}
                    >
                      <EditorBody
                        session={null}
                        type={glossaryContentType}
                        value={richValue}
                        onChange={(value) =>
                          update({ body: value.body as Fields["body"] })
                        }
                        disabled={!writable || saving || selecting}
                        onMedia={resources.remember}
                        media={media}
                        onBlockChange={updateBlockContent}
                        stagedBlocks={[]}
                        uploads={uploads}
                        locked={() => false}
                      />
                    </BlockComposer>
                  </div>
                )}
              </CodePreferencesProvider>
            </SettingsSection>
            <SettingsSection
              id="glossary-tags"
              title="标签"
              description="用标签归类词条。拥有相同标签的术语会互相推荐。"
              action={
                <TagAuthoringActions
                  binding={termAuthoring}
                  value={fields.tags ?? []}
                  onChange={(tags) => update({ tags })}
                  disabled={!writable || saving || selecting}
                />
              }
            >
              <TokenField
                key={selected?.id ?? newTermSession}
                label="术语标签"
                value={fields.tags ?? []}
                onChange={(tags) => update({ tags })}
                normalize={(text) =>
                  text.normalize("NFKC").trim().replace(/\s+/gu, " ")
                }
                multiple
                limit={20}
                itemLimit={80}
                suggestions={catalog?.popular_tags ?? []}
                compactLabel
                disabled={!writable || saving || selecting}
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-relations"
              title="关联术语"
              description="根据正文提及、其他词条对本词条的提及和共同标签推荐。手动添加的词条优先，排除只影响当前页。"
            >
              <TermRelationsEditor
                key={selected?.id ?? newTermSession}
                termId={selected?.id ?? newTermSession}
                fields={fields}
                onChange={update}
                disabled={!writable || saving || selecting}
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-articles"
              title="关联文章"
              description="自动列出引用或提及本词条、使用共同标签的公开文章。可手动添加或排除，保存后生效。"
            >
              <TermArticlesEditor
                key={selected?.id ?? newTermSession}
                termId={selected?.id ?? newTermSession}
                fields={fields}
                onChange={update}
                disabled={!writable || saving || selecting}
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-matching"
              title="匹配规则"
              description="在标题和别名之外补充普通匹配或受限正则，并在保存前验证匹配结果。"
            >
              <MatchingRulesEditor
                fields={fields}
                onChange={update}
                baseUrl={baseUrl}
                csrfToken={csrfToken}
                disabled={!writable || saving || selecting}
              />
            </SettingsSection>
            <GlossaryTermHooks
              key={`${selected?.id ?? "new"}:${newTermSession}`}
              termId={selected?.id ?? null}
              writable={writable}
              pendingHooks={pendingHooks}
              onStateChange={setHookState}
              onPendingHooksChange={setPendingHooks}
            />
            <SettingsSection
              id="glossary-content"
              title="悬浮提示"
              description="简短摘要可留空；默认悬浮内容直接使用上方术语正文。"
            >
              <AuthoringField
                className="admin-settings-field"
                label="简短提示（可选）"
                binding={{
                  ...termAuthoring,
                  field: "summary",
                  source: () => ({
                    ...termAuthoring.source(),
                    summary: undefined,
                  }),
                }}
                value={fields.summary ?? ""}
                rows={3}
                maxLength={500}
                disabled={!writable || saving || selecting}
                placeholder="可留空；默认直接使用上方术语正文作为悬浮内容。"
                onChange={(summary) => update({ summary })}
                hint="可选。仅在站点提示内容来源设为“简短提示”时使用。"
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-seo"
              key={selected?.id ?? newTermSession}
              title="搜索与分享"
              description="设置搜索结果和社交平台分享时使用的标题、描述和图片。"
            >
              <SeoFieldsEditor
                authoring={termAuthoring}
                value={fields}
                onChange={update}
                disabled={!writable || saving || selecting}
                content={{
                  kind: "glossary",
                  id: selected?.id,
                  title: fields.title,
                  summary: fields.summary,
                  path:
                    fields.slug || slugify(fields.title)
                      ? glossaryTermPath(
                          {
                            slug: fields.slug || slugify(fields.title),
                            language: fields.language ?? "*",
                          },
                          languages,
                        )
                      : undefined,
                  language:
                    fields.language === "*"
                      ? languages.default_code
                      : fields.language,
                  cover: featureImage,
                  share_image_url:
                    fields.share_image_media_id &&
                    fields.share_image_media_id ===
                      selected?.share_image_media_id
                      ? selected.share_image_url
                      : undefined,
                  published: selected?.status === "published",
                  aliases: fields.aliases,
                }}
              />
            </SettingsSection>
            <SettingsSection
              id="glossary-publication"
              title="发布状态"
              description="草稿不会公开；归档会保留记录，但停止出现在目录和正文提示中。"
            >
              <div className="admin-settings-field">
                <label htmlFor={statusId}>
                  <UiText text="状态" />
                </label>
                <Select
                  id={statusId}
                  name="glossary-status"
                  label="发布状态"
                  aria-describedby={statusHintId}
                  value={fields.status}
                  options={Object.entries(statusMeta).map(([value, item]) => ({
                    value,
                    label: item.label,
                  }))}
                  onValueChange={(value) =>
                    update({ status: value as Fields["status"] })
                  }
                />
                <small id={statusHintId}>
                  <UiText text="发布后会进入公开术语目录，并在命中的文章中显示提示。" />
                </small>
              </div>
            </SettingsSection>
          </fieldset>
          {error && (
            <div className="admin-settings-message is-error" role="alert">
              <Icon name="warning" />
              <span>{error}</span>
            </div>
          )}
          {message && (
            <p className="admin-settings-message" role="status">
              <Icon name="check" />
              <span>{message}</span>
            </p>
          )}
          <SettingsSaveBar
            dirty={writable && dirty && !selecting && !dragging}
            busy={busy}
            invalid={uploading || hookState.dirty}
            status={
              selected
                ? t("已读取版本 {revision}", { revision: selected.revision })
                : writable
                  ? t("新术语尚未保存")
                  : t("当前账号只有读取权限")
            }
            delivery={
              selected ? (
                <span
                  className="admin-badge admin-status-badge"
                  data-tone={statusMeta[selected.status].tone}
                >
                  <Icon name={statusMeta[selected.status].icon} />
                  <UiText text={statusMeta[selected.status].label} />
                </span>
              ) : (
                <span className="admin-badge">
                  <UiText text="新词条" />
                </span>
              )
            }
            onReset={reset}
            onSave={save}
          >
            {hookState.dirty && (
              <small>
                <UiText text="请先保存或撤销正在编辑的页面触发。" />
              </small>
            )}
          </SettingsSaveBar>
        </Form>
      </div>
    </div>
  );
}
