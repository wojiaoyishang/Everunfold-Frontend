import { UiText, useT } from "@/core/i18n/provider";
import { LoadingRing } from "../components/ui/loading-ring";
import { Icon } from "../components/icon";
import { Button } from "../components/ui/primitives";

export function EntrySubmit({
  label,
  busyLabel,
  busy,
  disabled,
}: {
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <Button
      type="submit"
      className="management-primary login-submit"
      data-pending={busy || undefined}
      aria-label={busy ? t(busyLabel) : undefined}
      aria-busy={busy}
      disabled={busy || disabled}
    >
      {busy ? (
        <span key="pending" className="login-submit-label" role="status">
          <LoadingRing size={17} />
          <UiText text={busyLabel} />
        </span>
      ) : (
        <>
          <span key="ready" className="login-submit-label">
            <UiText text={label} />
          </span>
          <Icon name="arrow" />
        </>
      )}
    </Button>
  );
}
