"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import type {
  BuilderComponentDefinition,
  BuilderDevice,
  BuilderDocument,
  BuilderField,
  BuilderNode,
  BuilderParameter,
  BuilderValue,
  BuilderValues,
} from "@/core/builder/types";
import {
  builderEntries,
  builderId,
  findBuilderLocation,
  type BuilderPosition,
  updateBuilderNode,
} from "@/core/builder/document";
import { layoutFields, layoutRecord } from "@/core/builder/layout";
import { UiText, useT } from "@/core/i18n/provider";
import type { MediaItem } from "@/core/contracts/settings";
import { Icon } from "../../components/icon";
import { Button, TextField } from "../../components/ui/primitives";
import { FormField } from "../../components/ui/form-field";
import { Select } from "../../components/ui/select";
import { Checkbox } from "../../components/ui/checkbox";
import { ConfirmPopover } from "../../components/ui/confirm-popover";
import { AuthoredCssField } from "../components/authored-css-field";
import { componentCssLimit } from "@/core/rendering/authored-css";
import { builderIcon, type BuilderRenderContext } from "../../builder/content";
import { BuilderControl } from "./inspector-field";
import { isNumeric, NumericControl } from "./inspector-number";
import styles from "./editor.module.css";
import inspectorStyles from "./inspector.module.css";
import { VideoFields, videoDraft } from "../media/video-fields";

