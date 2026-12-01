import { UiText } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";

export function SettingsSaveButtons({
  dirty,
  busy,
  invalid,
  checking,
  onReset,
  onSave,
  form,
}: {
  dirty: boolean;
  busy: boolean;
  invalid?: boolean;
  checking?: boolean;
  onReset: () => void;
  /** Without this callback the primary button submits its associated form. */
  onSave?: () => void;
  form?: string;
}) {
  return (
    <div className="admin-settings-actions">
      <Button
        type="button"
        className="admin-button"
        disabled={busy || !dirty}
        onClick={onReset}
      >
        <UiText text="撤销修改" />
      </Button>
      <Button
        type={onSave ? "button" : "submit"}
        form={form}
        onClick={onSave}
        className="admin-button admin-button-primary"
        disabled={busy || !dirty || invalid}
      >
        <Icon name={busy ? "refresh" : "check"} />
        <UiText
          text={checking ? "正在检查使用情况…" : busy ? "正在保存" : "保存更改"}
        />
      </Button>
    </div>
  );
}
