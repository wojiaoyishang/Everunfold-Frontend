import path from "node:path";
import { parsePluginAsset } from "../../src/core/plugins/asset-urls.ts";
import { pluginAssetFile } from "../../src/server/plugins/public-files.ts";

export async function packageFonts(source, id, fonts) {
  const owner = { id, side: "frontend" };
  const formats = {
    woff2: "woff2",
    woff: "woff",
    ttf: "truetype",
    otf: "opentype",
  };
  for (const font of fonts) {
    for (const face of font.faces ?? []) {
      if (!face.src.startsWith("@")) continue;
      const ref = parsePluginAsset(face.src, owner);
      const extension = path.extname(face.src).slice(1).toLowerCase();
      if (!ref || formats[extension] !== face.format)
        throw new Error(id + ": invalid plugin font asset " + face.src);
      if (ref.side !== owner.side || ref.id !== id) continue;
      const asset = await pluginAssetFile(source, ref.parts);
      if (!asset || !asset.stat.size || asset.stat.size > 16 * 1024 * 1024)
        throw new Error(id + ": invalid plugin font asset " + face.src);
    }
  }
  return fonts;
}
