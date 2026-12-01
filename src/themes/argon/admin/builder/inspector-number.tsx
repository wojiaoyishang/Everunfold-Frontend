"use client";

import { useId } from "react";
import type { BuilderValue } from "@/core/builder/types";
import { useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";
import { RangeField } from "../../components/ui/range-field";
import inspectorStyles from "./inspector.module.css";

export function isNumeric(value: BuilderValue | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function NumericControl({
  label,
  value,
  defaultValue,
  min,
  max,
  unit,
  stepper = false,
  disabled,
  onChange,
}: {
  label: string;
  value?: BuilderValue;
  defaultValue?: BuilderValue;
  min?: number;
  max?: number;
  unit?: string;
  stepper?: boolean;
  disabled: boolean;
  onChange: (value: number | null) => void;
}) {
  const id = useId();
  const t = useT();
  const lower = isNumeric(min) ? min : -Infinity;
  const upper = isNumeric(max) ? max : Infinity;
  const constrain = (amount: number) =>
    Math.max(lower, Math.min(upper, amount));
  const current = constrain(
    isNumeric(value) ? value : isNumeric(defaultValue) ? defaultValue : 0,
  );
  const shownValue = unit ? `${current} ${unit}` : String(current);
  const bounded =
    Number.isFinite(lower) && Number.isFinite(upper) && lower < upper;
  const useSlider = bounded && !stepper;
  const title = t(label);
  return (
    <div className={inspectorStyles.numeric}>
      <div className={inspectorStyles.numericHeading}>
        {useSlider ? (
          <label htmlFor={id}>{title}</label>
        ) : (
          <span id={id}>{title}</span>
        )}
        {useSlider && (
          <span className={inspectorStyles.numericValue} aria-hidden="true">
            {shownValue}
          </span>
        )}
        <Button
          className={inspectorStyles.resetNumber}
          disabled={disabled || !isNumeric(value)}
          aria-label={`${title} · ${t("恢复默认")}`}
          title={t("恢复默认")}
          onClick={() => onChange(null)}
        >
          <Icon name="undo" />
        </Button>
      </div>
      {useSlider ? (
        <RangeField
          id={id}
          className={inspectorStyles.range}
          min={lower}
          max={upper}
          step={1}
          value={current}
          aria-valuetext={shownValue}
          disabled={disabled}
          onChange={(event) => onChange(event.target.valueAsNumber)}
        />
      ) : (
        <div
          className={inspectorStyles.stepper}
          role="group"
          aria-labelledby={id}
        >
          <Button
            aria-label={t("减少 {label}", { label: title })}
            disabled={disabled || current <= lower}
            onClick={() => onChange(constrain(current - 1))}
          >
            <Icon name="minus" />
          </Button>
          <output className={inspectorStyles.numericValue}>{shownValue}</output>
          <Button
            aria-label={t("增加 {label}", { label: title })}
            disabled={disabled || current >= upper}
            onClick={() => onChange(constrain(current + 1))}
          >
            <Icon name="plus" />
          </Button>
        </div>
      )}
    </div>
  );
}
