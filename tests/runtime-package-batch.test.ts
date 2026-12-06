import assert from "node:assert/strict";
import test from "node:test";
import {
  packageRegistryKey,
  stagePackageBatch,
} from "../src/core/plugins/runtime/package-batch";
import type { PublicPluginPackage } from "../src/core/plugins/runtime/types";

const pkg = (id: string, build: string): PublicPluginPackage => ({
  protocol: "plugin-package-3",
  sdk: 2,
  id,
  build,
  directory: id,
  title: id,
  description: "",
  development: false,
  entries: { shared: "shared.js" },
  assets: {},
  components: [],
  pages: [],
});

test("public siblings survive cold failure; retry and failed upgrade preserve the correct builds", async () => {
  const good = pkg("test.good", "a"),
    bad = pkg("test.flaky", "b");
  let fails = true;
  const loads: string[] = [],
    failures: string[] = [];
  const stage = async (
    current: Map<string, PublicPluginPackage>,
    flaky = bad,
  ) => {
    const next = new Map<string, PublicPluginPackage>();
    const complete = await stagePackageBatch(
      [flaky, good],
      current,
      next,
      async (p) => {
        loads.push(p.id);
        if (fails && p.id === bad.id) throw new Error("unavailable");
        return p;
      },
      new AbortController().signal,
      (id) => failures.push(id),
    );
    return {
      next,
      complete,
      key: packageRegistryKey("same-revision", next, complete),
    };
  };
  const first = await stage(new Map());
  assert.equal(first.complete, false);
  assert.deepEqual([...first.next.values()], [good]);
  fails = false;
  const retry = await stage(first.next);
  assert.equal(retry.complete, true);
  assert.notEqual(retry.key, first.key);
  assert.deepEqual([...retry.next.values()], [bad, good]);
  fails = true;
  const upgrade = await stage(retry.next, pkg(bad.id, "new"));
  assert.equal(upgrade.complete, false);
  assert.equal(upgrade.next.get(bad.id), bad);
  assert.deepEqual(loads, [bad.id, good.id, bad.id, bad.id]);
  assert.deepEqual(failures, [bad.id, bad.id]);
});

test("aborted effect does not treat cancellation as a recoverable package failure", async () => {
  const controller = new AbortController();
  await assert.rejects(
    stagePackageBatch(
      [pkg("test.cancel", "a")],
      new Map(),
      new Map(),
      async () => {
        controller.abort();
        controller.signal.throwIfAborted();
        throw new Error();
      },
      controller.signal,
      () => assert.fail("aborts must not clean another effect's CSS"),
    ),
    { name: "AbortError" },
  );
});

test("a failed shared upgrade does not expose the previously confirmed build", async () => {
  const previous = pkg("test.shared", "old");
  const confirmed = pkg(previous.id, "new");
  const next = new Map<string, PublicPluginPackage>();
  const complete = await stagePackageBatch(
    [confirmed],
    new Map([[previous.id, previous]]),
    next,
    async () => {
      throw new Error("package unavailable");
    },
    new AbortController().signal,
    (id, fallback) => {
      assert.equal(id, previous.id);
      assert.equal(fallback, undefined);
    },
    { [confirmed.id]: confirmed.build },
  );
  assert.equal(complete, false);
  assert.equal(next.has(previous.id), false);
});
