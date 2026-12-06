"use client";
import { useT } from "@/core/i18n/provider";
import { UiText } from "@/core/i18n/provider";

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon } from "../icon";
import { Button, Popover } from "./primitives";
import { matchOption, moveOption, type SelectOption } from "./select-model";
import { useAnchoredPopover } from "./use-anchored-popover";
import { LanguageFlag } from "../language-flag";

export function Select({
  name,
  renderOption,
  label: sourceLabel,
  options: sourceOptions,
  defaultValue,
  value,
  onValueChange,
  disabled = false,
  className,
  panelMinWidth,
  programOptions = false,
  optionGrid = false,
  id: providedId,
  "aria-describedby": describedBy,
  "aria-required": required,
}: {
  name: string;
  label: string;
  options: readonly SelectOption[];
  renderOption?: (option: SelectOption, compact: boolean) => ReactNode;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  panelMinWidth?: number;
  programOptions?: boolean;
  optionGrid?: boolean;
  id?: string;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
}) {
  const t = useT();
  const label = t(sourceLabel);
  const options = programOptions
    ? sourceOptions.map((item) => ({ ...item, label: t(item.label) }))
    : sourceOptions;
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const {
    trigger,
    panel,
    open,
    ready: hydrated,
    onBeforeToggle,
    onToggle,
    onPanelKeyDown,
  } = useAnchoredPopover(panelMinWidth);
  const [local, setLocal] = useState(
    defaultValue ?? options.find((item) => !item.disabled)?.value ?? "",
  );
  const selected = value ?? local;
  const [keyboardValue, setKeyboardValue] = useState<string>();
  const typeahead = useRef({ text: "", at: 0 });
  const selectedIndex = options.findIndex((item) => item.value === selected);
  // Polling or filtering may reorder the open list while the keyboard is in use.
  const keyboardIndex = options.findIndex(
    (item) => item.value === keyboardValue && !item.disabled,
  );
  const active = keyboardIndex < 0 ? selectedIndex : keyboardIndex;
  useLayoutEffect(() => {
    if (!open || active < 0 || !panel.current) return;
    const option = panel.current.children[active] as HTMLElement | undefined;
    if (!option) return;
    // Only scroll this list: scrollIntoView could move the surrounding article/dialog.
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < panel.current.scrollTop)
      panel.current.scrollTo({ top, behavior: "instant" });
    else if (bottom > panel.current.scrollTop + panel.current.clientHeight)
      panel.current.scrollTo({
        top: bottom - panel.current.clientHeight,
        behavior: "instant",
      });
  }, [active, open, panel]);
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (value === undefined) setLocal(option.value);
    onValueChange?.(option.value);
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  };
  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    // Native popovers can be reopened before their queued toggle event updates React.
    const expanded = panel.current?.matches(":popover-open");
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      event.stopPropagation();
      panel.current?.hidePopover();
      return;
    }
    if (event.key === "Tab") {
      panel.current?.hidePopover();
      return;
    }
    const horizontal =
      optionGrid && (event.key === "ArrowLeft" || event.key === "ArrowRight");
    if (
      horizontal ||
      ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
    ) {
      event.preventDefault();
      if (!expanded) panel.current?.showPopover();
      const start =
        event.key === "Home"
          ? -1
          : event.key === "End"
            ? 0
            : expanded
              ? active
              : selectedIndex;
      const direction = ["ArrowLeft", "ArrowUp", "End"].includes(event.key)
        ? -1
        : 1;
      let next = moveOption(options, start, direction);
      if (
        optionGrid &&
        panel.current &&
        (event.key === "ArrowUp" || event.key === "ArrowDown")
      ) {
        const columns = getComputedStyle(
          panel.current,
        ).gridTemplateColumns.split(" ").length;
        for (
          let index = start + direction * columns;
          index >= 0 && index < options.length;
          index += direction * columns
        ) {
          if (!options[index].disabled) {
            next = index;
            break;
          }
        }
      }
      setKeyboardValue(options[next]?.value);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (expanded) choose(active);
      else {
        setKeyboardValue(undefined);
        panel.current?.showPopover();
      }
    } else if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      const now = Date.now();
      const text =
        now - typeahead.current.at < 700
          ? typeahead.current.text + event.key
          : event.key;
      typeahead.current = { text, at: now };
      const index = matchOption(options, text, active);
      if (!expanded) panel.current?.showPopover();
      setKeyboardValue(options[index]?.value);
    }
  }
  return (
    <div className={className ? `ui-select ${className}` : "ui-select"}>
      <input
        type="hidden"
        name={hydrated ? name : undefined}
        value={selected}
        disabled={disabled}
      />
      <Button
        id={id}
        ref={trigger}
        className="ui-select-trigger"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={`${id}-options`}
        aria-describedby={describedBy}
        aria-required={required}
        aria-activedescendant={
          open && active >= 0 ? `${id}-option-${active}` : undefined
        }
        disabled={disabled || !hydrated}
        popoverTarget={`${id}-options`}
        onClick={() => setKeyboardValue(undefined)}
        onKeyDown={keyDown}
      >
        <span>
          {options[selectedIndex]?.flag && (
            <LanguageFlag value={options[selectedIndex].flag ?? ""} />
          )}
          {(options[selectedIndex] &&
            renderOption?.(options[selectedIndex], true)) ??
            options[selectedIndex]?.label ?? <UiText text="请选择" />}
        </span>
        <Icon name="chevron" />
      </Button>
      <Popover
        id={`${id}-options`}
        ref={panel}
        onToggle={onToggle}
        onBeforeToggle={onBeforeToggle}
        onKeyDown={onPanelKeyDown}
        className="ui-select-options ui-anchored-panel"
        role="listbox"
        aria-label={label}
      >
        {options.map((option, index) => (
          <Button
            key={option.value}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={selected === option.value}
            aria-disabled={option.disabled || undefined}
            disabled={option.disabled}
            tabIndex={-1}
            data-highlighted={active === index}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
          >
            <span>
              {option.flag && <LanguageFlag value={option.flag} />}
              {renderOption?.(option, false) ?? option.label}
            </span>
            {selected === option.value && <Icon name="check" />}
          </Button>
        ))}
      </Popover>
      <noscript>
        <fieldset className="ui-select-noscript">
          <legend>{label}</legend>
          {options.map((option) => (
            <label key={option.value}>
              <input
                type="radio"
                name={name}
                value={option.value}
                defaultChecked={selected === option.value}
                disabled={disabled || option.disabled}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
      </noscript>
    </div>
  );
}
