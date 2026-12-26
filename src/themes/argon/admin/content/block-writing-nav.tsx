"use client";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";
import { ActionPopover } from "../../components/ui/action-popover";
import { useBlockComposer } from "./block-composer";
import { BlockLibrary } from "./block-library";
import { SelectionActions } from "./selection-actions";
import styles from "./block-composer.module.css";

export function BlockWritingNav({ index }: { index: number }) {
  const { body, writing, disabled } = useBlockComposer();
  const t = useT();
  const next = body[index + 1],
    previous = body[index - 1];
  if (!writing) return null;
  return (
    <nav className={styles.writingNav} aria-label={t("专注写作")}>
      <Button
        onClick={() => writing.select(null)}
        aria-label={t("退出专注写作")}
        title={t("退出专注写作")}
      >
        <Icon name="arrow-left" />
        <span>
          <UiText text="完成" />
        </span>
      </Button>
      <Button
        disabled={!previous}
        onClick={() => writing.select(previous.id)}
        aria-label={t("上一个区块")}
        title={t("上一个区块")}
      >
        <Icon name="chevron-left" />
      </Button>
      <span aria-live="polite">
        {index + 1} / {body.length}
      </span>
      <Button
        disabled={!next}
        onClick={() => writing.select(next.id)}
        aria-label={t("下一个区块")}
        title={t("下一个区块")}
      >
        <Icon name="chevron" />
      </Button>
      <ActionPopover
        label={t("在下方添加区块")}
        disabled={disabled || body.length >= 128}
        panelClassName={styles.libraryPickerPanel}
        triggerContent={<Icon name="plus" />}
      >
        {(close) => (
          <BlockLibrary
            compact
            quiet
            before={next?.id ?? null}
            onInsert={close}
          />
        )}
      </ActionPopover>
      <SelectionActions />
    </nav>
  );
}
