"use client";

import { useId, useState } from "react";
import type { BuilderField, BuilderValue } from "@/core/builder/types";
import { hexColor } from "@/core/colors";
import type { MediaItem } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { mediaReferenceId, siteMediaReference } from "@/core/media/references";
import type { BuilderRenderContext } from "../../builder/content";
import { Icon } from "../../components/icon";
import { Checkbox } from "../../components/ui/checkbox";
import { ColorPicker } from "../../components/ui/color-picker";
import { FormField } from "../../components/ui/form-field";
import { Modal } from "../../components/ui/modal";
import { Button, TextArea, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import { MediaPickerDialog } from "../media/media-picker-dialog";
import { ShortcodePicker } from "../shortcodes/picker";
import { BuilderBlockSourceEditor } from "./block-source-editor";
import { NumericControl } from "./inspector-number";
import styles from "./editor.module.css";
import inspectorStyles from "./inspector.module.css";

type FieldProps = {
  field: BuilderField;
  value?: BuilderValue;
  onChange: (value: BuilderValue) => void;
  onInlineEdit?: () => void;
  disabled: boolean;
  context: BuilderRenderContext;
  onMedia: (item: MediaItem) => void;
};

export function BuilderControl({
  field,
  value,
  onChange,
  onInlineEdit,
  disabled,
  context,
  onMedia,
}: FieldProps) {
  const id = useId();
  const t = useT();
  const [media, setMedia] = useState(false);
  const [sourceEditor, setSourceEditor] = useState(false);
  const [shortcodes, setShortcodes] = useState(false);
  const text = typeof value === "string" ? value : "";
  const video = field.mediaKind === "video";
  if (field.type === "boolean")
    return (
      <label className={styles.checkbox}>
        <Checkbox
          checked={(value ?? field.default) === true}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <UiText text={field.label} />
      </label>
    );
  if (field.type === "number")
    return (
      <NumericControl
        label={field.label}
        value={value}
        defaultValue={field.default}
        min={field.min}
        max={field.max}
        disabled={disabled}
        onChange={onChange}
      />
    );
  let input;
  if (field.type === "select")
    input = (
      <Select
        id={id}
        name={id}
        label={field.label}
        options={field.options ?? []}
        value={text}
        onValueChange={onChange}
        disabled={disabled}
        programOptions
      />
    );
  else if (field.type === "textarea")
    input = (
      <TextArea
        id={id}
        rows={3}
        value={text}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  else if (field.type === "color") {
    const color = hexColor(text);
    const pickerLabel = t("选择颜色：{name}", { name: t(field.label) });
    input = (
      <div className={inspectorStyles.colorField}>
        <TextField
          id={id}
          value={text}
          placeholder={t("跟随配色")}
          spellCheck={false}
          maxLength={7}
          disabled={disabled}
          aria-invalid={Boolean(text && !color)}
          aria-describedby={text && !color ? `${id}-color-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <ColorPicker
          label={pickerLabel}
          compact
          value={color ?? (field.key === "track_color" ? "#e4dfed" : "#673bb7")}
          disabled={disabled}
          onChange={onChange}
        />
        {text && !color && (
          <small id={`${id}-color-error`} className="form-error">
            <UiText text="请输入 # 加三位或六位十六进制颜色。" />
          </small>
        )}
      </div>
    );
  } else if (field.type === "media")
    input = (
      <div className={styles.controlStack}>
        <TextField
          id={id}
          value={text}
          placeholder={t(
            field.multiple
              ? "使用逗号分隔媒体引用"
              : video
                ? "输入视频地址或选择媒体"
                : "输入图片地址或选择媒体",
          )}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <Button
          className="admin-button"
          disabled={disabled}
          onClick={() => setMedia(true)}
        >
          <Icon name={video ? "video" : "image"} />
          <UiText
            text={
              field.multiple ? (video ? "添加视频" : "添加图片") : "选择媒体"
            }
          />
        </Button>
        {media &&
          (field.multiple ? (
            <MediaPickerDialog
              multiple
              kind={field.mediaKind ?? "image"}
              maxSelection={Math.max(
                0,
                20 - text.split(",").filter(Boolean).length,
              )}
              excludedIds={text
                .split(",")
                .map((item) => mediaReferenceId(item.trim()))}
              onPick={(items) => {
                items.forEach(onMedia);
                onChange(
                  [text, ...items.map((item) => siteMediaReference(item.id))]
                    .filter(Boolean)
                    .join(", "),
                );
              }}
              onClose={() => setMedia(false)}
            />
          ) : (
            <MediaPickerDialog
              kind={field.mediaKind ?? "image"}
              value={text}
              onPick={(item) => {
                onMedia(item);
                onChange(siteMediaReference(item.id));
              }}
              onClose={() => setMedia(false)}
            />
          ))}
      </div>
    );
  else if (field.type === "html" || field.type === "markdown")
    input = (
      <div className={styles.controlStack}>
        {field.type === "markdown" && text && (
          <p className={styles.sourceExcerpt}>{text}</p>
        )}
        <div className={inspectorStyles.sourceActions}>
          <Button
            id={id}
            className="admin-button"
            disabled={disabled}
            onClick={onInlineEdit ?? (() => setSourceEditor(true))}
          >
            <Icon name="edit" />
            <UiText text="打开编辑器" />
          </Button>
        </div>
        {sourceEditor && (
          <SourceEditor
            format={field.type}
            label={field.label}
            value={text}
            onChange={onChange}
            onClose={() => setSourceEditor(false)}
            context={context}
            onMedia={onMedia}
          />
        )}
      </div>
    );
  else if (field.type === "shortcode")
    input = (
      <div className={styles.controlStack}>
        <TextArea
          id={id}
          rows={4}
          value={text}
          className={styles.codeInput}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <Button
          className="admin-button"
          disabled={disabled}
          onClick={() => setShortcodes(true)}
        >
          <Icon name="shortcode" />
          <UiText text="选择短代码" />
        </Button>
        {shortcodes && (
          <ShortcodePicker
            format="markdown"
            media={context.media}
            onMedia={onMedia}
            onPick={onChange}
            onClose={() => setShortcodes(false)}
          />
        )}
      </div>
    );
  else
    input = (
      <TextField
        id={id}
        value={text}
        inputMode={field.type === "url" ? "url" : undefined}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  return (
    <FormField id={id} label={field.label}>
      {input}
    </FormField>
  );
}

function SourceEditor({
  format,
  label,
  value,
  onChange,
  onClose,
  context,
  onMedia,
}: {
  format: "html" | "markdown";
  label: string;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  context: BuilderRenderContext;
  onMedia: (item: MediaItem) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [modeControls, setModeControls] = useState<HTMLDivElement | null>(null);
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <Modal
      className={styles.sourceDialog}
      title={label}
      closeLabel="关闭组件编辑器"
      onClose={onClose}
      headerActions={<div ref={setModeControls} />}
    >
      <div className={styles.sourceEditor}>
        <div
          ref={setToolbarTarget}
          className={styles.sourceToolbar}
          data-editor-block-toolbar
        />
        <BuilderBlockSourceEditor
          format={format}
          value={draft}
          onChange={setDraft}
          label={label}
          media={context.media}
          onMedia={onMedia}
          modeControls={modeControls}
          toolbarTarget={toolbarTarget}
        />
      </div>
      <div className={styles.modalActions}>
        <Button className="admin-button" onClick={onClose}>
          <UiText text="取消" />
        </Button>
        <Button
          className="admin-button admin-button-primary"
          onClick={() => {
            onChange(draft);
            onClose();
          }}
        >
          <UiText text="应用到组件" />
        </Button>
      </div>
    </Modal>
  );
}
