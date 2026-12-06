"use client";
import {
  Children,
  Fragment,
  isValidElement,
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useAdminAccount, useAdminRequest } from "../account-context";
import { useManagedNode } from "../managed-node";
import { useAdminPluginRuntime } from "../../plugins/runtime/context";
import { OptionalPluginBoundary } from "../../plugins/runtime/optional-component";
import { SettingsForm } from "../../forms/renderer";
import { UiText } from "../../i18n/provider";
import {
  readGeneralSettings,
  readGeneralValues,
  saveGeneralValues,
  type GeneralCatalog,
  type GeneralComponent,
  type GeneralPage,
  type GeneralSource,
  type GeneralValues,
} from "../../contracts/settings";
import { Button } from "@/themes/argon/components/ui/primitives";
import {
  SettingsLoadingContext,
  SettingControlSkeleton,
} from "@/themes/argon/admin/components/loading-state";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "@/themes/argon/components/ui/loading-skeleton";
import { AdminPageHeading } from "@/themes/argon/admin/components/page-heading";
import { SettingsSectionCard } from "@/themes/argon/admin/settings/settings-section-card";
import {
  GeneralSaveDelivery,
  GeneralSaveFrame,
  useGeneralSaveSource,
} from "./save";
import { builtinSettingsTemplates, pluginTemplates } from "./templates";
import { nativeSections } from "./native";

const PageContext = createContext<GeneralPage | undefined>(undefined);
const DirectoryContext = createContext<GeneralCatalog | undefined>(undefined);
export const useGeneralSettingsCatalog = () => useContext(DirectoryContext);
export function useGeneralComponent(id?: string) {
  return useContext(PageContext)?.components?.find((c) => c.id === id);
}
export const useGeneralPage = () => useContext(PageContext);
type Value = string | boolean | number;
interface Binding {
  values: Record<string, Value>;
  disabled: boolean;
  loading: boolean;
  edit: (field: string, value: Value) => void;
}
function bindingStore() {
  const fields = new Map<string, Binding>();
  const listeners = new Set<() => void>();
  return {
    get: (id: string) => fields.get(id),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    register(ids: readonly string[], binding?: Binding) {
      for (const id of ids) {
        if (binding) fields.set(id, binding);
        else fields.delete(id);
      }
      for (const listener of listeners) listener();
    },
  };
}
const Bindings = createContext<ReturnType<typeof bindingStore> | null>(null);
function Source({
  source,
  page,
  node,
  epoch,
}: {
  source: GeneralSource;
  page: string;
  node: string;
  epoch: string;
}) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const admin = useAdminAccount().role === "admin";
  const store = useContext(Bindings);
  const [base, setBase] = useState<GeneralValues>();
  const [changes, setChanges] = useState<Record<string, Value>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const { side, owner, build } = source;
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    readGeneralValues(baseUrl, node, page, side, owner, {
      signal: controller.signal,
    })
      .then((r) => {
        if (!controller.signal.aborted) {
          setBase(r.data);
          setError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("设置读取失败");
      });
    return () => controller.abort();
  }, [baseUrl, node, page, side, owner, reload, admin]);
  const dirty = Object.keys(changes).length > 0;
  const reset = () => setChanges({});
  async function save() {
    if (!base || busy || !dirty) return false;
    setBusy(true);
    try {
      const r = await saveGeneralValues(
        baseUrl,
        node,
        page,
        side,
        owner,
        {
          expected_revision: base.revision,
          expected_build: build,
          source_epoch: epoch,
          changes,
        },
        csrfToken,
      );
      setBase(r.data);
      setChanges({});
      setError("");
      return true;
    } catch {
      setError("保存失败，请核对服务器版本。你的修改已保留。");
      return false;
    } finally {
      setBusy(false);
    }
  }
  useGeneralSaveSource({ dirty, busy, invalid: !base, reset, save });
  const binding = useMemo<Binding>(
    () => ({
      values: { ...base?.values, ...changes },
      disabled: !admin || !base || busy,
      loading: admin && !base && !error,
      edit: (id, value) =>
        setChanges((old) => {
          const next = { ...old, [id]: value };
          if (value === base?.values[id]) delete next[id];
          return next;
        }),
    }),
    [base, changes, admin, busy, error],
  );
  useLayoutEffect(() => {
    store?.register(source.fields, binding);
    return () => store?.register(source.fields);
  }, [store, source.fields, binding]);
  return (
    <>
      {dirty &&
        (page === "core.settings.theme" || page === "core.settings.site") && (
          <GeneralSaveDelivery>
            <span>
              {side === "backend" ? (
                <UiText text="后端插件" />
              ) : (
                <UiText text="保存到 {node}" values={{ node }} />
              )}{" "}
              · {owner}
            </span>
          </GeneralSaveDelivery>
        )}
      {error && (
        <div role="alert" className="admin-settings-message">
          <UiText text={error} />{" "}
          <Button
            className="admin-button"
            onClick={() => setReload((r) => r + 1)}
          >
            <UiText text="重新读取" />
          </Button>
        </div>
      )}
    </>
  );
}

