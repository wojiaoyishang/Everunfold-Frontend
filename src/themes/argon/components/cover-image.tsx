"use client";
import Image from "next/image";
import { useState } from "react";
import { coverWidths } from "@/core/content/cover";

export function CoverImage({
  src,
  coverKey,
  sizes = "(max-width: 900px) 100vw, 900px",
  eager = false,
  fill = true,
}: {
  src: string;
  coverKey?: string;
  sizes?: string;
  eager?: boolean;
  fill?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const responsive = coverKey && failed !== coverKey;
  const image = (
    <Image
      src={src}
      alt=""
      {...(fill ? { fill: true } : { width: 900, height: 360 })}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      onError={responsive ? () => setFailed(coverKey) : undefined}
    />
  );
  if (!responsive) return image;
  return (
    <picture style={{ display: "contents" }}>
      <source
        type="image/webp"
        sizes={sizes}
        srcSet={coverWidths
          .map(
            (width) =>
              "/content-features/covers/" +
              width +
              "/" +
              coverKey +
              " " +
              width +
              "w",
          )
          .join(", ")}
      />
      {image}
    </picture>
  );
}
