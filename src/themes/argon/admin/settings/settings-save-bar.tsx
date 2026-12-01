"use client";
import type { ReactNode } from "react";
import { UiText } from "@/core/i18n/provider";
import { useGeneralSaveSource } from "@/core/admin/general-settings/save";
import { SettingsSaveButtons } from "../components/settings-save-buttons";

export function SettingsSaveBar({
  dirty,
  busy,
  checking = false,
  status,
  delivery,
  children,
  form,
  onReset,
  onSave,
  invalid = false,
}: {
  dirty: boolean;
  busy: boolean;
  checking?: boolean;
  status: ReactNode;
  delivery?: ReactNode;
  children?: ReactNode;
  form?: string;
  onReset: () => void;
  onSave: () => unknown;
  invalid?: boolean;
}) {
  const hosted = useGeneralSaveSource({
    dirty,
    busy,
    invalid,
    save: onSave,
    reset: onReset,
  });
  if (hosted)
    return (
      <div className="admin-settings-message">
        <span>{status}</span>
        {children}
        {delivery && <div className="admin-settings-delivery">{delivery}</div>}
      </div>
    );
  return (
    <div className="admin-settings-savebar">
      <div>
        <span role="status">
          {dirty ? <UiText text="有尚未保存的修改" /> : status}
        </span>
        {children}
        {delivery && <div className="admin-settings-delivery">{delivery}</div>}
      </div>
      <SettingsSaveButtons
        dirty={dirty}
        busy={busy}
        invalid={invalid}
        checking={checking}
        form={form}
        onReset={onReset}
      />
    </div>
  );
}
