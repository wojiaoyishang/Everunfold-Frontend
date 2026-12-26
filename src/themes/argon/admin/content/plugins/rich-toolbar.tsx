"use client";
import { UiText, useT } from "@/core/i18n/provider";

import { useContext, useState } from "react";
import { MobileWriting, WritingToolbar } from "../writing-toolbar";
import { useEditorState, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import type { FontAsset } from "@/core/contracts/settings";
import { FontPreviewFeedback } from "../../fonts/preview-feedback";
import { useFontPreview } from "@/core/fonts/preview";
import { FontField } from "../../fonts/font-field";
import { Button, TextField, Form } from "../../../components/ui/primitives";
import { FilePicker } from "../../../components/ui/file-picker";
import { ActionPopover } from "../../../components/ui/action-popover";
import { Select } from "../../../components/ui/select";
import { Icon, type IconName } from "../../../components/icon";
import styles from "./rich-editor.module.css";
import { ContentFeatureButtons } from "../../../components/ui/content-feature-dialog";
import { prepareVisualFeature } from "@/core/editor/visual-feature-insertion";
import { TextColorButton } from "./text-color-button";
import { ShortcodeButton } from "./shortcode-button";
import { VideoInsertButton } from "./video-insert-button";

export function RichToolbar({
  editor,
  fonts = [],
  markdown = false,
  grouped = false,
  emailTemplate = false,
  onMedia,
  onShortcode,
  onVideoShortcode,
  onUpload,
  onFind,
}: {
  editor: Editor;
  fonts?: FontAsset[];
  markdown?: boolean;
  grouped?: boolean;
  emailTemplate?: boolean;
  onMedia?: (kind: "image" | "all" | "video") => void;
  onShortcode?: () => void;
  onVideoShortcode?: () => void;
  onUpload?: (files: File[]) => void;
  onFind?: () => void;
}) {
  const t = useT();
  const mobile = useContext(MobileWriting);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const selection = e.state.selection;
      const selectedImage =
        selection instanceof NodeSelection &&
        selection.node.type.name === "image"
          ? selection.node
          : null;
      return {
        canUndo: !!mobile && e.can().undo(),
        canRedo: !!mobile && e.can().redo(),
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        link: String(e.getAttributes("link").href ?? ""),
        table: e.isActive("table"),
        image: markdown ? Boolean(selectedImage) : e.isActive("image"),
        imageSettings: JSON.stringify(e.getAttributes("image")),
        imageAlignment: String(
          (markdown
            ? (selectedImage?.attrs.alignment ??
              selection.$from.parent.attrs.textAlign)
            : e.getAttributes("image").alignment) || "left",
        ),
        heading: e.isActive("heading")
          ? String(e.getAttributes("heading").level)
          : "0",
        font: String(e.getAttributes("textStyle").fontId ?? ""),
        size: String(e.getAttributes("textStyle").fontSize ?? ""),
        color: String(e.getAttributes("textStyle").color ?? ""),
        alignment: String(
          e.getAttributes("paragraph").textAlign ??
            e.getAttributes("heading").textAlign ??
            "left",
        ),
      };
    },
  });
  const [chosenFont, setChosenFont] = useState<FontAsset>();
  const preview = useFontPreview(
    !markdown && !emailTemplate && state.font
      ? (fonts.find((font) => font.id === state.font) ??
          (chosenFont?.id === state.font ? chosenFont : undefined))
      : undefined,
  );
  const button = (
    label: string,
    icon: IconName,
    action: () => void,
    active = false,
  ) => (
    <Button
      key={label}
      data-command={icon}
      className={styles.toolButton}
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={action}
    >
      <Icon name={icon} />
    </Button>
  );
  const controls = (
    <div
      className={styles.toolbar}
      role={grouped ? "group" : "toolbar"}
      aria-label={markdown ? "Markdown 排版工具" : "HTML 排版工具"}
    >
      <div className={styles.toolbarRow} data-toolbar-row>
        {onFind && button(t("查找与替换"), "search", onFind)}
        <Select
          name="html-heading"
          className={styles.heading}
          label="段落样式"
          value={state.heading}
          options={[
            { value: "0", label: "正文" },
            ...[1, 2, 3, 4, 5, 6].map((n) => ({
              value: String(n),
              label: `标题 ${n}`,
            })),
          ]}
          onValueChange={(v) => {
            if (v === "0") editor.chain().focus().setParagraph().run();
            else
              editor
                .chain()
                .focus()
                .toggleHeading({ level: Number(v) as 1 | 2 | 3 | 4 | 5 | 6 })
                .run();
          }}
        />
        <span className={styles.divider} />
        {button(
          "加粗 (Ctrl/Cmd+B)",
          "bold",
          () => editor.chain().focus().toggleBold().run(),
          state.bold,
        )}
        {button(
          "斜体 (Ctrl/Cmd+I)",
          "italic",
          () => editor.chain().focus().toggleItalic().run(),
          state.italic,
        )}
        {!markdown &&
          button(
            "下划线 (Ctrl/Cmd+U)",
            "underline",
            () => editor.chain().focus().toggleUnderline().run(),
            state.underline,
          )}
        {button(
          "删除线",
          "strike",
          () => editor.chain().focus().toggleStrike().run(),
          state.strike,
        )}
        <span className={styles.divider} />
        <span data-command="link" style={{ display: "contents" }}>
          <ActionPopover
            label="插入或编辑链接"
            panelWidth={340}
            panelClassName={styles.linkPopover}
            className={styles.toolButton}
            triggerContent={<Icon name="link" />}
          >
            {(close) => (
              <LinkForm
                key={state.link}
                editor={editor}
                close={close}
                emailTemplate={emailTemplate}
              />
            )}
          </ActionPopover>
        </span>
        <div className={styles.insertGroup} role="group" aria-label="插入">
          {[
            [
              "无序列表",
              "list",
              () => editor.chain().focus().toggleBulletList().run(),
            ],
            [
              "有序列表",
              "ordered-list",
              () => editor.chain().focus().toggleOrderedList().run(),
            ],
            [
              "引用",
              "quote",
              () => editor.chain().focus().toggleBlockquote().run(),
            ],
            [
              "表格",
              "table",
              () =>
                editor
                  .chain()
                  .focus()
                  .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                  .run(),
            ],
            [
              "分隔线",
              "minus",
              () => editor.chain().focus().setHorizontalRule().run(),
            ],
            [
              "清除格式",
              "type",
              () => editor.chain().focus().unsetAllMarks().clearNodes().run(),
            ],
          ].map(([label, icon, run]) =>
            button(label as string, icon as IconName, run as () => void),
          )}
          {!emailTemplate && (
            <ContentFeatureButtons
              className={styles.toolButton}
              prepare={(kind) => prepareVisualFeature(editor, kind)}
            />
          )}
          {onShortcode && (
            <ShortcodeButton
              className={styles.toolButton}
              disabled={!editor.isEditable}
              onClick={onShortcode}
            />
          )}
          {!markdown && onVideoShortcode ? (
            <VideoInsertButton
              className={styles.toolButton}
              disabled={!editor.isEditable}
              onOrdinary={onMedia && (() => onMedia("video"))}
              onShortcode={onVideoShortcode}
            />
          ) : (
            onMedia && button("插入视频", "video", () => onMedia("video"))
          )}
          {onMedia && (
            <>
              {button("插入图片", "image", () => onMedia("image"))}
              {button("插入媒体或附件", "folder", () => onMedia("all"))}
            </>
          )}
          {onUpload && (
            <FilePicker
              className={styles.toolButton}
              iconOnly
              label="上传图片"
              accept=".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
              onFiles={onUpload}
            />
          )}
        </div>
        {state.image && (
          <div
            className={styles.imageTools}
            data-image-tools
            role="group"
            aria-label="图片快速对齐"
          >
            <span>
              <UiText text="图片" />
            </span>
            {(
              [
                ["left", "图片居左", "align-left"],
                ["center", "图片居中", "align-center"],
                ["right", "图片居右", "align-right"],
              ] as const
            ).map(([alignment, label, icon]) =>
              button(
                label,
                icon,
                () => {
                  const command = editor
                    .chain()
                    .focus()
                    .updateAttributes("image", { alignment });
                  if (markdown) {
                    const selection = editor.state.selection;
                    if (
                      !(selection instanceof NodeSelection) ||
                      selection.node.type.name !== "image"
                    )
                      return;
                    command.setNodeSelection(selection.from);
                  }
                  command.run();
                },
                state.imageAlignment === alignment,
              ),
            )}
          </div>
        )}
      </div>
      {!markdown && (
        <div className={styles.toolbarRow} data-type-tools>
          {!emailTemplate && (
            <FontField
              className={styles.font}
              label="文字字体"
              value={state.font}
              fonts={fonts}
              onChange={(fontId, font) => {
                setChosenFont(font);
                editor
                  .chain()
                  .focus()
                  .setMark("textStyle", { fontId: fontId || null })
                  .run();
              }}
            />
          )}
          {preview.error && (
            <FontPreviewFeedback
              error={preview.error}
              onRetry={preview.retry}
            />
          )}
          <Select
            name="html-font-size"
            className={styles.size}
            label="文字字号"
            value={state.size}
            options={[
              { value: "", label: "默认字号" },
              ...[12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72].map((n) => ({
                value: `${n}px`,
                label: `${n} px`,
              })),
            ]}
            onValueChange={(fontSize) =>
              editor
                .chain()
                .focus()
                .setMark("textStyle", { fontSize: fontSize || null })
                .run()
            }
          />
          <span className={styles.divider} />
          <TextColorButton
            value={state.color}
            className={styles.toolButton}
            onApply={(color) =>
              editor.chain().focus().setMark("textStyle", { color }).run()
            }
          />
          {!state.image &&
            button(
              "左对齐",
              "align-left",
              () => editor.chain().focus().setTextAlign("left").run(),
              state.alignment === "left",
            )}
          {!state.image &&
            button(
              "居中对齐",
              "align-center",
              () => editor.chain().focus().setTextAlign("center").run(),
              state.alignment === "center",
            )}
          {!state.image &&
            button(
              "右对齐",
              "align-right",
              () => editor.chain().focus().setTextAlign("right").run(),
              state.alignment === "right",
            )}
          {state.image && (
            <ActionPopover
              label="图片设置"
              panelWidth={340}
              className={styles.insertButton}
              triggerContent={
                <>
                  <Icon name="image" />
                  <UiText text="图片" />
                </>
              }
            >
              {(close) => (
                <ImageForm
                  key={state.imageSettings}
                  editor={editor}
                  close={close}
                />
              )}
            </ActionPopover>
          )}
          {state.table && (
            <ActionPopover
              label="表格操作"
              className={styles.insertButton}
              triggerContent={
                <>
                  <Icon name="table" />
                  <UiText text="表格" />
                </>
              }
            >
              {(close) => (
                <div className={styles.menu}>
                  {[
                    [
                      "下方插入行",
                      () => editor.chain().focus().addRowAfter().run(),
                    ],
                    [
                      "右侧插入列",
                      () => editor.chain().focus().addColumnAfter().run(),
                    ],
                    [
                      "删除当前行",
                      () => editor.chain().focus().deleteRow().run(),
                    ],
                    [
                      "删除当前列",
                      () => editor.chain().focus().deleteColumn().run(),
                    ],
                    [
                      "合并单元格",
                      () => editor.chain().focus().mergeCells().run(),
                    ],
                    [
                      "拆分单元格",
                      () => editor.chain().focus().splitCell().run(),
                    ],
                    [
                      "删除表格",
                      () => editor.chain().focus().deleteTable().run(),
                    ],
                  ].map(([name, run]) => (
                    <Button
                      key={name as string}
                      onClick={() => {
                        (run as () => void)();
                        close();
                      }}
                    >
                      {name as string}
                    </Button>
                  ))}
                </div>
              )}
            </ActionPopover>
          )}
        </div>
      )}
    </div>
  );
  if (!mobile) return controls;
  return (
    <WritingToolbar
      mobile={mobile}
      disabled={!editor.isEditable}
      undo={state.canUndo ? () => editor.commands.undo() : undefined}
      redo={state.canRedo ? () => editor.commands.redo() : undefined}
      onImage={onMedia && (() => onMedia("image"))}
      onList={() => editor.chain().focus().toggleBulletList().run()}
      onFind={onFind}
    >
      {controls}
    </WritingToolbar>
  );
}
function LinkForm({
  editor,
  close,
  emailTemplate,
}: {
  editor: Editor;
  close: () => void;
  emailTemplate: boolean;
}) {
  const link = editor.getAttributes("link");
  const current = String(link.href ?? "");
  const [url, setUrl] = useState(current);
  const [error, setError] = useState("");
  return (
    <Form
      className={`${styles.form} ${styles.linkForm}`}
      onSubmit={(e) => {
        e.preventDefault();
        const href = url.trim();
        const variable = emailTemplate
          ? /^\{\{\s*([a-zA-Z_][a-zA-Z0-9_.]*)\s*\}\}/.exec(href)
          : null;
        if (
          !variable &&
          !/^(https?:\/\/|mailto:|\/|#|site:\/\/media\/)/i.test(href)
        ) {
          setError("请填写 HTTP、HTTPS、邮箱或站内链接。");
          return;
        }
        const sourceAttrs = { ...link.sourceAttrs };
        if (emailTemplate && "data-mail-optional" in sourceAttrs) {
          if (variable) sourceAttrs["data-mail-optional"] = variable[1];
          else delete sourceAttrs["data-mail-optional"];
        }
        const attributes = emailTemplate
          ? { ...link, href, sourceAttrs }
          : { href };
        editor
          .chain()
          .focus()
          .extendMarkRange("link")
          .setLink(attributes)
          .run();
        close();
      }}
    >
      <header className={styles.linkHeading}>
        <Icon name="link" />
        <strong>
          {current ? <UiText text="编辑链接" /> : <UiText text="插入链接" />}
        </strong>
      </header>
      <label>
        <span>
          <UiText text="链接地址" />
        </span>
        <TextField
          aria-label="链接地址"
          value={url}
          placeholder="https://example.com"
          autoComplete="url"
          onChange={(e) => setUrl(e.target.value)}
          autoFocus
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className={styles.linkActions}>
        {current && (
          <Button
            className={styles.removeLink}
            onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              close();
            }}
          >
            <UiText text="移除链接" />
          </Button>
        )}
        <div className={styles.linkSubmit}>
          <Button className="admin-button" onClick={close}>
            <UiText text="取消" />
          </Button>
          <Button type="submit" className="admin-button admin-button-primary">
            <UiText text="应用" />
          </Button>
        </div>
      </div>
    </Form>
  );
}
function ImageForm({ editor, close }: { editor: Editor; close: () => void }) {
  const attrs = editor.getAttributes("image");
  const [alt, setAlt] = useState(String(attrs.alt ?? "")),
    [caption, setCaption] = useState(String(attrs.caption ?? "")),
    [width, setWidth] = useState(String(attrs.width ?? "")),
    [alignment, setAlignment] = useState(String(attrs.alignment ?? ""));
  return (
    <Form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        editor
          .chain()
          .focus()
          .updateAttributes("image", {
            alt,
            caption: caption || null,
            width: width ? Math.max(40, Math.min(2400, Number(width))) : null,
            alignment: alignment || null,
          })
          .run();
        close();
      }}
    >
      <label>
        <UiText text="替代文本" />
        <TextField
          value={alt}
          maxLength={1000}
          onChange={(e) => setAlt(e.target.value)}
        />
      </label>
      <label>
        <UiText text="图片说明" />
        <TextField
          value={caption}
          maxLength={2000}
          onChange={(e) => setCaption(e.target.value)}
        />
      </label>
      <label>
        <UiText text="宽度（px）" />
        <TextField
          type="number"
          min={40}
          max={2400}
          value={width}
          onChange={(e) => setWidth(e.target.value)}
        />
      </label>
      <Select
        programOptions
        name="image-alignment"
        label="图片对齐"
        options={[
          { value: "", label: "默认对齐" },
          { value: "left", label: "左对齐" },
          { value: "center", label: "居中" },
          { value: "right", label: "右对齐" },
        ]}
        value={alignment}
        onValueChange={setAlignment}
      />
      <Button type="submit" className="admin-button admin-button-primary">
        <UiText text="应用" />
      </Button>
    </Form>
  );
}
