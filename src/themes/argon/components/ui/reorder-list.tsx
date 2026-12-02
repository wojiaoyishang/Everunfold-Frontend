"use client";
import { useRef, useState, type ReactNode } from "react";
import {
  DragAndDrop,
  useDragItem,
  useDropPosition,
  useReorderMotion,
} from "./drag-and-drop";
import { Button } from "./primitives";
import { Icon } from "../icon";
import { useT } from "@/core/i18n/provider";
import styles from "./reorder-list.module.css";

export function moveBefore<T extends { id: string }>(
  items: readonly T[],
  id: string,
  before: string | null,
): T[] {
  if (id === before) return [...items];
  const item = items.find((item) => item.id === id);
  if (!item || (before !== null && !items.some((item) => item.id === before)))
    return [...items];
  const rest = items.filter((item) => item.id !== id);
  rest.splice(
    before === null
      ? rest.length
      : rest.findIndex((item) => item.id === before),
    0,
    item,
  );
  return rest;
}
export function ReorderList<Id extends string>({
  items,
  onChange,
  label,
}: {
  items: { id: Id; label: string }[];
  onChange: (ids: Id[]) => void;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const ids = items.map((item) => item.id);
  const order = ids.join(",");
  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, ids[from]!);
    onChange(next);
  }
  return (
    <DragAndDrop
      grid
      disabled={false}
      onBusyChange={setBusy}
      onDrop={(item, target) =>
        move(
          items.findIndex(({ id }) => id === item.id),
          items.findIndex(({ id }) => id === target),
        )
      }
      renderPreview={(item) => (
        <div className={styles.preview}>{item.label}</div>
      )}
    >
      <ol className={styles.list} aria-label={label}>
        {items.map((item, index) => (
          <ReorderCard
            key={item.id}
            id={item.id}
            label={item.label}
            index={index}
            order={order}
            busy={busy}
            last={index === items.length - 1}
            move={(offset) => move(index, index + offset)}
          />
        ))}
      </ol>
    </DragAndDrop>
  );
}
function ReorderCard({
  id,
  label,
  index,
  order,
  busy,
  last,
  move,
}: {
  id: string;
  label: string;
  index: number;
  order: string;
  busy: boolean;
  last: boolean;
  move: (offset: number) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLLIElement>(null);
  useReorderMotion(ref, order);
  const drag = useDragItem({ id, label, kind: "block" }, false),
    drop = useDropPosition(id, false);
  return (
    <li
      ref={(node) => {
        ref.current = node;
        drag.ref(node);
        drop.setNodeRef(node);
      }}
      className={styles.card}
      data-dragging={drag.dragging || undefined}
      data-over={drop.over || undefined}
    >
      <Button
        className={styles.handle}
        {...drag.handle}
        aria-label={t("拖动排序") + " " + label}
      >
        <span>{label}</span>
        <Icon name="grip" />
      </Button>
      <div className={styles.footer}>
        <span className={styles.number}>{index + 1}</span>
        <ReorderButtons
          horizontal
          label={label}
          first={index === 0}
          last={last}
          disabled={busy}
          onMove={move}
        />
      </div>
    </li>
  );
}
export function ReorderButtons({
  label,
  first,
  last,
  disabled,
  horizontal = false,
  onMove,
  children,
}: {
  label: string;
  first: boolean;
  last: boolean;
  disabled?: boolean;
  horizontal?: boolean;
  onMove: (offset: number) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const previous = t(horizontal ? "前移" : "上移");
  const next = t(horizontal ? "后移" : "下移");
  return (
    <span className={styles.actions}>
      <Button
        className="admin-icon-button"
        disabled={first || disabled}
        aria-label={previous + " " + label}
        title={previous}
        onClick={() => onMove(-1)}
      >
        <Icon name={horizontal ? "chevron-left" : "chevron-up"} />
      </Button>
      <Button
        className="admin-icon-button"
        disabled={last || disabled}
        aria-label={next + " " + label}
        title={next}
        onClick={() => onMove(1)}
      >
        <Icon name={horizontal ? "chevron" : "chevron-down"} />
      </Button>
      {children}
    </span>
  );
}