export function useSettingControl(c?: GeneralComponent) {
  const runtime = useAdminPluginRuntime();
  if (!c) return;
  const name = c.control;
  for (const [owner, implementations] of runtime.components) {
    if (
      name.startsWith(owner + ".") &&
      runtime.settingControls[name] === (c.value_type ?? c.kind)
    )
      return implementations[name];
  }
}
export function SettingControl({
  component: c,
  value,
  disabled,
  onChange,
  loading = false,
}: {
  loading?: boolean;
  component: GeneralComponent;
  value?: Value;
  disabled: boolean;
  onChange: (v: Value) => void;
}) {
  const Custom = useSettingControl(c);
  const builtin =
    c.value_type === "integer"
      ? "form.number"
      : c.value_type === "boolean"
        ? "form.boolean"
        : c.choices?.length
          ? "form.select"
          : "form.text";
  const control = c.control.startsWith("form.") ? c.control : builtin;
  const pending = (
    <SettingControlSkeleton
      label={c.label}
      field={c.kind === "field"}
      control={control}
    />
  );
  if (loading) return pending;
  const fallback =
    c.kind === "field" ? (
      <SettingsForm
        model={{
          fields: [
            {
              key: c.id,
              label: c.label,
              component: control,
              props: {
                description: c.help,
                choices: c.choices?.map((v) => ({ label: v, value: v })),
              },
            },
          ],
        }}
        value={{ [c.id]: value }}
        disabled={disabled}
        onChange={(v) => {
          const x = v[c.id];
          if (
            typeof x === "string" ||
            typeof x === "boolean" ||
            typeof x === "number"
          )
            onChange(x);
        }}
      />
    ) : (
      <p className="admin-settings-hint">
        <UiText text={c.help || c.label} />
      </p>
    );
  return Custom ? (
    <OptionalPluginBoundary
      key={c.control}
      fallback={fallback}
      pending={pending}
    >
      {createElement(Custom, { component: c, value, disabled, onChange })}
    </OptionalPluginBoundary>
  ) : (
    fallback
  );
}

const noSubscribe = () => () => {};
function ExtensionSetting({ component }: { component: GeneralComponent }) {
  const store = useContext(Bindings);
  const read = useCallback(
    () => store?.get(component.id),
    [store, component.id],
  );
  const binding = useSyncExternalStore(
    store?.subscribe ?? noSubscribe,
    read,
    () => undefined,
  );
  return (
    <SettingControl
      component={component}
      loading={component.kind === "field" && binding?.loading}
      value={binding?.values[component.id]}
      disabled={component.kind === "field" && (!binding || binding.disabled)}
      onChange={(v) => binding?.edit(component.id, v)}
    />
  );
}
function genericOutlet(c: GeneralComponent) {
  return (
    !c.id.startsWith("host.") &&
    c.id !== "core.media-mirror.receiver" &&
    c.id !== "core.media-mirror-sender.sender"
  );
}
export function GeneralOutlet({ section }: { section: string }) {
  const page = useGeneralPage();
  return page?.components
    ?.filter((c) => c.section === section && genericOutlet(c))
    .map((c) => <ExtensionSetting key={c.id} component={c} />);
}

