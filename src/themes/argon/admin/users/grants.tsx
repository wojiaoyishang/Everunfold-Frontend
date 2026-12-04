"use client";
import { useState } from "react";
import type { PermissionCatalog } from "@/core/contracts/accounts";
import { useAdminAccount } from "@/core/admin/account-context";
import { UiText, useT } from "@/core/i18n/provider";
import { Select } from "../../components/ui/select";
import {
  PermissionPicker,
  type PermissionValues,
} from "../../account/permissions";

export function UserGrants({
  catalog,
  value,
  onChange,
}: {
  catalog: PermissionCatalog;
  value: Record<string, PermissionValues>;
  onChange: (value: Record<string, PermissionValues>) => void;
}) {
  const actor = useAdminAccount(),
    [selected, setSelected] = useState("everunfold");
  const applications = [
    {
      id: "everunfold",
      name: "Everunfold",
      scopes: catalog.items,
      permissions:
        actor.role === "admin"
          ? Object.fromEntries(
              catalog.items.map((item) => [item.code, "all" as const]),
            )
          : (actor.permissions ?? {}),
    },
    ...(catalog.applications ?? []),
  ];
  const app =
    applications.find((item) => item.id === selected) ?? applications[0];
  return (
    <>
      <div className="account-field account-grant-selector">
        <span>
          <UiText text="授权目标" />
        </span>
        <Select
          name="grant-audience"
          label="授权目标"
          value={app.id}
          options={applications.map((item) => ({
            value: item.id,
            label: item.name,
          }))}
          onValueChange={setSelected}
        />
      </div>
      <PermissionPicker
        programLabels={app.id === "everunfold"}
        definitions={app.scopes}
        ceiling={app.permissions}
        value={value[app.id] ?? {}}
        onChange={(permissions) => {
          const next = { ...value };
          if (Object.keys(permissions).length) next[app.id] = permissions;
          else delete next[app.id];
          onChange(next);
        }}
      />
      <p className="account-policy-help">
        <UiText text="未选择的能力不可使用。Key 还需要单独选择权限，且不能超过用户的当前授权。" />
      </p>
    </>
  );
}

function permissionScopeLabel(scope: PermissionValues[string] | undefined) {
  if (scope === "own") return "仅本人";
  return scope === "all" ? "全部" : "未授权";
}

/** A preset stamp and custom grants are separate server operations. Keep this comparison local. */
export function UserGrantDetails({
  catalog,
  value,
  baseline,
  onChange,
}: {
  catalog: PermissionCatalog;
  value: Record<string, PermissionValues>;
  baseline?: { name: string; grants: Record<string, PermissionValues> } | null;
  onChange: (grants: Record<string, PermissionValues>) => void;
}) {
  const t = useT();
  const diffs = [];
  if (baseline) {
    for (const audience of new Set([
      ...Object.keys(baseline.grants),
      ...Object.keys(value),
    ])) {
      const previous = baseline.grants[audience] ?? {};
      const current = value[audience] ?? {};
      const app = catalog.applications?.find((item) => item.id === audience);
      const scopes = audience === "everunfold" ? catalog.items : app?.scopes;
      for (const code of new Set([
        ...Object.keys(previous),
        ...Object.keys(current),
      ])) {
        if (previous[code] === current[code]) continue;
        const label = scopes?.find((item) => item.code === code)?.label ?? code;
        const name =
          audience === "everunfold"
            ? t(label)
            : `${app?.name ?? audience} · ${label}`;
        diffs.push(
          <li key={`${audience}/${code}`}>
            {name} · {t(permissionScopeLabel(previous[code]))} →{" "}
            {t(permissionScopeLabel(current[code]))}
          </li>,
        );
      }
    }
  }
  return (
    <details className="account-grant-details">
      <summary>
        <UiText text="调整权限" />
        {baseline && (
          <small>
            {baseline.name} · {t("{count} 项差异", { count: diffs.length })}
          </small>
        )}
      </summary>
      {diffs.length > 0 && <ul>{diffs}</ul>}
      <UserGrants catalog={catalog} value={value} onChange={onChange} />
    </details>
  );
}
