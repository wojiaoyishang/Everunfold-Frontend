"use client";
import { UiText, useT } from "@/core/i18n/provider";

import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import { Extension } from "@tiptap/core";
import * as Y from "yjs";
import type { SharedSource } from "@/core/collaboration/editor-binding";
import { visualPresence } from "@/core/editor/visual-presence";
import { Slice } from "@tiptap/pm/model";
import { Mapping } from "@tiptap/pm/transform";
import { NodeSelection, Plugin, TextSelection } from "@tiptap/pm/state";
import { richExtensions } from "@/core/editor/rich-extensions";
import { renderRichNode } from "@/core/editor/rich-text";
import {
  htmlBlockRichSource,
  htmlRichSource,
} from "@/core/editor/visual-document";
import { materializeHtmlProseBreaks } from "@/core/editor/html-prose-breaks";
import { isInlineVisualNode } from "@/core/editor/html-tags";
import { visualSelection } from "@/core/editor/visual-selection";
import { renderContent } from "@/core/rendering/content";
import { resourceUrl } from "@/core/content/urls";
import { inspectContentFeatures } from "@/core/rendering/features/content-features";
import { renderMarkdownSource } from "@/core/rendering/content";
import { ContentResources } from "../content-resources";
import { referencedFontFaces } from "@/core/fonts/media";
import {
  uploadInProgress,
  type UploadEntry,
  type UploadState,
} from "@/core/media/upload-queue";
import type { MediaItem } from "@/core/contracts/settings";
import {
  UPLOAD_SCHEME,
  uploadMarkers,
} from "@/core/editor/upload-placeholders";
import type { MediaURL } from "@/core/contracts/content-admin";
import type {
  CodeEditorHandle,
  SourceSelection,
  CapturedInsertion,
} from "./code-editor";
import { richSourceSelection } from "@/core/editor/source-positions";
import {
  markdownRichSource,
  patchVisualMarkdown,
  richMarkdownSelection,
} from "@/core/editor/visual-markdown";
import { patchVisualHtml } from "@/core/editor/patch-visual-html";
import { EditorStatusBar } from "./editor-status-bar";
import styles from "./rich-text-editor.module.css";
import presenceStyles from "./editor-presence.module.css";
import { revealEditorSelection } from "./reveal-editor-selection";
import {
  sourceSearchShortcut,
  type SourceSearchMode,
} from "@/core/editor/source-search";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    everunfoldReadonly: {
      setReadonlyGuard: (disabled: boolean) => ReturnType;
    };
  }
}

const ReadonlyGuard = Extension.create<
  { disabled: boolean },
  { disabled: boolean }
>({
  name: "everunfoldReadonly",
  addOptions: () => ({ disabled: false }),
  addStorage() {
    return { disabled: this.options.disabled };
  },
  addCommands() {
    return {
      setReadonlyGuard: (disabled) => () => {
        this.storage.disabled = disabled;
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        filterTransaction: (transaction) =>
          !transaction.docChanged ||
          !storage.disabled ||
          Boolean(transaction.getMeta("everunfoldSource")),
      }),
    ];
  },
});

interface RichTextEditorProps {
  shared?: SharedSource;
  value: string;
  onChange: (html: string, previous: string) => void;
  label: string;
  disabled: boolean;
  initialSelection?: SourceSelection;
  autoFocus?: boolean;
  editorRef?: Ref<CodeEditorHandle>;
  media?: Record<string, MediaURL>;
  toolbar: (editor: Editor) => ReactNode;
  toolbarTarget?: HTMLElement | null;
  afterToolbar?: ReactNode;
  uploadEntries?: UploadEntry<MediaItem>[];
  format?: "html" | "markdown";
  statusTarget?: HTMLElement | null;
  hideStatusBar?: boolean;
  onSearchRequest?: (mode: SourceSearchMode) => void;
  template?: boolean;
  preserveProseBreaks?: boolean;
}

