"use client";
import { UiText, useT } from "@/core/i18n/provider";

import type { ComponentProps, ReactNode, Ref } from "react";
import type { DraftBlock } from "@/core/contracts/content-admin";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";
import { ActionPopover } from "../../components/ui/action-popover";
import { ConfirmPopover } from "../../components/ui/confirm-popover";
import { blockEditors } from "./plugins/registry";
import styles from "./block-composer.module.css";

export type BlockSettings = {
  kind: "video" | "pdf";
  open: () => void;
};

export function BlockHeader({
  focused,
  onWrite,
  block,
  index,
  total,
  disabled,
  onMove,
  onFormat,
  onDelete,
  handle,
  controlsRef,
  formatDisabled,
  settings,
  settingsRef,
}: {
  focused?: boolean;
  onWrite?: () => void;
  block: DraftBlock;
  index: number;
  total: number;
  disabled: boolean;
  onMove: (position: "up" | "down" | "first" | "last") => void;
  onFormat: (format: "markdown" | "html") => void;
  onDelete: () => void;
  controlsRef: Ref<HTMLDivElement>;
  formatDisabled: boolean;
  settings?: BlockSettings;
  settingsRef?: Ref<HTMLButtonElement>;
  handle?: ComponentProps<typeof Button>;
}) {
  const label = blockEditors.get(block.type ?? "markdown")?.label ?? block.type;
  const t = useT();
  const icon =
    settings?.kind === "pdf"
      ? "file"
      : settings
        ? "video"
        : block.type === "html"
          ? "code"
          : "book";
  const settingsLabel =
    settings?.kind === "pdf" ? "设置 PDF 区块" : "设置视频区块";
  return (
    <header className={styles.header} data-editor-block-header>
      <Button
        {...handle}
        className={styles.handle}
        disabled={disabled}
        aria-label={`拖动第 ${index + 1} 块排序`}
        title="拖动排序；空格拾起，方向键移动，Esc取消"
      >
        <Icon name="grip" />
      </Button>
      <span className={styles.format}>
        <Icon name={icon} />
        {settings?.kind === "pdf" ? (
          "PDF"
        ) : settings ? (
          <UiText text="视频" />
        ) : (
          label
        )}
      </span>
      <span className={styles.number}>
        {String(index + 1).padStart(2, "0")}
      </span>
      <div ref={controlsRef} className={styles.modeControls} />
      {onWrite && !focused && (
        <Button
          aria-label={t("专注写作")}
          title={t("专注写作")}
          data-enter-writing
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onWrite}
        >
          <Icon name="expand" />
        </Button>
      )}
      {settings && (
        <Button
          aria-label={t(settingsLabel)}
          title={t(settingsLabel)}
          disabled={disabled}
          onClick={settings.open}
          ref={settingsRef}
          data-block-settings
        >
          <Icon name="settings" />
        </Button>
      )}
      {!focused && (
        <ActionPopover
          label={`第 ${index + 1} 块操作`}
          disabled={disabled}
          className={styles.more}
          panelClassName={styles.actions}
          triggerContent={<Icon name="more" />}
        >
          {(close) => (
            <>
              <MenuAction
                disabled={index === 0}
                onClick={() => {
                  close();
                  onMove("up");
                }}
                icon="up"
              >
                <UiText text="向上移动" />
              </MenuAction>
              <MenuAction
                disabled={index === total - 1}
                onClick={() => {
                  close();
                  onMove("down");
                }}
                icon="down"
              >
                <UiText text="向下移动" />
              </MenuAction>
              <MenuAction
                disabled={index === 0}
                onClick={() => {
                  close();
                  onMove("first");
                }}
                icon="up"
              >
                <UiText text="移到开头" />
              </MenuAction>
              <MenuAction
                disabled={index === total - 1}
                onClick={() => {
                  close();
                  onMove("last");
                }}
                icon="down"
              >
                <UiText text="移到末尾" />
              </MenuAction>
              <div className={styles.menuDivider} />
              {blockEditors.entries
                .filter((p) => p.format !== (block.type ?? "markdown"))
                .map((p) => (
                  <MenuAction
                    key={p.id}
                    disabled={formatDisabled}
                    icon="code"
                    onClick={() => {
                      close();
                      onFormat(p.format);
                    }}
                  >
                    <UiText text="切换为" />
                    {p.label}
                  </MenuAction>
                ))}
              <div className={styles.menuDivider} />
              <ConfirmPopover
                label={`删除第 ${index + 1} 块`}
                title="删除这个正文块？"
                description="从草稿中移除，可以通过撤销恢复。"
                triggerClassName={styles.delete}
                disabled={disabled}
                onConfirmed={() => {
                  close();
                  onDelete();
                }}
              >
                <Icon name="trash" />
                <UiText text="删除区块" />
              </ConfirmPopover>
            </>
          )}
        </ActionPopover>
      )}
    </header>
  );
}
function MenuAction({
  children,
  icon,
  ...props
}: ComponentProps<typeof Button> & {
  children: ReactNode;
  icon: ComponentProps<typeof Icon>["name"];
}) {
  return (
    <Button {...props}>
      <Icon name={icon} />
      {children}
    </Button>
  );
}
