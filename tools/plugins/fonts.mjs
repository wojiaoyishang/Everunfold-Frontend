import path from "node:path";
import {
  assetUrl,
  parsePluginAsset,
} from "../../src/core/plugins/asset-urls.ts";
import { pluginAssetFile } from "../../src/server/plugins/public-files.ts";

export async function packageFonts(source, id, fonts) {
  const owner = { id, side: "frontend" };
  return Promise.all(
    fonts.map(async (font) => ({
      ...font,
      faces: await Promise.all(
        (font.faces ?? []).map(async (face) => {
          if (!face.src.startsWith("@assets/")) return face;
          const ref = parsePluginAsset(face.src, owner);
          const asset = ref && (await pluginAssetFile(source, ref.parts));
          const extension = path.extname(face.src).slice(1).toLowerCase();
          const formats = {
            woff2: "woff2",
            woff: "woff",
            ttf: "truetype",
            otf: "opentype",
          };
          if (
            !asset ||
            !asset.stat.size ||
            asset.stat.size > 16 * 1024 * 1024 ||
            formats[extension] !== face.format
          )
            throw new Error(id + ": invalid plugin font asset " + face.src);
          return { ...face, src: assetUrl(face.src, owner) };
        }),
      ),
    })),
  );
}
