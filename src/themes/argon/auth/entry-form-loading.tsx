import { UiText } from "@/core/i18n/provider";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../components/ui/loading-skeleton";

export function EntryFormLoading({
  label,
  fields,
  secondaryAction,
}: {
  label: string;
  fields: string[];
  secondaryAction?: string;
}) {
  return (
    <LoadingSkeleton label={label} variant="form" className="login-form">
      {fields.map((field) => (
        <div className="ui-form-field" key={field}>
          <span className="entry-field-label">
            <UiText text={field} />
          </span>
          <SkeletonShape
            kind="control"
            style={{
              blockSize: "var(--field-height)",
              borderRadius: "var(--field-radius)",
            }}
          />
        </div>
      ))}
      <SkeletonShape kind="control" className="login-submit" />
      {secondaryAction && (
        <div className="login-recovery-actions">
          <span className="login-back">
            <UiText text={secondaryAction} />
          </span>
        </div>
      )}
    </LoadingSkeleton>
  );
}
