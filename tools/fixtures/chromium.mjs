import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** Use the configured executable for local rigs, or the fixture's default Playwright channel. */
export function launchChromium({ channel, ...options } = {}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  return chromium.launch({
    ...options,
    ...(process.env.CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE }
      : { channel }),
  });
}
