"use client";

import { AdminFormFieldExtensions } from "@/core/forms/admin-field-extensions";
import type { AdminFormFieldContext } from "@/core/forms/admin-field-types";
import { mergeAuthoringTags } from "@/core/forms/authoring-tags";

export function TagAuthoringActions({
  binding,
  value,
  onChange,
  disabled,
}: {
  binding: Pick<AdminFormFieldContext, "scene" | "resourceKey" | "source">;
  value: string[];
  onChange: (tags: string[]) => void;
  disabled: boolean;
}) {
  return (
    <AdminFormFieldExtensions
      field={{
        ...binding,
        field: "tags",
        label: "标签",
        value: JSON.stringify(value),
        disabled,
        apply: (proposal) => {
          const next = mergeAuthoringTags(binding.scene, value, proposal);
          if (!next) return false;
          onChange(next);
        },
      }}
    >
      {(_, actions) => actions}
    </AdminFormFieldExtensions>
  );
}
