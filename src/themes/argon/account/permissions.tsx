"use client";
import { useId } from "react";
import type { PermissionDefinition } from "@/core/contracts/accounts";
import { UiText, useT } from "@/core/i18n/provider";
import { Checkbox } from "../components/ui/checkbox";
import { Select } from "../components/ui/select";

export type PermissionValues = Record<string, "own" | "all">;
const permissionGroups: Record<string, string> = {
  content: "内容",
  pages: "内容",
  media: "内容",
  shortcodes: "内容",
  comments: "互动",
  captcha: "互动",
  settings: "系统",
  users: "系统",
  access: "系统",
  applications: "系统",
};
export function PermissionPicker({
  definitions,
  ceiling,
  value,
  onChange,
  disabled = false,
  programLabels = true,
}: {
  definitions: PermissionDefinition[];
  ceiling: PermissionValues;
  value: PermissionValues;
  onChange: (value: PermissionValues) => void;
  disabled?: boolean;
  programLabels?: boolean;
}) {
  const id = useId();
  const t = useT();
  const groups = new Map<string, PermissionDefinition[]>();
  for (const item of definitions) {
    if (!ceiling[item.code]) continue;
    const prefix = item.code.split(":", 1)[0];
    const name = !programLabels
      ? "应用权限"
      : Object.hasOwn(permissionGroups, prefix)
        ? permissionGroups[prefix]
        : "其他权限";
    const rows = groups.get(name);
    if (rows) rows.push(item);
    else groups.set(name, [item]);
  }
  return (
    <div className="account-permission-groups">
      {[...groups].map(([group, items]) => (
        <fieldset className="account-permission-group" key={group}>
          <legend>
            <UiText text={group} />
          </legend>
          <div className="account-permissions">
            {items.map((item) => {
              const checked = !!value[item.code];
              return (
                <div className="account-permission-row" key={item.code}>
                  <label htmlFor={id + item.code}>
                    <Checkbox
                      id={id + item.code}
                      checked={checked}
                      disabled={disabled}
                      onChange={(event) => {
                        const next = { ...value };
                        if (event.target.checked)
                          next[item.code] = ceiling[item.code];
                        else delete next[item.code];
                        onChange(next);
                      }}
                    />
                    <span>
                      <strong>
                        {programLabels ? (
                          <UiText text={item.label} />
                        ) : (
                          item.label
                        )}
                      </strong>
                      <small>{item.code}</small>
                    </span>
                  </label>
                  {item.owner_scope ? (
                    <Select
                      name={id + item.code}
                      label={t("授权范围：{name}", {
                        name: programLabels ? t(item.label) : item.label,
                      })}
                      value={value[item.code] ?? ceiling[item.code]}
                      disabled={!checked || disabled}
                      programOptions
                      options={
                        ceiling[item.code] === "all"
                          ? [
                              { value: "own", label: "仅本人" },
                              { value: "all", label: "全部" },
                            ]
                          : [{ value: "own", label: "仅本人" }]
                      }
                      onValueChange={(scope) =>
                        onChange({
                          ...value,
                          [item.code]: scope as "own" | "all",
                        })
                      }
                    />
                  ) : (
                    <small>
                      <UiText text="全局范围" />
                    </small>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
