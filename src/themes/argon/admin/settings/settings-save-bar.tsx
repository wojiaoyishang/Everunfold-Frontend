"use client";
import type { ReactNode } from "react";
import {
  GeneralSaveDelivery,
  useGeneralSaveSource,
} from "@/core/admin/general-settings/save";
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
      <>
        <GeneralSaveDelivery>
          <span role="status">{status}</span>
          {delivery}
        </GeneralSaveDelivery>
        {children && <div className="admin-settings-message">{children}</div>}
      </>
    );
  return (
    <div className="admin-settings-savebar">
      <div>
        <span role="status">{status}</span>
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
