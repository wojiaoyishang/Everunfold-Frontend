import type {
  GeneralComponent,
  GeneralEdit,
  GeneralMenu,
  GeneralMeta,
  GeneralPage,
  GeneralPatch,
  GeneralSection,
} from "@/core/contracts/settings";

export type GeneralSettingsContribution = (
  settings: ReturnType<typeof generalSettings>,
) => void;
const order = (
  a: { order?: number; id: string },
  b: { order?: number; id: string },
) =>
  (a.order ?? 100) - (b.order ?? 100) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A private working copy per contributor. Keep IDs, ownership and data bindings immutable. */
export function generalSettings(
  templates: readonly GeneralPage[],
  owner: string,
) {
  const pages = structuredClone([...templates]);
  const edits: GeneralEdit[] = [];
  const checkId = (id: string) => {
    if (!id.startsWith(owner + ".") || !/^[a-z][a-z0-9_.-]{1,159}$/.test(id))
      throw new Error(`Invalid setting ID: ${id}`);
  };
  return {
    menus: (): GeneralMenu[] => structuredClone(pages.map((p) => p.menu)),
    page(meta: GeneralMeta) {
      if ((meta.schema_version ?? 1) !== 1) return;
      const p = pages.find((p) => p.menu.meta.page_id === meta.page_id);
      if (!p) return;
      const page_id = meta.page_id;
      const sections = (p.sections ??= []);
      const components = (p.components ??= []);
      return {
        sections: {
          list: () => structuredClone([...sections].sort(order)),
          add(section: GeneralSection) {
            checkId(section.id);
            if (sections.some((s) => s.id === section.id))
              throw new Error(`Duplicate section: ${section.id}`);
            sections.push(structuredClone(section));
            edits.push({ page_id, section: structuredClone(section) });
          },
        },
        components: {
          list: () => structuredClone([...components].sort(order)),
          get: (id: string) =>
            structuredClone(components.find((c) => c.id === id)),
          add(component: GeneralComponent) {
            checkId(component.id);
            if (
              !sections.some((s) => s.id === component.section) ||
              components.some((c) => c.id === component.id)
            )
              throw new Error(`Invalid component: ${component.id}`);
            components.push(structuredClone(component));
            edits.push({ page_id, component: structuredClone(component) });
          },
          update(id: string, patch: GeneralPatch) {
            const existing = components.find((c) => c.id === id);
            if (
              !existing ||
              Object.keys(patch).some(
                (k) => !["label", "order", "help", "control"].includes(k),
              )
            )
              throw new Error(`Invalid setting update: ${id}`);
            Object.assign(existing, structuredClone(patch));
            edits.push({ page_id, target: id, patch: structuredClone(patch) });
          },
        },
      };
    },
    snapshot: () => structuredClone(pages),
    operations: () => structuredClone(edits),
  };
}
