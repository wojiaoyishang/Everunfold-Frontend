"use client";

import { useState } from "react";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";

/** Term and trigger selection replace a draft without changing the page URL. */
export function useGlossarySelection(dirty: boolean, busy: boolean) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const request = (select: () => void) => {
    if (busy) return;
    if (dirty) setPending(() => select);
    else select();
  };
  return {
    request,
    dialog: (
      <ConfirmDialog
        open={pending !== null}
        title="放弃未保存的修改？"
        description="当前未保存的输入会被替换。"
        confirmLabel="放弃并切换"
        onCancel={() => setPending(null)}
        onConfirm={() => true}
        onConfirmed={() => {
          setPending(null);
          pending?.();
        }}
      />
    ),
  };
}
