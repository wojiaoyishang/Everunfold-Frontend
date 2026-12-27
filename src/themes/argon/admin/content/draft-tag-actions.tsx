"use client";

import { useState } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import { readDraft, type DraftVersion } from "@/core/contracts/content-admin";
import {
  articleScene,
  draftAuthoringSource,
  shuoshuoScene,
} from "@/core/forms/authoring-source";
import { TagAuthoringActions } from "../components/tag-authoring-actions";

// Quick edits own the full tag list. Batch edits only stage additions, one
// language version at a time. Neither list view needs to preload draft bodies.
export function DraftTagActions({
  target,
  typeId,
  quick,
  value,
  onChange,
  disabled,
}: {
  target: DraftVersion;
  typeId: string;
  quick?: { title: string; excerpt: string };
  value: string[];
  onChange: (tags: string[]) => void;
  disabled: boolean;
}) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [savedTags, setSavedTags] = useState<string[]>([]);
  if (typeId !== "article" && typeId !== "shuoshuo") return null;
  const { id, expected_revision, expected_seq } = target;
  return (
    <TagAuthoringActions
      binding={{
        scene: typeId === "article" ? articleScene : shuoshuoScene,
        resourceKey: JSON.stringify([id, expected_revision, expected_seq]),
        source: async () => {
          const { data } = await readDraft(baseUrl, { id }, csrfToken);
          if (
            data.id !== id ||
            data.type_id !== typeId ||
            data.revision !== expected_revision ||
            (expected_seq != null &&
              (data.collaboration_seq ?? 0) !== expected_seq) ||
            data.edit_mode === "components" ||
            !data.language
          )
            throw new Error("Draft unavailable or changed");
          if (!quick) setSavedTags(data.settings?.tags ?? []);
          return draftAuthoringSource(
            {
              body: data.body,
              settings: data.settings,
              title: quick?.title ?? data.title,
              excerpt: quick?.excerpt ?? data.excerpt,
            },
            data.language,
            id,
          );
        },
      }}
      value={quick ? value : [...savedTags, ...value]}
      onChange={(merged) =>
        onChange(quick ? merged : merged.slice(savedTags.length))
      }
      disabled={disabled}
    />
  );
}