export function GeneralSectionContents({
  section,
  children,
}: {
  section: string;
  children: ReactNode;
}) {
  const page = useGeneralPage();
  if (!page) return children;
  const items = page.components?.filter((c) => c.section === section) ?? [];
  const elements = Children.toArray(children);
  const nativeId = (node: ReactNode) =>
    isValidElement<{ settingId?: string }>(node)
      ? node.props.settingId
      : undefined;
  const order = (id: string) => items.find((c) => c.id === id)?.order ?? 100;
  const ordered = elements.flatMap((node) => {
    const id = nativeId(node);
    return id ? [{ id, order: order(id), node }] : [];
  });
  for (const component of items.filter(genericOutlet))
    ordered.push({
      id: component.id,
      order: component.order ?? 100,
      node: <ExtensionSetting key={component.id} component={component} />,
    });
  ordered.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id, "en"));
  let index = 0;
  return (
    <>
      {elements.map((node) => (nativeId(node) ? ordered[index++].node : node))}
      {ordered.slice(index).map((entry) => (
        <Fragment key={entry.id}>{entry.node}</Fragment>
      ))}
    </>
  );
}
const DirectoryStatus = createContext({ failure: false, retry: () => {} });
export const useGeneralDirectoryStatus = () => useContext(DirectoryStatus);
export function GeneralDirectoryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const node = useManagedNode()?.selected ?? "";
  const { baseUrl } = useAdminRequest();
  const runtime = useAdminPluginRuntime();
  const [catalog, setCatalog] = useState<GeneralCatalog>();
  const [failure, setFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const identity = runtime.catalog?.revision;
  useEffect(() => {
    if (!node) return;
    const controller = new AbortController();
    readGeneralSettings(baseUrl, node, {
      signal: controller.signal,
      headers: { Accept: "application/json; page-owners=1" },
    })
      .then((r) => {
        if (!controller.signal.aborted && r.data.node_id === node) {
          setCatalog(r.data);
          setFailure(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailure(true);
      });
    return () => controller.abort();
  }, [baseUrl, node, identity, retry, runtime.backendPlugins]);
  const current = catalog?.node_id === node ? catalog : undefined;
  return (
    <DirectoryContext value={current}>
      <DirectoryStatus
        value={{
          failure,
          retry: () => {
            setFailure(false);
            setRetry((n) => n + 1);
          },
        }}
      >
        {children}
      </DirectoryStatus>
    </DirectoryContext>
  );
}
export function GeneralTemplateTitle() {
  const page = useGeneralPage();
  const catalog = useGeneralSettingsCatalog();
  const { failure } = useContext(DirectoryStatus);
  if (!page && !catalog && !failure)
    return (
      <LoadingSkeleton label="正在读取设置…" className="admin-page-heading">
        <h1>
          <SkeletonShape
            style={{ inlineSize: "6em", marginBlock: "0.325em" }}
          />
        </h1>
      </LoadingSkeleton>
    );
  return <AdminPageHeading title={page?.menu.label ?? "此设置页当前不可用"} />;
}
export function GeneralLabel({
  section,
  text,
}: {
  section: string;
  text: string;
}) {
  return (
    <UiText text={useGeneralComponent(`host.${section}`)?.label ?? text} />
  );
}
export function GeneralNativeSection({
  section,
  children,
}: {
  section: string;
  children: ReactNode;
}) {
  return (
    <GeneralNativePanel id={`host.${section}`}>
      {children}
      <GeneralOutlet section={section} />
    </GeneralNativePanel>
  );
}
export function GeneralNativePanel({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  const component = useGeneralComponent(id);
  const Control = useSettingControl(component);
  return component && Control ? (
    <OptionalPluginBoundary fallback={children} pending={children}>
      {createElement(Control, { component, disabled: false }, children)}
    </OptionalPluginBoundary>
  ) : (
    children
  );
}
/** Searchable native settings frames include contributed fields in their local directory. */
export function GeneralExtraSections({
  insideFrame = false,
}: {
  insideFrame?: boolean;
}) {
  const page = useGeneralPage();
  const id = page?.menu.meta.page_id ?? "";
  const replacedBody = useSettingControl(
    useGeneralComponent("host." + id + ".body"),
  );
  const inline =
    !replacedBody &&
    (id === "core.settings.theme" || id === "core.settings.site");
  if (inline !== insideFrame) return null;
  return page?.sections
    ?.filter(
      (s) =>
        !nativeSections[id]?.[s.id] &&
        page.components?.some((c) => c.section === s.id && genericOutlet(c)),
    )
    .map((s) => (
      <SettingsSectionCard key={s.id} id={s.id} title={s.label}>
        <GeneralOutlet section={s.id} />
      </SettingsSectionCard>
    ));
}

export function GeneralPageHost({
  pageId,
  children,
}: {
  pageId: string;
  children: ReactNode;
}) {
  const [store] = useState(bindingStore);
  const node = useManagedNode()?.selected ?? "";
  const runtime = useAdminPluginRuntime();
  const current = useGeneralSettingsCatalog();
  const { failure, retry } = useContext(DirectoryStatus);
  const local = useMemo(
    () => [...builtinSettingsTemplates, ...pluginTemplates(runtime.adminPages)],
    [runtime.adminPages],
  );
  const page =
    current?.pages.find((p) => p.menu.meta.page_id === pageId) ??
    local.find((p) => p.menu.meta.page_id === pageId);
  const content = (
    <>
      <GeneralNativePanel id={`host.${pageId}.body`}>
        {children}
      </GeneralNativePanel>
      {failure && (
        <div className="admin-settings-message" role="status">
          <UiText text="扩展设置目录未能载入" />
          <Button className="admin-button" onClick={retry}>
            <UiText text="重新读取" />
          </Button>
        </div>
      )}
      <GeneralExtraSections />
    </>
  );
  return (
    <SettingsLoadingContext value={true}>
      <PageContext.Provider value={page}>
        <Bindings.Provider value={store}>
          <GeneralSaveFrame>
            {content}
            {current?.sources[pageId]?.map((source) => (
              <Source
                key={`${node}:${pageId}:${source.side}:${source.owner}:${source.build}:${current.source_epoch}`}
                source={source}
                page={pageId}
                node={node}
                epoch={current.source_epoch}
              />
            ))}
          </GeneralSaveFrame>
        </Bindings.Provider>
      </PageContext.Provider>
    </SettingsLoadingContext>
  );
}
