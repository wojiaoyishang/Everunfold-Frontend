import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";
const fixture = await openBrowserFixture(`
import {createRoot} from "react-dom/client";
import {AdminAccountContext,AdminRequestContext} from "@/core/admin/account-context";
import {ToastProvider} from "@/themes/argon/components/ui/toast/toast-provider";
import {PublicationToasts} from "@/themes/argon/admin/layout/publication-toasts";
import {startPublication} from "@/core/content-management/publication-events";
import "./src/app/globals.css";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/admin/admin.css";
const id="a2ed9117-eecf-49c4-a1f1-94c8f3b87b12";
createRoot(document.querySelector("#root")).render(<AdminAccountContext value={{id:"fixture"}}><AdminRequestContext value={{baseUrl:location.origin,csrfToken:"test"}}><ToastProvider><main data-surface="admin" className="admin-root">
<PublicationToasts/><button onClick={()=>startPublication(id,"测试文章","article","发布")({id,workflow_id:id})}>发布</button>
</main></ToastProvider></AdminRequestContext></AdminAccountContext>);
`);
try {
  for (const width of [375, 1280]) {
    const page = await fixture.browser.newPage({
      viewport: { width, height: 780 },
    });
    page.setDefaultTimeout(4500);
    const steps = [];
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
                status: step ? "delivered" : "failed",
              },
            ],
          },
        },
      });
    });
    await page.goto(fixture.origin);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("发布").click();
    await button("展开").click();
    await page.getByText("remote", { exact: true }).waitFor();
    await button("重试 · 缓存清理").click();
    await page.getByText("前端已同步").waitFor();
    await button("收起").click();
    assert.deepEqual(steps, [undefined, "synced:cache"]);
    await page.close();
  }
} finally {
  await fixture.close();
}
