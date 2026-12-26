"use client";
import { UiText } from "@/core/i18n/provider";

import { randomUUID } from "@/core/browser/crypto";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DraftBlock } from "@/core/contracts/content-admin";
import type { BlockCommand } from "@/core/editor/block-commands";
import type { useBlockWriting } from "./use-block-writing";
import { DragAndDrop, type DragItem } from "../../components/ui/drag-and-drop";
import { Icon } from "../../components/icon";
import { blockEditors } from "./plugins/registry";
import styles from "./block-composer.module.css";

export type MediaBlockPreset = "video" | "pdf";

function isMediaBlockPreset(value: string): value is MediaBlockPreset {
  return value === "video" || value === "pdf";
}

type Composer = {
  writing?: ReturnType<typeof useBlockWriting>;
  body: DraftBlock[];
  disabled: boolean;
  tab: "blocks" | "settings";
  setTab: (tab: "blocks" | "settings") => void;
  anchor: string | null;
  choose: (before: string | null) => void;
  insert: (
    format: DraftBlock["type"],
    before?: string | null,
    content?: string,
  ) => boolean;
  move: (id: string, before: string | null) => void;
  consumeFocus: (id: string) => boolean;
  moved: string | null;
  message: string;
  mediaInsertion: { preset: MediaBlockPreset; before: string | null } | null;
  configureMedia: (preset: MediaBlockPreset, before: string | null) => void;
  closeMedia: () => void;
};
const ComposerContext = createContext<Composer | null>(null);
export const useBlockComposer = () => {
  const value = useContext(ComposerContext);
  if (!value) throw new Error("区块宿主未装配");
  return value;
};
export function BlockComposer({
  writing,
  body,
  disabled,
  command,
  onBusyChange,
  children,
}: {
  writing?: Composer["writing"];
  body: DraftBlock[];
  disabled: boolean;
  command: (command: BlockCommand) => boolean;
  onBusyChange: (busy: boolean) => void;
  children: ReactNode;
}) {
  const [tab, setTab] = useState<"blocks" | "settings">("blocks"),
    [anchor, setAnchor] = useState<string | null>(null),
    [moved, setMoved] = useState<string | null>(null),
    [message, setMessage] = useState("");
  const focus = useRef<string | null>(null);
  const insertionAnchor = body.length ? anchor : null;
  const [mediaInsertion, setMediaInsertion] =
    useState<Composer["mediaInsertion"]>(null);
  const configureMedia = (preset: MediaBlockPreset, before: string | null) => {
    if (!disabled && body.length < 128) setMediaInsertion({ preset, before });
  };
  const finish = (commandValue: BlockCommand) => {
    if (disabled) return false;
    const changed = command(commandValue);
    if (!changed) {
      setMessage("插入位置已变化，请重新选择。");
      return false;
    }
    const id =
      commandValue.kind === "insert" ? commandValue.block.id : commandValue.id;
    setMoved(id);
    setMessage(
      commandValue.kind === "insert" ? "已添加区块" : "已调整区块顺序",
    );
    if (commandValue.kind === "insert") {
      focus.current = writing?.id && writing.narrow ? null : id;
      if (writing?.id) writing.select(id);
      if (!body.length) setAnchor(null);
    }
    return true;
  };
  const insert = (
    format: DraftBlock["type"],
    before = insertionAnchor,
    content = "",
  ) => {
    if (!blockEditors.get(format ?? "markdown")) return false;
    return finish({
      kind: "insert",
      block: { id: randomUUID(), type: format, content },
      before,
    });
  };
  const drop = (item: DragItem, before: string | null) => {
    if (item.kind === "block") finish({ kind: "move", id: item.id, before });
    else if (isMediaBlockPreset(item.id)) configureMedia(item.id, before);
    else {
      const plugin = blockEditors.entries.find((p) => p.id === item.id);
      if (plugin) insert(plugin.format, before);
    }
  };
  return (
    <ComposerContext
      value={{
        writing,
        body,
        disabled,
        tab,
        setTab,
        anchor: insertionAnchor,
        choose: (before) => {
          setAnchor(before);
          setTab("blocks");
        },
        insert,
        move: (id, before) => finish({ kind: "move", id, before }),
        consumeFocus(id) {
          if (focus.current !== id) return false;
          focus.current = null;
          return true;
        },
        moved,
        message,
        mediaInsertion,
        configureMedia,
        closeMedia: () => setMediaInsertion(null),
      }}
    >
      <DragAndDrop
        disabled={disabled || Boolean(writing?.id)}
        onBusyChange={onBusyChange}
        onDrop={drop}
        renderPreview={(item) => (
          <div className={styles.ghost}>
            <Icon name="grip" />
            <strong>{item.label}</strong>
            <span>
              <UiText text="放到插入线处" />
            </span>
          </div>
        )}
      >
        {children}
      </DragAndDrop>
      <span className="sr-only" role="status">
        {message}
      </span>
    </ComposerContext>
  );
}
