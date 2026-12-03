"use client";
import { useGeneralSaveSource } from "@/core/admin/general-settings/save";

import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { AdminPagination } from "../components/admin-pagination";

import { useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type {
  TranslationCatalogEntry,
  TranslationChange,
} from "@/core/contracts/settings";
import { useLanguageCatalog, UiText, useT } from "@/core/i18n/provider";
import english from "@/core/i18n/en.json";
import { useTranslationSettings } from "@/core/settings/use-translations";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { Button, Form } from "../../components/ui/primitives";
import { CodeEditor } from "../../components/ui/code-editor";
import { DownloadButton } from "../../components/ui/download-button";
import { FilePicker } from "../../components/ui/file-picker";
import { Icon } from "../../components/icon";
import { LanguageFlag } from "../../components/language-flag";
import { AdminPageHeading } from "../components/page-heading";
import { UnsavedAccountChanges } from "../../account/unsaved";
import { SettingsLayout } from "./section-navigation";
import { SettingsSection } from "./shared";
import {
  draftIdentity,
  parseTranslationBundle,
  serializeTranslationBundle,
} from "@/core/settings/translation-transfer";
import { translationDraftKey } from "@/core/settings/translation-draft-storage";
import {
  TranslationProgress,
  TranslationTable,
  TranslationToolbar,
  type ScopeFilter,
  type TranslationStatus,
  type TranslationRow,
} from "./translation-list";
import styles from "./translations.module.css";

type Scope = TranslationCatalogEntry["scope"];
type Item = TranslationCatalogEntry;

const scopes: { value: Scope; label: string; hint: string }[] = [
  {
    value: "public",
    label: "前台界面",
    hint: "访客阅读、搜索、评论和公开组件。",
  },
  {
    value: "admin",
    label: "后台界面",
    hint: "管理页面、表单状态和后台提示。",
  },
  {
    value: "backend",
    label: "API 消息",
    hint: "后端以稳定消息键提供的提示文本。",
  },
];
const scopeFilters: {
  value: ScopeFilter;
  label: string;
  hint: string;
}[] = [
  {
    value: "all",
    label: "全部范围",
    hint: "所有界面范围与 API 消息。",
  },
  ...scopes,
];

const frontendCatalog: Item[] = Object.entries(
  english as Record<string, string>,
).map(([source, value]) => ({
  scope: "public",
  key: source,
  owner: "frontend",
  source,
  defaults: { "zh-CN": source, en: value },
}));

const frontendByKey = new Map(frontendCatalog.map((item) => [item.key, item]));

function unknownPlaceholders(value: string, source: string) {
  const allowed = new Set(
    [...source.matchAll(/(?<!\{)\{([a-zA-Z_]\w*)\}(?!\})/g)].map(
      (match) => match[1],
    ),
  );
  return [
    ...new Set(
      [...value.matchAll(/(?<!\{)\{([a-zA-Z_]\w*)\}(?!\})/g)]
        .map((match) => match[1])
        .filter((name) => !allowed.has(name)),
    ),
  ];
}

function parseScope(value: string | null): Scope | undefined {
  return scopes.find((item) => item.value === value)?.value;
}

function parseScopeFilter(value: string | null): ScopeFilter | undefined {
  return scopeFilters.find((item) => item.value === value)?.value;
}

export function TranslationSettingsPage() {
  const account = useAdminAccount();
  const { baseUrl } = useAdminRequest();
  const draftKey = translationDraftKey(baseUrl, account.id);
  return (
    <TranslationWorkspace
      key={draftKey}
      draftKey={draftKey}
      editable={can(account, "settings:write")}
    />
  );
}

function TranslationWorkspace({
  draftKey,
  editable,
}: {
  draftKey: string;
  editable: boolean;
}) {
  const t = useT();
  const languages = useLanguageCatalog();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const editor = useTranslationSettings(draftKey);
  const { drafts, updateDrafts, draftStorage, overrides, saved } = editor;
  const [scope, setScope] = useState<ScopeFilter>("all");
  const [locale, setLocale] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<TranslationStatus>("all");
  const [page, setPage] = useState(0);
  const [validationError, setValidationError] = useState("");
  const [transferError, setTransferError] = useState("");
  const [transferMessage, setTransferMessage] = useState("");
  const languageOptions = languages.languages
    .filter((item) => item.enabled)
    .map((item) => ({
      value: item.code,
      label: item.name,
      flag: item.flag,
    }));
  const selectedLocale =
    languageOptions.find((item) => item.value === locale)?.value ??
    languageOptions[0]?.value ??
    "zh-CN";
  const requestedDetailScope = parseScope(searchParams.get("scope"));
  const requestedDetailFilter = parseScopeFilter(searchParams.get("filter"));
  const requestedDetailLocale = searchParams.get("locale") ?? "";
  const requestedDetailKey = searchParams.get("key") ?? "";
  const detail =
    requestedDetailScope && requestedDetailLocale && requestedDetailKey
      ? {
          scope: requestedDetailScope,
          filter: requestedDetailFilter ?? requestedDetailScope,
          locale: requestedDetailLocale,
          key: requestedDetailKey,
        }
      : null;
  const viewScope = detail?.filter ?? scope;
  const viewLocale = detail?.locale ?? selectedLocale;
  const selectedLanguage = languages.languages.find(
    (item) => item.code === viewLocale,
  );
  const fallbackLocale =
    selectedLanguage?.ui_locale ??
    (viewLocale.toLowerCase().startsWith("en") ? "en" : "zh-CN");
  const allCatalog: Item[] = [
    ...frontendCatalog.map((item) => ({ ...item, scope: "public" as const })),
    ...frontendCatalog.map((item) => ({ ...item, scope: "admin" as const })),
    ...(editor.saved?.backend_catalog ?? []),
  ];
  const catalog = allCatalog.filter(
    (item) => viewScope === "all" || item.scope === viewScope,
  );
  const overrideFor = (item: Item) =>
    overrides?.get(draftIdentity(item.scope, viewLocale, item.key));
  const defaultFor = (item: Item) =>
    item.defaults?.[viewLocale] ??
    item.defaults?.[fallbackLocale] ??
    item.defaults?.["zh-CN"] ??
    item.defaults?.en ??
    "";
  const progress = catalog.reduce(
    (counts, item) => {
      if (overrideFor(item)) counts.translated += 1;
      else if (defaultFor(item)) counts.fallback += 1;
      else counts.missing += 1;
      return counts;
    },
    { translated: 0, fallback: 0, missing: 0 },
  );
  const needle = search.normalize("NFKC").trim().toLocaleLowerCase();
  const filtered = catalog.filter((item) => {
    const override = overrideFor(item);
    const nativeDefault = item.defaults?.[viewLocale];
    const fallback = defaultFor(item);
    const matchesStatus =
      status === "all"
        ? true
        : status === "custom"
          ? Boolean(override)
          : status === "missing"
            ? !nativeDefault && !override
            : status === "fallback"
              ? !nativeDefault && Boolean(fallback)
              : Boolean(override && override.source !== item.source);
    if (!matchesStatus) return false;
    if (!needle) return true;
    return [item.key, item.source, nativeDefault, override?.value, item.owner]
      .filter((value): value is string => Boolean(value))
      .some((value) =>
        value.normalize("NFKC").toLocaleLowerCase().includes(needle),
      );
  });
  const pageSize = 40;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const rows = filtered.slice(
    currentPage * pageSize,
    (currentPage + 1) * pageSize,
  );
  const draftFor = (item: Item) =>
    drafts[draftIdentity(item.scope, viewLocale, item.key)] ??
    overrideFor(item)?.value ??
    "";
  const translationRows: TranslationRow[] = rows.map((item) => {
    const fallback = defaultFor(item);
    return {
      item,
      current: draftFor(item).trim() || fallback,
      state: overrideFor(item) ? "custom" : fallback ? "fallback" : "missing",
    };
  });
  const setDraft = (item: Item, value: string) => {
    setValidationError("");
    setTransferError("");
    updateDrafts((current) => ({
      ...current,
      [draftIdentity(item.scope, viewLocale, item.key)]: value,
    }));
  };
  const backendByKey = useMemo(
    () => new Map(saved?.backend_catalog.map((item) => [item.key, item])),
    [saved?.backend_catalog],
  );
  const dirtyChanges = useMemo(() => {
    const changes: TranslationChange[] = [];
    if (!overrides) return changes;
    for (const [id, value] of Object.entries(drafts)) {
      const [draftScope, draftLocale, ...parts] = id.split("\0");
      const key = parts.join("\0");
      const item = (
        draftScope === "backend" ? backendByKey : frontendByKey
      ).get(key);
      if (!item) continue;
      const previous = overrides.get(id)?.value ?? "";
      if (value.trim() !== previous) {
        changes.push({
          scope: draftScope as Scope,
          locale: draftLocale,
          key,
          source: item.source,
          value: value.trim() || null,
        });
      }
    }
    return changes;
  }, [backendByKey, drafts, overrides]);
  const resetDrafts = () => {
    updateDrafts(() => ({}));
    setTransferMessage("");
    setTransferError("");
  };
  const save = async () => {
    if (!editable || editor.loading) return false;
    setTransferMessage("");
    for (const change of dirtyChanges) {
      if (
        change.value &&
        unknownPlaceholders(change.value, change.source).length
      ) {
        setValidationError(
          t("“{source}”包含原文中不存在的占位符。", {
            source: change.key,
          }),
        );
        return;
      }
    }
    setValidationError("");
    return editor.save(dirtyChanges);
  };
  const hosted = useGeneralSaveSource({
    dirty: dirtyChanges.length > 0,
    busy: editor.busy,
    invalid:
      !editable ||
      editor.loading ||
      dirtyChanges.some(
        (c) => !!c.value && unknownPlaceholders(c.value, c.source).length > 0,
      ),
    save,
    reset: resetDrafts,
  });
  const importTranslations = async (files: File[]) => {
    setTransferError("");
    setTransferMessage("");
    if (!editor.saved || !files.length) return;
    if (files.length !== 1) {
      setTransferError("一次只能导入一个 JSON 文件。");
      return;
    }
    const file = files[0];
    if (file.size > 8 * 1024 * 1024) {
      setTransferError("翻译文件不能超过 8 MB。");
      return;
    }
    try {
      const parsed = parseTranslationBundle(await file.text());
      const availableLocales = new Set([
        "zh-CN",
        "en",
        ...languageOptions.map((item) => item.value),
      ]);
      const sources = new Map(
        allCatalog.map((item) => [`${item.scope}\0${item.key}`, item.source]),
      );
      const imported: Record<string, string> = {};
      for (const entry of parsed.entries) {
        if (!availableLocales.has(entry.locale))
          throw new Error(`导入文件包含未启用的语言：${entry.locale}`);
        const source = sources.get(`${entry.scope}\0${entry.key}`);
        if (!source)
          throw new Error(`导入文件包含不存在的翻译键：${entry.key}`);
        const value = entry.value.trim();
        if (value && unknownPlaceholders(value, source).length)
          throw new Error(`翻译“${entry.key}”包含原文中不存在的占位符。`);
        imported[draftIdentity(entry.scope, entry.locale, entry.key)] = value;
      }
      updateDrafts((current) => ({ ...current, ...imported }));
      setTransferMessage(
        t("已导入 {count} 项翻译，发布后生效。", {
          count: parsed.entries.length,
        }),
      );
    } catch (reason) {
      setTransferError(
        reason instanceof Error ? reason.message : "导入文件无效。",
      );
    }
  };
  const currentScope = scopeFilters.find((item) => item.value === viewScope)!;
  const currentLanguage = languageOptions.find(
    (item) => item.value === viewLocale,
  );
  const detailItem = detail
    ? catalog.find(
        (item) => item.scope === detail.scope && item.key === detail.key,
      )
    : undefined;
  const detailItemScope = detailItem
    ? scopes.find((item) => item.value === detailItem.scope)
    : undefined;
  const detailOverride = detailItem ? overrideFor(detailItem) : undefined;
  const detailFallback = detailItem ? defaultFor(detailItem) : "";
  const detailId =
    detailItem && draftIdentity(detailItem.scope, viewLocale, detailItem.key);
  const detailDraft = detailId ? drafts[detailId] : undefined;
  const detailIndex = detailItem
    ? filtered.findIndex(
        (item) =>
          item.scope === detailItem.scope && item.key === detailItem.key,
      )
    : -1;
  const openDetail = (item: Item) => {
    const params = new URLSearchParams();
    params.set("scope", item.scope);
    params.set("filter", detail?.filter ?? scope);
    params.set("locale", detail?.locale ?? selectedLocale);
    params.set("key", item.key);
    window.history.pushState(null, "", `${pathname}?${params.toString()}`);
  };
  const openAdjacent = (offset: number) => {
    const nextItem = filtered[detailIndex + offset];
    if (detail && nextItem) openDetail(nextItem);
  };
  const changeLocale = (value: string) => {
    setLocale(value);
    setPage(0);
    if (!detail) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("scope", detail.scope);
    params.set("filter", detail.filter);
    params.set("locale", value);
    params.set("key", detail.key);
    window.history.replaceState(null, "", `${pathname}?${params.toString()}`);
  };
  const changeScope = (value: ScopeFilter) => {
    setScope(value);
    setPage(0);
    if (!detail) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("scope", value === "all" ? detail.scope : value);
    params.set("filter", value);
    params.set("locale", detail.locale);
    params.set("key", detail.key);
    window.history.replaceState(null, "", `${pathname}?${params.toString()}`);
  };
  const listControls = (
    <>
      <TranslationToolbar
        scope={viewScope}
        locale={viewLocale}
        status={status}
        search={search}
        languageOptions={languageOptions}
        scopeOptions={scopeFilters}
        onScope={changeScope}
        onLocale={changeLocale}
        onStatus={(value) => {
          setStatus(value);
          setPage(0);
        }}
        onSearch={(value) => {
          setSearch(value);
          setPage(0);
        }}
      />
      <TranslationProgress {...progress} />
    </>
  );
  const closeDetail = () => window.history.replaceState(null, "", pathname);
  const transferActions = editor.saved ? (
    <div className={styles.transferActions}>
      <DownloadButton
        className="admin-button"
        filename={`everunfold-translations-${new Date()
          .toISOString()
          .slice(0, 10)}.json`}
        content={() =>
          serializeTranslationBundle(editor.saved?.overrides ?? [], drafts)
        }
      >
        <Icon name="download" />
        <UiText text="导出 JSON" />
      </DownloadButton>
      <FilePicker
        className="admin-button"
        label="导入 JSON"
        display={<UiText text="导入 JSON" />}
        accept=".json,application/json"
        disabled={!editable || editor.busy}
        onFiles={(files) => void importTranslations(files)}
      />
    </div>
  ) : null;
  return (
    <SettingsLayout fullWidth>
      <UnsavedAccountChanges
        dirty={dirtyChanges.length > 0}
        busy={editor.busy}
      />
      <AdminPageHeading
        title="翻译字符串"
        description="以只读内置语言包为基础，只为当前站点保存差异覆盖。"
      />
      <Form
        data-general-submit
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset className="admin-settings-form" disabled={editor.busy}>
          {detail ? (
            <SettingsSection
              id="translation-detail"
              title="编辑翻译"
              description="检查原文和上下文，维护当前语言的译文。"
              action={
                <div className={styles.sectionActions}>
                  {transferActions}
                  <Button className="admin-button" onClick={closeDetail}>
                    <Icon name="arrow-left" />
                    <UiText text="返回列表" />
                  </Button>
                </div>
              }
            >
              {editor.loading ? (
                <AdminLoadingState label="正在读取翻译设置…" />
              ) : !detailItem ? (
                <div className={styles.missingDetail}>
                  <p>
                    <UiText text="该翻译条目已不存在。" />
                  </p>
                  <Button className="admin-button" onClick={closeDetail}>
                    <UiText text="返回查看所有翻译字符串。" />
                  </Button>
                </div>
              ) : (
                <div className={styles.detail}>
                  {listControls}
                  <TranslationTable
                    rows={translationRows}
                    activeItem={detailItem}
                    compact
                    onOpen={openDetail}
                  />
                  <div className={styles.detailGrid}>
                    <div className={styles.detailMain}>
                      <section
                        className={`${styles.detailPane} ${styles.sourcePane}`}
                      >
                        <div className={styles.paneHeading}>
                          <h3>
                            <UiText text="原文" />
                          </h3>
                          <span>{detailItem.owner}</span>
                        </div>
                        <div className={styles.codeEditorFrame}>
                          <CodeEditor
                            value={detailItem.source}
                            onChange={() => undefined}
                            label={t("原文")}
                            language={[]}
                            disabled
                          />
                        </div>
                      </section>
                      <section className={styles.detailPane}>
                        <div className={styles.paneHeading}>
                          <h3>
                            <UiText text="译文" />
                          </h3>
                          <span>
                            <UiText
                              text={currentLanguage?.label ?? viewLocale}
                            />
                          </span>
                        </div>
                        <div className={styles.codeEditorFrame}>
                          <CodeEditor
                            value={draftFor(detailItem)}
                            onChange={(value) => setDraft(detailItem, value)}
                            label={t("翻译：{source}", {
                              source: detailItem.source,
                            })}
                            language={[]}
                            disabled={!editable || editor.busy}
                          />
                        </div>
                        <small className={styles.translationHint}>
                          {detailOverride ? (
                            <UiText text="正在覆盖基础文本" />
                          ) : detailFallback ? (
                            <UiText text="当前使用基础文本" />
                          ) : (
                            <UiText text="当前没有可回退的基础文本" />
                          )}
                        </small>
                        <div className={styles.translationActions}>
                          <small>
                            <UiText text="留空并保存后恢复基础文本。" />
                          </small>
                        </div>
                      </section>
                    </div>
                    <aside className={styles.detailSidebar}>
                      <section className={styles.detailPane}>
                        <div className={styles.paneHeading}>
                          <h3>
                            <UiText text="上下文" />
                          </h3>
                        </div>
                        <p className={styles.contextText}>
                          <UiText text={detailItemScope?.hint ?? ""} />
                        </p>
                        <dl className={styles.metaList}>
                          <div>
                            <dt>
                              <UiText text="翻译范围" />
                            </dt>
                            <dd>
                              <UiText text={detailItemScope?.label ?? ""} />
                            </dd>
                          </div>
                          <div>
                            <dt>
                              <UiText text="翻译语言" />
                            </dt>
                            <dd>
                              {currentLanguage && (
                                <LanguageFlag value={currentLanguage.flag} />
                              )}
                              {currentLanguage?.label ?? viewLocale}
                            </dd>
                          </div>
                          <div>
                            <dt>
                              <UiText text="所有者" />
                            </dt>
                            <dd>{detailItem.owner}</dd>
                          </div>
                          <div>
                            <dt>
                              <UiText text="翻译键名" />
                            </dt>
                            <dd>
                              <code>{detailItem.key}</code>
                            </dd>
                          </div>
                          <div>
                            <dt>
                              <UiText text="翻译状态" />
                            </dt>
                            <dd>
                              <span
                                className="admin-badge admin-status-badge"
                                data-tone={
                                  detailOverride ? "positive" : "neutral"
                                }
                              >
                                <Icon
                                  name={detailOverride ? "check" : "edit"}
                                />
                                {detailOverride ? (
                                  <UiText text="已自定义" />
                                ) : (
                                  <UiText text="基础文本" />
                                )}
                              </span>
                            </dd>
                          </div>
                          {detailId &&
                            detailDraft !== undefined &&
                            detailDraft.trim() !==
                              (detailOverride?.value ?? "") && (
                              <div>
                                <dt>
                                  <UiText text="服务器上的最新内容" />
                                </dt>
                                <dd>
                                  {detailOverride?.value ??
                                    (detailFallback || t("暂无译文"))}
                                </dd>
                                <dd>
                                  <Button
                                    className="admin-button"
                                    disabled={!editable || editor.busy}
                                    onClick={() =>
                                      updateDrafts((current) => {
                                        const next = { ...current };
                                        delete next[detailId];
                                        return next;
                                      })
                                    }
                                  >
                                    <UiText text="撤销修改" />
                                  </Button>
                                </dd>
                              </div>
                            )}
                        </dl>
                        <Button
                          className="admin-button metaActions"
                          disabled={!editable || !detailOverride}
                          onClick={() => setDraft(detailItem, "")}
                        >
                          <Icon name="refresh" />
                          <UiText text="还原默认值" />
                        </Button>
                      </section>
                    </aside>
                  </div>
                  <div className={styles.detailPager}>
                    <Button
                      className="admin-button"
                      disabled={detailIndex <= 0}
                      onClick={() => openAdjacent(-1)}
                    >
                      <Icon name="chevron-left" />
                      <UiText text="上一条" />
                    </Button>
                    <span>
                      {t("当前筛选内共 {count} 条", {
                        count: filtered.length,
                      })}
                    </span>
                    <Button
                      className="admin-button"
                      disabled={
                        detailIndex < 0 || detailIndex + 1 >= filtered.length
                      }
                      onClick={() => openAdjacent(1)}
                    >
                      <UiText text="下一条" />
                      <Icon name="chevron" />
                    </Button>
                  </div>
                </div>
              )}
            </SettingsSection>
          ) : (
            <SettingsSection
              id="translation-overrides"
              title="翻译覆盖"
              description="列表提供键名、原文和译文概览；点击一行进入详情编辑。"
              action={
                <div className={styles.sectionActions}>{transferActions}</div>
              }
            >
              <div className={styles.workspace}>
                {listControls}
                <p className={styles.scopeHint}>
                  <UiText text={currentScope.hint} />
                  <span>
                    {filtered.length} / {catalog.length}
                  </span>
                </p>
                {editor.loading ? (
                  <AdminLoadingState label="正在读取翻译设置…" />
                ) : rows.length === 0 ? (
                  <p className={styles.empty}>
                    <UiText text="没有匹配的翻译字符串。" />
                  </p>
                ) : (
                  <TranslationTable
                    rows={translationRows}
                    onOpen={openDetail}
                  />
                )}
                <AdminPagination
                  className={styles.pagination}
                  page={currentPage + 1}
                  pages={pageCount}
                  onChange={(page) => setPage(page - 1)}
                />
              </div>
            </SettingsSection>
          )}
        </fieldset>
        {(editor.error || validationError || transferError) && (
          <div className="admin-settings-message is-error" role="alert">
            <span>
              {validationError ||
                (transferError ? t(transferError) : "") ||
                t(editor.error)}
            </span>
            {editor.error && (
              <Button
                className="admin-button"
                onClick={() => void editor.reload()}
              >
                <UiText text="重新读取" />
              </Button>
            )}
          </div>
        )}
        {editor.message && (
          <p className="admin-settings-message" role="status">
            {t(editor.message)}
          </p>
        )}
        {transferMessage && (
          <p className="admin-settings-message" role="status">
            {transferMessage}
          </p>
        )}
        <div
          className={
            hosted ? "admin-settings-message" : "admin-settings-savebar"
          }
        >
          <div>
            <span>
              {dirtyChanges.length ? (
                draftStorage === "saving" ? (
                  <UiText text="正在保存本机草稿…" />
                ) : draftStorage === "error" ? (
                  t("本机草稿保存失败，{count} 项仍待发布", {
                    count: dirtyChanges.length,
                  })
                ) : (
                  t("草稿已实时保存到本机 · {count} 项待发布", {
                    count: dirtyChanges.length,
                  })
                )
              ) : (
                t("已读取翻译版本 {revision}", {
                  revision: editor.saved?.revision ?? "",
                })
              )}
            </span>
          </div>
          {!hosted && (
            <div className="admin-settings-actions">
              <Button
                className="admin-button"
                disabled={!dirtyChanges.length || editor.busy}
                onClick={resetDrafts}
              >
                <UiText text="撤销修改" />
              </Button>
              <Button
                className="admin-button admin-button-primary"
                type="submit"
                disabled={
                  !editable ||
                  !dirtyChanges.length ||
                  editor.busy ||
                  editor.loading
                }
              >
                <Icon name={editor.busy ? "refresh" : "upload"} />
                <UiText text={editor.busy ? "正在发布" : "发布"} />
              </Button>
            </div>
          )}
        </div>
      </Form>
    </SettingsLayout>
  );
}
