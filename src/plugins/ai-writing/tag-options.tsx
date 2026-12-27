import { Button, Icon } from "@everunfold/plugin-sdk/client";
import type { AiTagRecommendations } from "./contract";
import { useWritingText } from "./messages";
import styles from "./writing.module.css";

export function readTagNames(value: string): string[] | null {
  try {
    const names: unknown = JSON.parse(value);
    return Array.isArray(names) &&
      names.every((name) => typeof name === "string")
      ? names
      : null;
  } catch {
    return null;
  }
}

export function buildTagOptions(
  tags: AiTagRecommendations,
  current: string[],
  glossary: boolean,
  selection: string[] | null,
) {
  if (
    !Array.isArray(tags.existing) ||
    !Array.isArray(tags.suggested) ||
    ![...tags.existing, ...tags.suggested].every(
      (name) => typeof name === "string",
    )
  )
    return null;
  // A collaborator may have added a candidate while the model was running.
  const key = (name: string) =>
    (glossary
      ? name.normalize("NFKC").trim().replace(/\s+/gu, " ")
      : name.normalize("NFC").trim()
    ).toLowerCase();
  const seen = new Set(current.map(key));
  const available = (name: string) => {
    const id = key(name);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  const existing = tags.existing.filter(available);
  const suggested = tags.suggested.filter(available);
  const remaining = remainingTags(current, glossary);
  const selected = selection
    ? [...existing, ...suggested].filter((name) => selection.includes(name))
    : existing.slice(0, remaining);
  const hasOptions = existing.length > 0 || suggested.length > 0;
  const proposal =
    selected.length && selected.length <= remaining
      ? JSON.stringify(selected)
      : null;
  return { existing, suggested, remaining, selected, hasOptions, proposal };
}

export function remainingTags(current: string[], glossary: boolean) {
  return Math.max(0, (glossary ? 20 : 30) - current.length);
}

export function TagOptions({
  options: { existing, suggested, selected, remaining, hasOptions },
  disabled,
  onChange,
}: {
  options: NonNullable<ReturnType<typeof buildTagOptions>>;
  disabled: boolean;
  onChange: (names: string[]) => void;
}) {
  const t = useWritingText();
  if (!hasOptions) {
    return (
      <p className={styles.hint} role="status">
        {t("暂无可添加的标签。")}
      </p>
    );
  }
  return (
    <div className={styles.candidate}>
      {(
        [
          ["已有标签", existing],
          ["建议新增", suggested],
        ] as const
      ).map(
        ([label, names]) =>
          names.length > 0 && (
            <fieldset
              key={label}
              className={styles.tagGroup}
              disabled={disabled}
            >
              <legend>{t(label)}</legend>
              <div>
                {names.map((name) => {
                  const checked = selected.includes(name);
                  return (
                    <Button
                      key={name}
                      role="checkbox"
                      aria-checked={checked}
                      className={styles.tag}
                      disabled={!checked && selected.length >= remaining}
                      onClick={() =>
                        onChange(
                          checked
                            ? selected.filter((item) => item !== name)
                            : [...selected, name],
                        )
                      }
                    >
                      <span aria-hidden="true">
                        {checked && <Icon name="check" />}
                      </span>
                      <bdi>{name}</bdi>
                    </Button>
                  );
                })}
              </div>
            </fieldset>
          ),
      )}
      <p className={styles.hint} role="status">
        {t("已选")} {selected.length} / {remaining} ·{" "}
        {t(
          selected.length > remaining
            ? "可用名额减少，请取消部分勾选。"
            : "添加时保留当前标签。",
        )}
      </p>
    </div>
  );
}
