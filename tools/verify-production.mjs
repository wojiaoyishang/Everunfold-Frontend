/** Build an isolated source copy without overwriting a running next dev's .next. */
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installExtensionFixture } from "./fixtures/extensions.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const temporaryRoot = await realpath(tmpdir());
const workspace = await mkdtemp(path.join(temporaryRoot, "everunfold-build-"));
const modules = path.join(workspace, "node_modules");

try {
  await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tools/check-extensions.mts", "--check"],
      { cwd: projectRoot, stdio: "inherit", windowsHide: true },
    );
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error("Extension artifact check failed")),
    );
  });
  // Fail before building if theme markup/styles and the standalone HTTP fallback diverge.
  await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tools/generate-failure-pages.mts", "--check"],
      {
        cwd: projectRoot,
        stdio: "inherit",
        windowsHide: true,
      },
    );
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error("Error-page artifact check failed")),
    );
  });
  for (const name of [
    "src",
    "tools",
    "tsconfig.plugins.json",
    "var/cache/contracts",
    "var/cache/build",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "next.config.ts",
  ]) {
    await cp(path.join(projectRoot, name), path.join(workspace, name), {
      recursive: true,
    });
  }
  if (process.argv.includes("--admin"))
    await installExtensionFixture(workspace);
  await cp(
    path.join(projectRoot, "public/reference"),
    path.join(workspace, "public/reference"),
    {
      recursive: true,
    },
  );
  for (const name of ["workspace-frame.js", "admin-entry-worker.js"]) {
    await cp(
      path.join(projectRoot, "public", name),
      path.join(workspace, "public", name),
    );
  }
  await cp(
    path.join(projectRoot, "public/favicon.ico"),
    path.join(workspace, "public/favicon.ico"),
  );
  await cp(
    path.join(projectRoot, "public/content-features"),
    path.join(workspace, "public/content-features"),
    { recursive: true },
  );
  await cp(
    path.join(projectRoot, "public/themes"),
    path.join(workspace, "public/themes"),
    { recursive: true },
  );
  if (process.argv.includes("--failure-ui")) {
    // Deliberate rendering failure exists only in this disposable copy, never in the app source.
    const fixture = path.join(workspace, "src/app/health/verification-error");
    await mkdir(fixture, { recursive: true });
    await writeFile(
      path.join(fixture, "page.tsx"),
      'export default function VerificationError(): never { throw new Error("Intentional isolated error-boundary verification"); }\n',
    );
  }
  // A real copy keeps Turbopack's filesystem boundary inside the temporary
  // project; a cross-drive Windows junction cannot provide that guarantee.
  await cp(path.join(projectRoot, "node_modules"), modules, {
    recursive: true,
    dereference: true,
  });
  // Compile packages independently, then remove all plugin source before building the host.
  for (const tool of [
    "tools/plugins/build.mjs",
    "tools/plugins/theme-catalog.mts",
  ]) {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", tool], {
        cwd: workspace,
        stdio: "inherit",
        windowsHide: true,
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0
          ? resolve()
          : reject(new Error("Independent extension build failed")),
      );
    });
  }
  await rm(path.join(workspace, "src/plugins"), { recursive: true });
  const code = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(modules, "next/dist/bin/next"), "build"],
      {
        cwd: workspace,
        env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
        stdio: "inherit",
        windowsHide: true,
      },
    );
    child.once("error", reject);
    child.once("exit", (status) => resolve(status ?? 1));
  });
  process.exitCode = Number(code);
  if (code === 0 && process.argv.includes("--admin")) {
    // The production coordinator must not import Babel or the independent compiler.
    await rm(path.join(workspace, "node_modules/@babel/core"), {
      recursive: true,
      force: true,
    });
    await rm(path.join(workspace, "node_modules/react-refresh"), {
      recursive: true,
      force: true,
    });
    const { verifyAdminRuntime } = await import("./verify-admin-runtime.mjs");
    await verifyAdminRuntime({ workspace, projectRoot });
  }
  if (code === 0 && process.argv.includes("--reader")) {
    const { verifyReaderRuntime } = await import("./verify-reader-runtime.mjs");
    await verifyReaderRuntime({
      workspace,
      projectRoot,
      interactive: process.argv.includes("--interactive"),
    });
  }
  if (code === 0 && process.argv.includes("--cdn")) {
    const { verifyCdnRuntime } = await import("./verify-cdn-runtime.mjs");
    await verifyCdnRuntime({ workspace, projectRoot });
  }
} finally {
  // Only a verified tool-created tree is removed. All dependencies above are
  // copied with symlinks dereferenced; the running project's files stay intact.
  const target = await realpath(workspace);
  const relative = path.relative(temporaryRoot, target);
  if (
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !path.basename(target).startsWith("everunfold-build-")
  ) {
    throw new Error("Refusing cleanup outside the temporary build workspace");
  }
  await rm(target, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 500,
  });
}
