import assert from "node:assert/strict";
import test from "node:test";
import {
  articleScene,
  glossaryScene,
  pageScene,
  shuoshuoScene,
} from "../src/core/forms/authoring-source";
import { mergeAuthoringTags } from "../src/core/forms/authoring-tags";
import { createPluginRegistry } from "../src/core/plugins/create-registry";
import writing from "../src/plugins/ai-writing/plugin";

test("AI tag suggestions are registered for each taggable resource", () => {
  const { adminFormFieldHooks } = createPluginRegistry([writing]);
  assert.deepEqual(
    adminFormFieldHooks
      .filter((hook) => hook.field === "tags")
      .map((hook) => hook.scene)
      .sort(),
    [articleScene, shuoshuoScene, glossaryScene, pageScene],
  );
});

test("tag proposals preserve current spelling, order and concurrent additions", () => {
  const current = Object.freeze(["Café", "手动选择", "React"]);
  assert.deepEqual(
    mergeAuthoringTags(
      articleScene,
      current,
      JSON.stringify(["cafe\u0301", "  REACT ", " 新标签 ", "新标签"]),
    ),
    [...current, "新标签"],
  );
  assert.deepEqual(
    mergeAuthoringTags(
      glossaryScene,
      ["AI Tools"],
      JSON.stringify(["ＡＩ   tools", "图像　　生成"]),
    ),
    ["AI Tools", "图像 生成"],
  );
});

test("tag proposals reject invalid or excessive additions as a whole", () => {
  for (const [scene, count, length] of [
    [articleScene, 30, 60],
    [shuoshuoScene, 30, 60],
    [pageScene, 30, 60],
    [glossaryScene, 20, 80],
  ] as const) {
    const current = Array.from({ length: count - 1 }, (_, index) =>
      String(index),
    );
    const last = "🌙".repeat(length);
    assert.deepEqual(
      mergeAuthoringTags(scene, current, JSON.stringify([last])),
      [...current, last],
    );
    for (const invalid of [
      "unknown",
      "{}",
      '["ok",false]',
      '["a","b"]',
      '["a"," "]',
      JSON.stringify([last + "!"]),
    ]) {
      assert.equal(mergeAuthoringTags(scene, current, invalid), null);
    }
  }
});
