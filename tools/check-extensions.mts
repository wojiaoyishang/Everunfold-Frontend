import { fileURLToPath } from "node:url";
import { readExtensionCatalog } from "./extensions/catalog";

const catalog = await readExtensionCatalog(
  fileURLToPath(new URL("../", import.meta.url)),
);
console.log(
  `Validated declarations for ${catalog.plugins.length} installed plugins and ${catalog.themes.length} themes.`,
);
