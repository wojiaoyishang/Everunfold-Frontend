import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";
const fixture = await openBrowserFixture(`
import {createRoot} from "react-dom/client";
import {AdminAccountContext,AdminRequestContext} from "@/core/admin/account-context";
import {useEffect} from "react";
import {useToast,ToastProvider} from "@/themes/argon/components/ui/toast/toast-provider";
import {PublicationToasts} from "@/themes/argon/admin/layout/publication-toasts";
import {startPublication,usePublicationPending} from "@/core/content-management/publication-events";
import "./src/app/globals.css";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/admin/admin.css";
const id="a2ed9117-eecf-49c4-a1f1-94c8f3b87b12";
function Publish(){
 const pending=usePublicationPending(id);
 const toast=useToast();
 useEffect(()=>toast.registerIcon("publication",({tone})=><span data-test-icon={tone}/>),[toast]);
 return <button disabled={pending} onClick={()=>startPublication(id,"测试文章","article","发布")({id,workflow_id:id})}>发布</button>;
}
createRoot(document.querySelector("#root")).render(<AdminAccountContext value={{id:"fixture"}}><AdminRequestContext value={{baseUrl:location.origin,csrfToken:"test"}}><ToastProvider><main data-surface="admin" className="admin-root">
<PublicationToasts/><div className="admin-header-dock-controls" style={{height:64,marginTop:125}}><Publish/></div>
</main></ToastProvider></AdminRequestContext></AdminAccountContext>);
`);
try {
  for (const width of [375, 1280]) {
    const page = await fixture.browser.newPage({
      viewport: { width, height: 780 },
    });
    page.setDefaultTimeout(4500);
    const steps = [];
    let phase = "waiting";
    await page.route("**/v1/**", (route) => {
      const { workflow_id, step } = route.request().postDataJSON();
      steps.push(step);
      return route.fulfill({
        json: {
          success: true,
          code: 200,
          msg: "",
          data: {
            workflow_id,
            revision: 22,
            can_retry: true,
            nodes: ["main", "remote"].map((node_id) => ({
              node_id,
              state: "applied",
              acknowledged_revision: 22,
              acknowledged_at: null,
              error: null,
            })),
            steps: [
              {
                id: "synced:cache",
                title: "缓存清理",
                message: "",
                completed: 0,
                total: 0,
                status: step ? "delivered" : phase,
              },
            ],
          },
        },
      });
    });
    await page.goto(fixture.origin);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("发布").click();
    const publish = button("发布");
    await button("展开").click();
    assert(await publish.isDisabled());
    const lane = page.locator('[data-placement="top-center"]');
    const box = await lane.boundingBox();
    assert(
      box.y >= 0 && box.y < 25 && box.x >= 0 && box.x + box.width <= width,
    );
    await page.getByText("remote", { exact: true }).waitFor();
    const node = await page.getByText("remote", { exact: true }).boundingBox();
    assert(node.y > (await button("收起").boundingBox()).y);
    phase = "failed";
    await button("重试 · 缓存清理").waitFor();
    assert(await publish.isEnabled());
    await button("重试 · 缓存清理").click();
    await page.getByText("前端已同步").waitFor();
    await button("收起").click();
    assert.deepEqual(steps, [undefined, undefined, "synced:cache"]);
    assert(await publish.isEnabled());
    phase = "running";
    await publish.click();
    await page.getByText("缓存清理 · 执行中").waitFor();
    const close = page.getByRole("button", { name: /关闭通知/ });
    assert.equal(await close.count(), 0);
    await lane
      .locator('[data-test-icon="loading"]')
      .waitFor({ state: "attached" });
    assert(await lane.getByRole("progressbar").isVisible());
    assert(await publish.isDisabled());
    phase = "delivered";
    await page.waitForFunction(
      () =>
        !document.querySelector(".admin-header-dock-controls button").disabled,
    );
    await close.waitFor();
    const corner = await close.boundingBox(),
      card = await lane.locator('[data-category="publication"]').boundingBox();
    assert(corner.y < card.y && corner.x + corner.width > card.x + card.width);
    await lane
      .locator('[data-test-icon="success"]')
      .waitFor({ state: "attached" });
    if (width === 375) await close.click();
    else await page.mouse.move(4, 700);
    await lane.waitFor({ state: "detached", timeout: 6200 });
    await page.close();
  }
} finally {
  await fixture.close();
}
