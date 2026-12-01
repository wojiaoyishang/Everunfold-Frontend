import path from "node:path";
import ts from "typescript";

/** Inspect author sources without importing a browser entry into Node. */
export function createComponentCheck(root, directories) {
  const config = path.join(root, "tsconfig.json");
  const source = ts.readConfigFile(config, ts.sys.readFile);
  if (source.error)
    throw new Error(
      ts.flattenDiagnosticMessageText(source.error.messageText, "\n"),
    );
  const { options } = ts.parseJsonConfigFileContent(
    source.config,
    ts.sys,
    root,
    {},
    config,
  );
  const entry = (directory) =>
    path.join(root, "src/plugins", directory, "components.tsx");
  const entries = directories.map(entry).filter(ts.sys.fileExists);
  let program;
  return (directory, pluginId, declared) => {
    const file = entry(directory);
    if (!entries.includes(file)) {
      if (declared.length)
        throw new Error(
          `${pluginId}: missing components.tsx for ${declared.join(", ")}`,
        );
      return;
    }
    program ??= ts.createProgram(entries, options);
    const checker = program.getTypeChecker();
    const node = program.getSourceFile(file);
    const moduleSymbol = node && checker.getSymbolAtLocation(node);
    const exports = moduleSymbol
      ? checker.getExportsOfModule(moduleSymbol)
      : [];
    const defaults = exports.find((symbol) => symbol.name === "default");
    const type = defaults && checker.getTypeOfSymbolAtLocation(defaults, node);
    // A string-indexed or untyped map can be populated at runtime.
    if (
      type &&
      (type.getStringIndexType() ||
        type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
    )
      return;
    const names = type?.getProperties().map((property) => property.name) ?? [];
    const extra = names.filter((name) => !declared.includes(name));
    const activation = exports.find((symbol) => symbol.name === "activate");
    const activate =
      activation &&
      checker.getTypeOfSymbolAtLocation(activation, node).getCallSignatures()
        .length > 0;
    const missing = activate
      ? []
      : declared.filter((name) => !names.includes(name));
    if (missing.length || extra.length)
      throw new Error(
        [
          pluginId,
          missing.length && `missing browser components: ${missing.join(", ")}`,
          extra.length && `undeclared browser components: ${extra.join(", ")}`,
        ]
          .filter(Boolean)
          .join(" — "),
      );
  };
}
