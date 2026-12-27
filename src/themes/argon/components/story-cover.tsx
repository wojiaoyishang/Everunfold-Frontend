import { CoverImage } from "./cover-image";
import { Icon } from "./icon";

/** Decorative cover shared by neighbor links and the recommendation strip. */
export function StoryCover({
  src,
  coverKey,
  sizes,
}: {
  src: string | null;
  sizes: string;
  coverKey?: string;
}) {
  return (
    <span className="story-cover" aria-hidden="true">
      {src ? (
        <CoverImage src={src} coverKey={coverKey} sizes={sizes} />
      ) : (
        <Icon name="campfire" />
      )}
    </span>
  );
}
