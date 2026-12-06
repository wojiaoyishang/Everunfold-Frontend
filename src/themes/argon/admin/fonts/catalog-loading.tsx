import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { FontSpecimenShapes } from "./preview-feedback";
import styles from "./fonts.module.css";

export function FontCatalogLoading({
  picker = false,
  sample,
}: {
  picker?: boolean;
  sample?: string;
}) {
  return (
    <LoadingSkeleton
      label="正在读取字体列表…"
      variant="list"
      className={picker ? styles.fontCards : styles.grid}
    >
      {[0, 1, 2].map((row) => (
        <article
          key={row}
          className={picker ? styles.fontCard : styles.card}
          data-font-placeholder
        >
          <div
            className={picker ? styles.pickerCardHeading : styles.cardHeading}
          >
            {picker && (
              <SkeletonShape
                kind="circle"
                style={{ inlineSize: 16, flexShrink: 0 }}
              />
            )}
            <div className={styles.catalogNamePlaceholder}>
              <SkeletonShape style={{ inlineSize: "min(85%, 13em)" }} />
              <SkeletonShape
                style={{ inlineSize: "min(60%, 9em)", blockSize: ".65em" }}
              />
            </div>
            <SkeletonShape style={{ inlineSize: "3em", blockSize: ".65em" }} />
          </div>
          <div className={styles.sample}>
            <FontSpecimenShapes sample={sample} />
          </div>
          {!picker && (
            <footer>
              <SkeletonShape style={{ inlineSize: "7em" }} />
              <SkeletonShape
                kind="control"
                style={{ inlineSize: "4em", blockSize: 32 }}
              />
            </footer>
          )}
        </article>
      ))}
    </LoadingSkeleton>
  );
}
