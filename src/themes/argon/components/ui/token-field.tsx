"use client";
import { UiText, useT } from "@/core/i18n/provider";

import { useId, useState, type ReactNode } from "react";
import { Button, TextField } from "./primitives";
import { Icon } from "../icon";
import styles from "./token-field.module.css";
export function TokenField({
  label,
  action,
  value,
  onChange,
  suggestions = [],
  limit = 30,
  itemLimit = 60,
  normalize = (text) => text.trim().normalize("NFC"),
  disabled = false,
  multiple = false,
  compactLabel = false,
}: {
  label: string;
  action?: ReactNode;
  value: string[];
  onChange: (value: string[]) => void;
  suggestions?: string[];
  limit?: number;
  itemLimit?: number;
  normalize?: (text: string) => string;
  disabled?: boolean;
  multiple?: boolean;
  compactLabel?: boolean;
}) {
  const id = useId();
  const t = useT();
  const keyOf = (text: string) => normalize(text).toLowerCase();
  const [input, setInput] = useState("");
  const [message, setMessage] = useState("");
  const add = (text: string) => {
    const names = (multiple ? text.split(/[,，]/) : [text])
      .map(normalize)
      .filter(Boolean);
    if (!names.length) return;
    const unique = new Map(value.map((name) => [keyOf(name), name]));
    for (const name of names)
      if (!unique.has(keyOf(name))) unique.set(keyOf(name), name);
    const next = [...unique.values()];
    if (
      names.some((name) => Array.from(name).length > itemLimit) ||
      next.length > limit
    ) {
      setMessage(
        t("每项最多 {length} 字符，最多 {limit} 项。", {
          length: itemLimit,
          limit,
        }),
      );
      return;
    }
    onChange(next);
    setInput("");
    setMessage("");
  };
  return (
    <div className={styles.field} data-compact-label={compactLabel}>
      {action ? (
        <div className={styles.heading}>
          <label htmlFor={id}>{label}</label>
          {action}
        </div>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      <div className={styles.tokens}>
        {value.map((name) => (
          <span key={name}>
            {name}
            <Button
              disabled={disabled}
              aria-label={`移除${label}：${name}`}
              onClick={() => onChange(value.filter((item) => item !== name))}
            >
              <Icon name="close" />
            </Button>
          </span>
        ))}
      </div>
      <div className={styles.entry}>
        <TextField
          id={id}
          disabled={disabled}
          value={input}
          maxLength={multiple ? 1000 : itemLimit}
          placeholder={`输入${label}名称`}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add(input);
            }
          }}
        />
        <Button
          className="admin-button"
          disabled={disabled || !input.trim()}
          aria-label={`添加${label}`}
          onClick={() => add(input)}
        >
          <Icon name="plus" />
          {compactLabel && (
            <span>
              <UiText text="添加" />
            </span>
          )}
        </Button>
      </div>
      <div className={styles.suggestions}>
        {suggestions
          .filter(
            (name) =>
              !value.some((item) => keyOf(name) === keyOf(item)) &&
              keyOf(name).includes(keyOf(input)),
          )
          .slice(0, 8)
          .map((name) => (
            <Button key={name} disabled={disabled} onClick={() => add(name)}>
              {name}
            </Button>
          ))}
      </div>
      {message && <small role="status">{message}</small>}
    </div>
  );
}
