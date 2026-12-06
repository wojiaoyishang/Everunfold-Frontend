import { Fragment } from "react";
import { UiText } from "@/core/i18n/provider";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import styles from "./versions.module.css";

function ComparisonPreview() {
  return (
    <div className={styles.diffWorkspace}>
      <div className={styles.diffToolbar}>
        <SkeletonShape kind="control" style={{ inlineSize: "7em" }} />
        <div className={styles.legend}>
          <SkeletonShape style={{ inlineSize: "3em" }} />
          <SkeletonShape style={{ inlineSize: "3em" }} />
        </div>
      </div>
      <section className={styles.diffBlock}>
        <header>
          <SkeletonShape style={{ inlineSize: "7em", alignSelf: "center" }} />
        </header>
        <div className={styles.comparison}>
          {[0, 1].map((side) => (
            <div key={side} className={styles.renderedSide}>
              <span className={styles.renderedLabel}>
                <SkeletonShape style={{ inlineSize: "6em" }} />
              </span>
              <SkeletonShape style={{ inlineSize: "84%" }} />
              <SkeletonShape
                style={{
                  inlineSize: side ? "64%" : "58%",
                  marginBlock: ".7em",
                }}
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function VersionDiffSkeleton({ label }: { label: string }) {
  return (
    <LoadingSkeleton label={label}>
      <ComparisonPreview />
    </LoadingSkeleton>
  );
}

export function VersionWorkspaceSkeleton({
  label,
  draft = false,
}: {
  label: string;
  draft?: boolean;
}) {
  return (
    <LoadingSkeleton className={styles.page} variant="form" label={label}>
      {draft && (
        <header className={styles.pageHeading}>
          <div>
            <SkeletonShape kind="control" style={{ inlineSize: "6em" }} />
            <p className={styles.revisionContext}>
              <SkeletonShape style={{ inlineSize: "7em" }} />
            </p>
            <h1>
              <SkeletonShape
                style={{ inlineSize: "min(12em, 100%)", minInlineSize: "6em" }}
              />
            </h1>
          </div>
          <div className={styles.savePoint}>
            <SkeletonShape kind="control" style={{ flex: "1 1 180px" }} />
            <SkeletonShape kind="control" style={{ inlineSize: "6em" }} />
          </div>
        </header>
      )}
      <div className={styles.workflowBar}>
        <div className={styles.tabs}>
          {(draft ? [0, 1, 2] : [0]).map((item) => (
            <SkeletonShape
              key={item}
              kind="control"
              style={{ inlineSize: "5.5em" }}
            />
          ))}
        </div>
        <SkeletonShape
          kind="control"
          style={{ inlineSize: draft ? "7em" : "2.5em" }}
        />
      </div>
      <div className={styles.pairPicker}>
        {[0, 1].map((side) => (
          <Fragment key={side}>
            {side === 1 && (
              <span className={`admin-button ${styles.swapVersions}`}>
                <span>⇄</span>
                <span>
                  <UiText text="交换" />
                </span>
              </span>
            )}
            <div className={styles.pairField}>
              <span>
                <SkeletonShape style={{ inlineSize: "6em" }} />
              </span>
              <SkeletonShape kind="control" />
              <small>
                <SkeletonShape style={{ inlineSize: "8em" }} />
              </small>
            </div>
          </Fragment>
        ))}
      </div>
      <ComparisonPreview />
    </LoadingSkeleton>
  );
}