export function BuilderInspector({
  document,
  node,
  definitions,
  view,
  linked,
  disabled,
  parameters,
  onParametersChange,
  device,
  context,
  onMedia,
  onChange,
  onSelect,
  onInlineEdit,
  onCopy,
  onRemove,
  onMove,
}: {
  document: BuilderDocument;
  node?: BuilderNode;
  definitions: ReadonlyMap<string, BuilderComponentDefinition>;
  view: "props" | "parameters";
  linked: boolean;
  disabled: boolean;
  parameters: BuilderValues;
  onParametersChange?: (values: BuilderValues) => void;
  device: BuilderDevice;
  context: BuilderRenderContext;
  onMedia: (item: MediaItem) => void;
  onChange: (nodes: BuilderNode[]) => void;
  onSelect: (id: string) => void;
  onInlineEdit?: (id: string) => void;
  onCopy: (node: BuilderNode) => void;
  onRemove: (node: BuilderNode) => void;
  onMove: (node: BuilderNode, position: BuilderPosition) => void;
}) {
  const t = useT();
  if (view === "parameters") {
    const parameterList = builderEntries(document.nodes).flatMap((entry) =>
      Object.entries(entry.parameters ?? {}).map(([key, parameter]) => ({
        entry,
        key,
        parameter,
        field: definitions
          .get(entry.type)
          ?.fields?.find((field) => field.key === key),
      })),
    );
    return (
      <div className={styles.panelBody}>
        {!parameterList.length ? (
          <PanelEmpty
            icon="settings"
            title="暂无页面参数"
            description={
              linked
                ? "此模板未提供可编辑参数。"
                : "在组件属性中勾选「作为参数」，即可在这里集中管理。"
            }
          />
        ) : (
          <div className={styles.fields}>
            {linked && (
              <p className={styles.tip}>
                <UiText text="在此填写当前页面使用的值。清除覆盖后将跟随模板。" />
              </p>
            )}
            {parameterList.map(({ entry, key, parameter, field }) => {
              const name = parameter.label || (field ? t(field.label) : key);
              if (!linked)
                return (
                  <Button
                    className={styles.parameterSummary}
                    key={parameter.id}
                    onClick={() => onSelect(entry.id)}
                  >
                    <Icon name={builderIcon(entry)} />
                    <span>
                      {name}
                      <small>
                        <UiText
                          text={
                            parameter.keep_default !== false
                              ? "保留模板默认值"
                              : "由页面填写"
                          }
                        />
                      </small>
                    </span>
                    <Icon name="chevron" />
                  </Button>
                );
              const overridden = Object.hasOwn(parameters, parameter.id);
              return (
                <div className={styles.fieldGroup} key={parameter.id}>
                  {field ? (
                    <BuilderControl
                      field={{ ...field, label: name }}
                      value={
                        overridden
                          ? parameters[parameter.id]
                          : parameter.keep_default !== false
                            ? entry.props[key]
                            : undefined
                      }
                      disabled={disabled || !onParametersChange}
                      onChange={(value) =>
                        onParametersChange?.({
                          ...parameters,
                          [parameter.id]: value,
                        })
                      }
                      context={context}
                      onMedia={onMedia}
                    />
                  ) : (
                    <p className={styles.tip}>
                      {name} · <UiText text="组件当前不可用" />
                    </p>
                  )}
                  {overridden && (
                    <Button
                      className={styles.reset}
                      disabled={disabled || !onParametersChange}
                      onClick={() => {
                        const next = { ...parameters };
                        delete next[parameter.id];
                        onParametersChange?.(next);
                      }}
                    >
                      <Icon name="undo" />
                      <UiText text="恢复模板值" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
  if (!node)
    return (
      <div className={styles.panelBody}>
        <PanelEmpty
          icon="sliders"
          title="选择一个组件"
          description="在实时预览或结构列表中选择组件，编辑内容和布局。"
        />
      </div>
    );
  return (
    <NodeProperties
      key={node.id}
      node={node}
      definition={definitions.get(node.type)}
      position={findBuilderLocation(document.nodes, node.id)}
      device={device}
      disabled={disabled}
      context={context}
      onMedia={onMedia}
      changeNode={(update) =>
        onChange(updateBuilderNode(document.nodes, node.id, update))
      }
      onInlineEdit={onInlineEdit}
      onMove={onMove}
      onCopy={onCopy}
      onRemove={onRemove}
    />
  );
}

const propertyTabs = ["content", "style", "advanced"] as const;
type PropertyTab = (typeof propertyTabs)[number];

function NodeProperties({
  node,
  definition,
  position,
  device,
  disabled,
  context,
  onMedia,
  changeNode,
  onInlineEdit,
  onMove,
  onCopy,
  onRemove,
}: {
  node: BuilderNode;
  definition?: BuilderComponentDefinition;
  position?: ReturnType<typeof findBuilderLocation>;
  device: BuilderDevice;
  disabled: boolean;
  context: BuilderRenderContext;
  onMedia: (item: MediaItem) => void;
  changeNode: (update: (entry: BuilderNode) => BuilderNode) => void;
  onInlineEdit?: (id: string) => void;
  onMove: (node: BuilderNode, position: BuilderPosition) => void;
  onCopy: (node: BuilderNode) => void;
  onRemove: (node: BuilderNode) => void;
}) {
  const t = useT();
  const id = useId();
  const [tab, setTab] = useState<PropertyTab>("content");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = position?.index ?? -1;
  const previous = position?.siblings[index - 1];
  const next = position?.siblings[index + 1];
  const afterNext = position?.siblings[index + 2];
  const setParameter = (key: string, parameter?: BuilderParameter) =>
    changeNode((entry) => {
      const exposed = { ...entry.parameters };
      if (parameter) exposed[key] = parameter;
      else delete exposed[key];
      return { ...entry, parameters: exposed };
    });
  const fields = definition?.fields ?? [];
  const video = node.type === "core.video";
  const styleFields = fields.filter(
    (field) =>
      (node.type === "core.banner" && field.key === "image") ||
      (node.type === "core.spacer" && field.key === "height") ||
      (node.type === "core.progress" &&
        !["label", "value"].includes(field.key)),
  );
  const contentFields = fields.filter((field) => !styleFields.includes(field));
  const labels = {
    content: definition?.container ? "布局" : "内容",
    style: "样式",
    advanced: "高级",
  };
  const icons = {
    content: definition?.container ? "grid" : "edit",
    style: "shapes",
    advanced: "settings",
  } as const;
  const renderFields = (fields: readonly BuilderField[]) =>
    fields.map((field) => {
      const parameter = node.parameters?.[field.key];
      return (
        <div className={styles.fieldGroup} key={field.key}>
          <BuilderControl
            field={field}
            value={node.props[field.key]}
            onChange={(value) =>
              changeNode((entry) => ({
                ...entry,
                props: { ...entry.props, [field.key]: value },
              }))
            }
            disabled={disabled}
            context={context}
            onMedia={onMedia}
            onInlineEdit={
              onInlineEdit &&
              field.key === "source" &&
              (node.type === "core.html" || node.type === "core.markdown")
                ? () => onInlineEdit(node.id)
                : undefined
            }
          />
          {field.expose !== false && (
            <div className={styles.parameterControls}>
              <label className={styles.checkbox}>
                <Checkbox
                  checked={Boolean(parameter)}
                  disabled={disabled}
                  onChange={(event) =>
                    setParameter(
                      field.key,
                      event.target.checked
                        ? {
                            id: builderId(),
                            label: t(field.label),
                            keep_default: true,
                          }
                        : undefined,
                    )
                  }
                />
                <UiText text="作为参数" />
              </label>
              {parameter && (
                <>
                  <TextField
                    className={styles.parameterLabel}
                    value={parameter.label}
                    disabled={disabled}
                    aria-label={t("参数名称")}
                    placeholder={t("参数名称")}
                    maxLength={80}
                    onChange={(event) =>
                      setParameter(field.key, {
                        ...parameter,
                        label: event.target.value,
                      })
                    }
                  />
                  <label className={styles.checkbox}>
                    <Checkbox
                      checked={parameter.keep_default !== false}
                      disabled={disabled}
                      onChange={(event) =>
                        setParameter(field.key, {
                          ...parameter,
                          keep_default: event.target.checked,
                        })
                      }
                    />
                    <UiText text="保留模板默认值" />
                  </label>
                </>
              )}
            </div>
          )}
        </div>
      );
    });
  const layout = (section: PropertyTab) => (
    <LayoutControls
      key={device}
      node={node}
      container={definition?.container}
      device={device}
      disabled={disabled}
      section={section}
      update={(value) => changeNode(() => value)}
    />
  );
  return (
    <div className={inspectorStyles.properties}>
      <div
        role="tablist"
        aria-label={t("组件属性")}
        className={inspectorStyles.tabs}
      >
        {propertyTabs.map((key, index) => (
          <Button
            key={key}
            ref={(button) => {
              tabs.current[index] = button;
            }}
            className={inspectorStyles.tab}
            id={`${id}-tab-${key}`}
            role="tab"
            tabIndex={tab === key ? 0 : -1}
            aria-selected={tab === key}
            aria-controls={`${id}-panel-${key}`}
            onClick={() => setTab(key)}
            onKeyDown={(event) => {
              const last = propertyTabs.length - 1;
              const target = {
                Home: 0,
                End: last,
                ArrowLeft: (index + last) % propertyTabs.length,
                ArrowRight: (index + 1) % propertyTabs.length,
              }[event.key];
              if (target === undefined) return;
              event.preventDefault();
              setTab(propertyTabs[target]);
              tabs.current[target]?.focus();
            }}
          >
            <Icon name={icons[key]} />
            <UiText text={labels[key]} />
          </Button>
        ))}
      </div>
      {propertyTabs.map((key) => (
        <div
          key={key}
          className={inspectorStyles.tabPanel}
          id={`${id}-panel-${key}`}
          aria-labelledby={`${id}-tab-${key}`}
          role="tabpanel"
          hidden={tab !== key}
        >
          {key === "content" && (
            <>
              {definition?.container && (
                <PropertySection title={definition.label} defaultOpen>
                  {layout("content")}
                </PropertySection>
              )}
              {contentFields.length > 0 && (
                <PropertySection
                  title={definition?.label ?? "组件属性"}
                  defaultOpen
                >
                  <div className={styles.fields}>
                    {renderFields(contentFields)}
                  </div>
                </PropertySection>
              )}
              {video && (
                <PropertySection title="视频播放器" defaultOpen>
                  <VideoFields
                    value={videoDraft(node.props)}
                    disabled={disabled}
                    onMedia={onMedia}
                    onChange={(patch) =>
                      changeNode((entry) => ({
                        ...entry,
                        props: { ...entry.props, ...patch },
                      }))
                    }
                  />
                </PropertySection>
              )}
              {!video && !definition?.container && !contentFields.length && (
                <p className={inspectorStyles.empty}>
                  <UiText
                    text={definition ? "暂无内容设置" : "组件当前不可用"}
                  />
                </p>
              )}
            </>
          )}
          {key === "style" && (
            <>
              {styleFields.length > 0 && (
                <PropertySection
                  title={
                    node.type === "core.banner"
                      ? "背景"
                      : node.type === "core.progress"
                        ? "进度条外观"
                        : "尺寸"
                  }
                  defaultOpen
                >
                  <div className={styles.fields}>
                    {renderFields(styleFields)}
                  </div>
                </PropertySection>
              )}
              <PropertySection title="对齐" defaultOpen>
                {layout("style")}
              </PropertySection>
              <PropertySection title="自定义样式">
                <AuthoredCssField
                  label="组件 CSS"
                  value={node.css}
                  disabled={disabled}
                  limit={componentCssLimit}
                  onChange={(css) =>
                    changeNode((entry) => ({ ...entry, css: css || undefined }))
                  }
                />
              </PropertySection>
            </>
          )}
          {key === "advanced" && (
            <>
              <PropertySection title="边距" defaultOpen>
                {layout("advanced")}
              </PropertySection>
              <PropertySection title="组件操作">
                <div className={inspectorStyles.actions}>
                  <Button
                    className="admin-icon-button"
                    aria-label={t("上移组件")}
                    title={t("上移组件")}
                    disabled={disabled || !previous}
                    onClick={() =>
                      position &&
                      previous &&
                      onMove(node, {
                        parentId: position.parentId,
                        beforeId: previous.id,
                      })
                    }
                  >
                    <Icon name="up" />
                  </Button>
                  <Button
                    className="admin-icon-button"
                    aria-label={t("下移组件")}
                    title={t("下移组件")}
                    disabled={disabled || !next}
                    onClick={() =>
                      position &&
                      onMove(node, {
                        parentId: position.parentId,
                        beforeId: afterNext?.id ?? null,
                      })
                    }
                  >
                    <Icon name="down" />
                  </Button>
                  <Button
                    className="admin-icon-button"
                    aria-label={t("复制组件")}
                    title={t("复制组件")}
                    disabled={disabled}
                    onClick={() => onCopy(node)}
                  >
                    <Icon name="copy" />
                  </Button>
                  <ConfirmPopover
                    label="移除组件"
                    title="移除此组件？"
                    description="如果组件包含其他组件，子组件也会移除。"
                    triggerClassName="admin-icon-button"
                    disabled={disabled}
                    onConfirmed={() => onRemove(node)}
                  >
                    <Icon name="trash" />
                  </ConfirmPopover>
                </div>
              </PropertySection>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

function PropertySection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details
      className={inspectorStyles.section}
      open={defaultOpen || undefined}
    >
      <summary>
        <Icon name="chevron" />
        <UiText text={title} />
      </summary>
      <div className={inspectorStyles.sectionBody}>{children}</div>
    </details>
  );
}

function PanelEmpty({
  icon,
  title,
  description,
}: {
  icon: "settings" | "sliders";
  title: string;
  description: string;
}) {
  return (
    <div className={styles.panelEmpty}>
      <Icon name={icon} />
      <h3>
        <UiText text={title} />
      </h3>
      <p>
        <UiText text={description} />
      </p>
    </div>
  );
}

function LayoutControls({
  node,
  container,
  device,
  disabled,
  section,
  update,
}: {
  node: BuilderNode;
  container?: boolean;
  device: BuilderDevice;
  disabled: boolean;
  section: PropertyTab;
  update: (value: BuilderNode) => void;
}) {
  const id = useId();
  const layout = layoutRecord(node.props, device);
  const fixedGrid = node.type === "core.grid";
  const inheritedNumeric = (name: string, fallback: number) => {
    if (device === "desktop") return fallback;
    const tablet =
      device === "mobile"
        ? layoutRecord(node.props, "tablet")[name]
        : undefined;
    if (isNumeric(tablet)) return tablet;
    const desktop = layoutRecord(node.props, "desktop")[name];
    return isNumeric(desktop) ? desktop : fallback;
  };
  const key = device === "desktop" ? "layout" : device;
  const direction =
    typeof layout.direction === "string" ? layout.direction : "";
  const set = (name: string, value: BuilderValue) => {
    const next = { ...layout };
    if (value === null || value === "") delete next[name];
    else next[name] = value;
    update({ ...node, props: { ...node.props, [key]: next } });
  };
  const directionOptions = [
    { value: "", label: device === "mobile" ? "默认纵向" : "默认布局" },
    { value: "column", label: "纵向" },
    { value: "row", label: "横向" },
    { value: "grid", label: "网格" },
  ];
  return (
    <div className={styles.fields}>
      {section === "content" && container && !fixedGrid && (
        <FormField id={`${id}-direction`} label="排列方向">
          <Select
            id={`${id}-direction`}
            name={`${id}-direction`}
            label="排列方向"
            value={direction}
            onValueChange={(value) => set("direction", value)}
            options={directionOptions}
            disabled={disabled}
            programOptions
          />
        </FormField>
      )}
      {section === "content" &&
        container &&
        (fixedGrid ||
          direction === "grid" ||
          (device === "tablet" && !direction)) && (
          <NumericControl
            label="网格列数"
            value={layout.columns}
            defaultValue={
              fixedGrid && device === "mobile"
                ? 1
                : inheritedNumeric("columns", 2)
            }
            min={1}
            max={6}
            stepper
            disabled={disabled}
            onChange={(value) => set("columns", value)}
          />
        )}
      {section === "style" && (
        <FormField id={`${id}-align`} label="对齐方式">
          <Select
            id={`${id}-align`}
            name={`${id}-align`}
            label="对齐方式"
            value={typeof layout.align === "string" ? layout.align : ""}
            onValueChange={(value) => set("align", value)}
            options={[
              { value: "", label: "默认对齐" },
              { value: "start", label: "起始" },
              { value: "center", label: "居中" },
              { value: "end", label: "末端" },
              ...(container ? [{ value: "stretch", label: "拉伸" }] : []),
            ]}
            disabled={disabled}
            programOptions
          />
        </FormField>
      )}
      {layoutFields
        .filter((field) =>
          section === "advanced"
            ? field.key !== "gap"
            : section === "content" && container && field.key === "gap",
        )
        .map((field) => (
          <NumericControl
            key={field.key}
            label={field.label}
            value={layout[field.key]}
            defaultValue={inheritedNumeric(field.key, field.default)}
            min={0}
            max={field.max}
            unit="px"
            disabled={disabled}
            onChange={(value) => set(field.key, value)}
          />
        ))}
    </div>
  );
}