const uploadAltText: Record<UploadState, string> = {
  queued: "等待上传",
  uploading: "正在上传",
  confirming: "等待服务器确认",
  saving: "等待上传处理",
  unconfirmed: "暂时无法确认上传结果",
  done: "上传完成",
  failed: "图片上传失败",
  cancelled: "图片上传已停止",
};

function hasLiveEditor(editor: Editor | null): editor is Editor {
  // A destroyed engine can outlive its view in React's current render snapshot.
  // Check the manager as well before touching commands, schema or plugin state.
  return Boolean(editor?.extensionManager && !editor.isDestroyed);
}

export function RichTextEditor({
  shared,
  value,
  onChange,
  label,
  disabled,
  initialSelection,
  autoFocus,
  editorRef,
  media = {},
  toolbar,
  toolbarTarget,
  format = "html",
  afterToolbar,
  uploadEntries,
  statusTarget,
  hideStatusBar,
  onSearchRequest,
  template = false,
  preserveProseBreaks = false,
}: RichTextEditorProps) {
  const t = useT();
  const readSource =
    format === "markdown"
      ? markdownRichSource
      : preserveProseBreaks
        ? htmlBlockRichSource
        : htmlRichSource;
  const mapSelection =
    format === "markdown" ? richMarkdownSelection : richSourceSelection;
  const latest = useRef({ onChange, media, shared });
  const source = useRef(value);
  const caret = useRef<{
    anchor: Y.RelativePosition;
    head: Y.RelativePosition;
  } | null>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    latest.current = { onChange, media, shared };
  }, [onChange, media, shared]);
  const root = useRef<HTMLDivElement>(null);
  const extensions = richExtensions(false, format === "markdown", template);
  extensions.push(ReadonlyGuard.configure({ disabled }));
  const editor = useEditor({
    extensions,
    immediatelyRender: false,
    editable: !disabled,
    content: readSource(value),
    editorProps: {
      handleDOMEvents: {
        click: (_view, event) => {
          if (
            template &&
            event.target instanceof Element &&
            event.target.closest("a")
          )
            event.preventDefault();
          return false;
        },
      },
      handlePaste: (view, event) => {
        const html = event.clipboardData?.getData("text/html");
        if (!html) return false;
        event.preventDefault();
        const pasted =
          format === "markdown" ? htmlRichSource(html, true) : readSource(html);
        const fragment = view.state.schema.nodeFromJSON(pasted).content;
        view.dispatch(
          view.state.tr
            .replaceSelection(new Slice(fragment, 0, 0))
            .scrollIntoView(),
        );
        return true;
      },
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
      },
    },
    onUpdate: ({ editor, transaction, appendedTransactions }) => {
      if (!hasLiveEditor(editor)) return;
      if (transaction.getMeta("everunfoldSource")) return;
      const insertionSource: unknown = transaction.getMeta(
        "everunfoldInsertionSource",
      );
      const next =
        format === "markdown"
          ? patchVisualMarkdown(
              source.current,
              transaction.before,
              editor.state.doc,
            )
          : patchVisualHtml(
              preserveProseBreaks
                ? materializeHtmlProseBreaks(source.current)
                : source.current,
              renderRichNode(transaction.before.toJSON()),
              renderRichNode(editor.getJSON()),
              template
                ? (html) =>
                    renderRichNode(
                      editor.schema.nodeFromJSON(readSource(html)).toJSON(),
                    )
                : undefined,
              typeof insertionSource === "string"
                ? preserveProseBreaks
                  ? materializeHtmlProseBreaks(insertionSource)
                  : insertionSource
                : undefined,
            );
      if (next === undefined) {
        setProblem(true);
        const rejected = editor.state.doc;
        const mapping = new Mapping();
        for (const change of [transaction, ...appendedTransactions])
          mapping.appendMapping(change.mapping);
        queueMicrotask(() => {
          if (!hasLiveEditor(editor) || editor.state.doc !== rejected) return;
          const selection = editor.state.selection
            .getBookmark()
            .map(mapping.invert());
          const rollback = editor.state.tr
            .replaceWith(0, rejected.content.size, transaction.before.content)
            .setMeta("everunfoldSource", true)
            .setMeta("addToHistory", false);
          editor.view.dispatch(
            rollback.setSelection(selection.resolve(rollback.doc)),
          );
        });
        return;
      }
      const previous = source.current;
      source.current = next;
      setProblem(false);
      latest.current.onChange(next, previous);
    },
  });
  const selectedText =
    useEditorState({
      editor,
      selector: ({ editor: current }) =>
        hasLiveEditor(current)
          ? current.state.doc.textBetween(
              current.state.selection.from,
              current.state.selection.to,
            ).length
          : 0,
    }) ?? 0;
  useEffect(() => {
    if (!hasLiveEditor(editor)) return;
    const apply = () => {
      if (hasLiveEditor(editor)) {
        editor.commands.setReadonlyGuard(disabled);
        editor.setEditable(!disabled);
      }
    };
    if (disabled && editor.view.composing) {
      const dom = editor.view.dom,
        finish = () => queueMicrotask(apply);
      dom.addEventListener("compositionend", finish, { once: true });
      dom.addEventListener("blur", finish, { once: true });
      return () => {
        dom.removeEventListener("compositionend", finish);
        dom.removeEventListener("blur", finish);
      };
    }
    apply();
  }, [editor, disabled]);
  useEffect(() => {
    if (hasLiveEditor(editor) && source.current !== value) {
      source.current = value;
      const next = editor.schema.nodeFromJSON(readSource(value));
      const current = editor.state.doc;
      const from = current.content.findDiffStart(next.content);
      if (from !== null) {
        const end = current.content.findDiffEnd(next.content) ?? {
          a: current.content.size,
          b: next.content.size,
        };
        const overlap = Math.max(0, from - Math.min(end.a, end.b));
        let transaction = editor.state.tr
          .setMeta("everunfoldSource", true)
          .setMeta("addToHistory", false);
        try {
          transaction = transaction.replace(
            from,
            end.a + overlap,
            next.slice(from, end.b + overlap),
          );
        } catch {
          transaction = transaction.replaceWith(
            0,
            current.content.size,
            next.content,
          );
        }
        if (caret.current && shared?.text.doc) {
          const anchor = Y.createAbsolutePositionFromRelativePosition(
              caret.current.anchor,
              shared.text.doc,
            ),
            head = Y.createAbsolutePositionFromRelativePosition(
              caret.current.head,
              shared.text.doc,
            );
          if (anchor?.type === shared.text && head?.type === shared.text) {
            const mapped = mapSelection(
              transaction.doc,
              value,
              { start: anchor.index, end: head.index },
              true,
            );
            if (mapped)
              transaction = transaction.setSelection(
                TextSelection.between(
                  transaction.doc.resolve(
                    Math.min(mapped.start, transaction.doc.content.size),
                  ),
                  transaction.doc.resolve(
                    Math.min(mapped.end, transaction.doc.content.size),
                  ),
                ),
              );
          }
        }
        editor.view.dispatch(transaction);
      }
    }
  }, [editor, readSource, value, shared, mapSelection]);
  useEffect(() => {
    if (!hasLiveEditor(editor) || !shared) return;
    const plugin = visualPresence(() => ({
      shared: latest.current.shared,
      source: source.current,
      map: mapSelection,
    }));
    editor.registerPlugin(plugin);
    const capture = () => {
      if (!hasLiveEditor(editor)) return;
      const range = mapSelection(editor.state.doc, source.current, {
        start: editor.state.selection.from,
        end: editor.state.selection.to,
      });
      if (!range) return;
      caret.current = {
        anchor: Y.createRelativePositionFromTypeIndex(
          shared.text,
          Math.min(range.start, shared.text.length),
        ),
        head: Y.createRelativePositionFromTypeIndex(
          shared.text,
          Math.min(range.end, shared.text.length),
        ),
      };
      if (editor.isFocused) shared.host.setPresence(shared.blockId, range);
    };
    const selection = () => queueMicrotask(capture);
    const presence = (change: {
      added: number[];
      updated: number[];
      removed: number[];
    }) => {
      if (
        hasLiveEditor(editor) &&
        [...change.added, ...change.updated, ...change.removed].some(
          (id) => id !== shared.text.doc?.clientID,
        )
      )
        editor.view.dispatch(
          editor.state.tr.setMeta("everunfoldPresence", true),
        );
    };
    editor.on("selectionUpdate", selection);
    editor.on("focus", selection);
    editor.on("update", selection);
    shared.awareness.on("change", presence);
    return () => {
      editor.off("selectionUpdate", selection);
      editor.off("focus", selection);
      editor.off("update", selection);
      shared.awareness.off("change", presence);
      if (hasLiveEditor(editor)) editor.unregisterPlugin("everunfoldPresence");
    };
  }, [editor, shared, mapSelection]);
  useEffect(() => {
    if (!hasLiveEditor(editor) || (!initialSelection && !autoFocus)) return;
    const frame = requestAnimationFrame(() => {
      if (!hasLiveEditor(editor)) return;
      if (initialSelection)
        selectSource(editor, source.current, initialSelection, mapSelection);
      else editor.view.dom.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, initialSelection, autoFocus, mapSelection]);
  useLayoutEffect(() => {
    if (hasLiveEditor(editor)) editor.view.updateRoot();
  }, [editor]);
  useEffect(() => {
    if (template || !hasLiveEditor(editor)) return;
    const render = () => {
      if (!hasLiveEditor(editor)) return;
      for (const img of root.current?.querySelectorAll<HTMLImageElement>(
        "img[data-media-source]",
      ) ?? []) {
        const virtual = img.dataset.mediaSource ?? "";
        if (virtual.startsWith(UPLOAD_SCHEME)) {
          const entry = uploadEntries?.find(
            (item) => virtual === UPLOAD_SCHEME + item.id,
          );
          const state = entry?.state ?? "cancelled";
          img.dataset.uploadState = state;
          img.setAttribute("aria-busy", String(uploadInProgress(state)));
          img.alt = `${t(uploadAltText[state])} ${entry?.name ?? ""}`.trim();
        }
        const id = virtual.replace("site://media/", "");
        const url = latest.current.media[id]?.original;
        if (url && img.getAttribute("src") !== url) img.src = url;
      }
      for (const video of root.current?.querySelectorAll<HTMLVideoElement>(
        "video[data-media-source]",
      ) ?? []) {
        const virtual = video.dataset.mediaSource ?? "";
        const src = resourceUrl(
          virtual.startsWith("site://media/")
            ? latest.current.media[virtual.slice(13)]?.original
            : virtual,
        );
        if (src && video.getAttribute("src") !== src) video.src = src;
        else if (!src) video.removeAttribute("src");
        const poster = video.dataset.mediaPoster;
        if (poster) {
          const url = poster.startsWith("site://media/")
            ? latest.current.media[poster.slice(13)]?.original
            : /^https?:\/\//.test(poster)
              ? poster
              : undefined;
          if (url && video.getAttribute("poster") !== url) video.poster = url;
        }
      }
      for (const raw of root.current?.querySelectorAll<HTMLElement>(
        "div[data-raw-html]",
      ) ?? []) {
        const html = raw.dataset.rawHtml ?? "";
        const rendered = renderContent({
          id: "editor-raw",
          content: [{ id: "raw", type: "html", content: html }],
          media_urls: latest.current.media,
        });
        const safe = rendered.html;
        if (raw.dataset.rendered !== safe) {
          raw.innerHTML = `<div class="rich-raw-label">HTML 节点</div><div>${safe}</div>`;
          raw.dataset.rendered = safe;
          raw.contentEditable = "false";
          if (rendered.features.code || rendered.features.math)
            void import("@/core/rendering/features/content-features")
              .then(({ enhanceContentHtml }) => enhanceContentHtml(safe))
              .then((html) => {
                if (
                  hasLiveEditor(editor) &&
                  raw.isConnected &&
                  raw.dataset.rendered === safe
                )
                  raw.innerHTML = `<div class="rich-raw-label">HTML 节点</div><div>${html}</div>`;
              })
              .catch(() => {});
        }
      }
    };
    render();
    editor.on("transaction", render);
    return () => {
      editor.off("transaction", render);
    };
  }, [editor, media, uploadEntries, template, t]);
  useImperativeHandle(
    editorRef,
    () => ({
      focus: () => {
        if (hasLiveEditor(editor)) editor.commands.focus();
      },
      selection: () => {
        if (!hasLiveEditor(editor)) return { start: 0, end: 0 };
        const { from, to } = visualSelection(editor.view);
        return (
          mapSelection(editor.state.doc, source.current, {
            start: from,
            end: to,
          }) ?? { start: 0, end: 0 }
        );
      },
      select: (range) => {
        if (hasLiveEditor(editor))
          selectSource(editor, source.current, range, mapSelection);
      },
      reveal: (range) => {
        if (!hasLiveEditor(editor)) return;
        const mapped = mapSelection(
          editor.state.doc,
          source.current,
          range,
          true,
        );
        if (mapped)
          revealEditorSelection(
            editor.view.dom,
            () =>
              hasLiveEditor(editor)
                ? editor.view.coordsAtPos(mapped.end)
                : null,
            false,
          );
      },
      insert: (before, after = "") => {
        if (hasLiveEditor(editor) && !disabled)
          editor
            .chain()
            .focus()
            .insertContent(readSource(before + after).content ?? [])
            .run();
      },
      insertText: (text) => {
        if (hasLiveEditor(editor) && !disabled) {
          editor.view.dispatch(
            editor.state.tr.insertText(text).scrollIntoView(),
          );
          editor.commands.focus();
        }
      },
      captureInsertion: () => {
        if (!hasLiveEditor(editor)) return () => false;
        const { from, to } = visualSelection(editor.view);
        let range = { from, to };
        let valid = true;
        const track = ({
          transaction,
        }: {
          transaction: import("@tiptap/pm/state").Transaction;
        }) => {
          if (transaction.docChanged && transaction.getMeta("everunfoldSource"))
            valid = false;
          range = {
            from: transaction.mapping.map(range.from),
            to: transaction.mapping.map(range.to, -1),
          };
        };
        editor.on("transaction", track);
        let disposed = false;
        const dispose = () => {
          disposed = true;
          editor.off("transaction", track);
        };
        const insert: CapturedInsertion = (html) => {
          if (disposed) return false;
          dispose();
          if (!valid || !hasLiveEditor(editor) || !editor.isEditable)
            return false;
          const pending = uploadMarkers(html);
          const fragment = readSource(html).content ?? [];
          const paragraph = fragment[0];
          const plainParagraph =
            fragment.length === 1 &&
            paragraph.type === "paragraph" &&
            !Object.values(paragraph.attrs ?? {}).some(Boolean) &&
            !/^\s*<p(?:\s|>)/i.test(html);
          // Bare inline snippets are parsed inside a paragraph by Markdown
          // and HTML. Insert the children at the caret instead of a whole paragraph.
          const content =
            plainParagraph &&
            paragraph.content?.length &&
            paragraph.content.every((node) =>
              isInlineVisualNode(node.type, format === "markdown"),
            )
              ? paragraph.content
              : fragment;
          const { doc } = editor.state;
          const from = Math.min(Math.max(range.from, 0), doc.content.size);
          const to = Math.min(Math.max(range.to, from), doc.content.size);
          const sourceRange =
            !template &&
            format === "html" &&
            content.length > 0 &&
            content.every((node) => node.type === "image")
              ? richSourceSelection(
                  doc,
                  source.current,
                  { start: from, end: to },
                  false,
                  true,
                )
              : undefined;
          const command = editor.chain().focus();
          if (sourceRange) {
            const preferred =
              source.current.slice(0, sourceRange.start) +
              content.map((node) => renderRichNode(node)).join("") +
              source.current.slice(sourceRange.end);
            command.setMeta("everunfoldInsertionSource", preferred);
          }
          const didInsert = command
            .insertContentAt({ from, to }, content)
            .run();
          if (!didInsert || !pending.length) return didInsert;
          const saved = new Set(
            uploadMarkers(source.current).map(({ id }) => id),
          );
          return pending.every(({ id }) => saved.has(id));
        };
        insert.dispose = dispose;
        return insert;
      },
    }),
    [editor, disabled, format, mapSelection, readSource, template],
  );
  const tools = toolbarTarget !== null && hasLiveEditor(editor) && (
    <fieldset disabled={disabled} className={styles.tools}>
      {toolbar(editor)}
    </fieldset>
  );
  return (
    <div
      className={`${styles.root} ${presenceStyles.presence}`}
      ref={root}
      data-disabled={disabled}
      data-editor-local-control
      data-template-editor={template || undefined}
      onKeyDownCapture={
        onSearchRequest &&
        ((event) => {
          const mode = sourceSearchShortcut(event.nativeEvent);
          if (!mode || !event.currentTarget.contains(event.target as Node))
            return;
          event.preventDefault();
          event.stopPropagation();
          onSearchRequest(mode);
        })
      }
    >
      {!template && (
        <>
          <ContentResources
            features={inspectContentFeatures(
              format === "markdown" ? renderMarkdownSource(value) : value,
            )}
          />
          <style
            data-editor-fonts
            dangerouslySetInnerHTML={{
              __html: referencedFontFaces(value, media),
            }}
          />
        </>
      )}
      {toolbarTarget ? createPortal(tools, toolbarTarget) : tools}
      {afterToolbar}
      {problem && (
        <p className={styles.sourceWarning} role="alert">
          <UiText text="这次排版无法保留现有源码，请在源码视图中修改。" />
        </p>
      )}
      <EditorContent
        editor={editor?.extensionManager ? editor : null}
        className={styles.canvas}
        data-editor-visual-canvas
      />
      <EditorStatusBar
        count={value.length}
        target={statusTarget}
        hidden={hideStatusBar}
      >
        {selectedText ? `已选 ${selectedText} 字符` : null}
      </EditorStatusBar>
    </div>
  );
}

function selectSource(
  editor: Editor,
  source: string,
  range: SourceSelection,
  mapSelection: typeof richSourceSelection,
) {
  const { doc, tr } = editor.state;
  const mapped = mapSelection(doc, source, range, true);
  if (!mapped) {
    editor.commands.focus();
    return;
  }
  const from = doc.resolve(mapped.start),
    to = doc.resolve(mapped.end);
  if (
    from.nodeAfter?.isAtom &&
    !from.nodeAfter.isText &&
    mapped.end === mapped.start + from.nodeAfter.nodeSize
  ) {
    editor.view.dispatch(
      tr.setSelection(NodeSelection.create(doc, mapped.start)).scrollIntoView(),
    );
  } else {
    editor.view.dispatch(
      tr.setSelection(TextSelection.between(from, to)).scrollIntoView(),
    );
  }
  editor.view.focus();
  revealEditorSelection(editor.view.dom, () =>
    hasLiveEditor(editor)
      ? editor.view.coordsAtPos(editor.state.selection.head)
      : null,
  );
}
