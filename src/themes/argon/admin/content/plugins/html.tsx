"use client";
import { FileDropZone } from "../../../components/ui/file-drop-zone";
import { useContext, useImperativeHandle, useRef, useState } from "react";
import { MobileWriting } from "../writing-toolbar";
import { createPortal } from "react-dom";
import { useFontLibrary } from "@/core/fonts/library";
import { materializeHtmlProseBreaks } from "@/core/editor/html-prose-breaks";
import { htmlUnits, transferRange } from "@/core/editor/source-positions";
import type { SourceSearchMode } from "@/core/editor/source-search";
import { EditorViewToggle } from "./editor-view-toggle";
import { RichTextEditor } from "../../../components/ui/rich-text-editor";
import { useSourceSearch } from "./source-search-panel";
import type {
  CodeEditorHandle,
  SourceSelection,
} from "../../../components/ui/code-editor";
import type { BlockEditorProps } from "./source-block-editor";
import HtmlSourceEditor from "./html-source";
import { RichToolbar } from "./rich-toolbar";
import styles from "./rich-editor.module.css";

export default function HtmlEditor(props: BlockEditorProps) {
  const statusTarget =
    useContext(MobileWriting)?.statusTarget ?? props.statusTarget;
  const [mode, setMode] = useState(props.initialView ?? "visual");
  const active = useRef<CodeEditorHandle | null>(null);
  const [selection, setSelection] = useState<SourceSelection>();
  const fonts = useFontLibrary();
  const search = useSourceSearch();
  const changeMode = (next: typeof mode) => {
    if (next === mode) return;
    search.close();
    let selected = active.current?.selection();
    if (next === "visual" && !props.disabled) {
      const html = materializeHtmlProseBreaks(props.value);
      if (html !== props.value) {
        if (selected)
          selected = transferRange(
            htmlUnits(props.value),
            htmlUnits(html),
            selected,
          );
        props.onChange(html, props.value);
      }
    }
    setSelection(selected);
    setMode(next);
  };
  const openSearch = (mode: SourceSearchMode) => {
    changeMode("source");
    search.open(mode);
  };
  useImperativeHandle(
    props.editorRef,
    () => ({
      focus: () => active.current?.focus(),
      select: (range) => active.current?.select(range),
      reveal: (range) => active.current?.reveal?.(range),
      selection: () => active.current?.selection() ?? { start: 0, end: 0 },
      insert: (before, after) => active.current?.insert(before, after),
      captureInsertion: () =>
        active.current?.captureInsertion() ?? (() => false),
    }),
    [],
  );
  return (
    <FileDropZone
      capture
      disabled={props.disabled || !props.onUpload}
      onFiles={(files) => props.onUpload?.(files)}
    >
      {props.modeControls &&
        createPortal(
          <div
            className={styles.tabs}
            role="group"
            aria-label={props.label + " HTML 模式"}
          >
            <EditorViewToggle
              current={mode}
              next={mode === "visual" ? "source" : "visual"}
              onToggle={() =>
                changeMode(mode === "visual" ? "source" : "visual")
              }
            />
          </div>,
          props.modeControls,
        )}
      {mode === "visual" ? (
        <RichTextEditor
          statusTarget={statusTarget}
          preserveProseBreaks
          shared={props.shared}
          value={props.value}
          label={props.label}
          disabled={props.disabled}
          onChange={props.onChange}
          editorRef={active}
          initialSelection={selection}
          autoFocus={props.autoFocus}
          afterToolbar={props.uploadStatus}
          onSearchRequest={openSearch}
          uploadEntries={props.uploadEntries}
          media={props.media}
          toolbar={(editor) => (
            <RichToolbar
              editor={editor}
              fonts={fonts.items}
              onMedia={props.onMedia}
              onShortcode={props.onShortcode}
              onVideoShortcode={props.onVideoShortcode}
              onUpload={props.onUpload}
              onFind={() => openSearch("find")}
            />
          )}
          toolbarTarget={props.toolbarTarget}
        />
      ) : (
        <HtmlSourceEditor
          {...props}
          statusTarget={statusTarget}
          label={props.label + " HTML 源码"}
          editorRef={active}
          initialSelection={selection}
          searchControls={search}
          searchTarget={props.toolbarTarget}
        />
      )}
    </FileDropZone>
  );
}
