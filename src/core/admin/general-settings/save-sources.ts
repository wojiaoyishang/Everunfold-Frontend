export interface GeneralSaveSource {
  dirty: boolean;
  busy: boolean;
  invalid?: boolean;
  save: () => unknown | Promise<unknown>;
  reset: () => void;
}
export type ReadSource = () => GeneralSaveSource;
/** Each source owns its revision; later sources may be replaced while a dialog is open. */
export async function saveSources(sources: ReadonlyMap<string, ReadSource>) {
  const pending = [...sources].filter(([, read]) => read().dirty);
  if (
    [...sources.values()].some((read) => read().busy) ||
    pending.some(([, read]) => read().invalid)
  )
    return false;
  let success = true;
  for (const [id, read] of pending) {
    if (sources.get(id) !== read) continue;
    const source = read();
    if (!source.dirty) continue;
    if (source.busy || source.invalid) {
      success = false;
      continue;
    }
    try {
      if ((await source.save()) === false) success = false;
    } catch {
      success = false;
    }
  }
  return success;
}
