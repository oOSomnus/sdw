import { chromium } from "playwright";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { once } from "node:events";
const env = {
  ...process.env,
  SDW_HOME: mkdtempSync(join(tmpdir(), "sdw-browser-")),
};
const bin = process.env.SDW_BIN || "target/debug/sdw";
function run(...args) {
  return JSON.parse(
    execFileSync(bin, [...args, "--json"], { env, encoding: "utf8" }),
  );
}
run("start", "统一账户体系");
run("metric", "add", "登录耗时", "--baseline", "800ms", "--target", "300ms");
run(
  "doc",
  "write",
  "intent",
  "--body",
  "# 统一账户体系\n\n## 背景与目标\n\n登录接口响应耗时已达到 800ms。期望降低到 300ms，保持老版本兼容。\n\n## 范围\n\n- Web 前端\n- 移动端\n- 用户服务",
);
run("review", "request", "A-001", "--base", "1");
const server = spawn(bin, ["ui", "--port", "0"], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const url = (await once(server.stdout, "data"))[0]
    .toString()
    .trim()
    .split(" ")[1];
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1400, height: 850 },
  });
  page.setDefaultTimeout(6500);
  page.on("pageerror", (e) => console.error(e));
  const origin = new URL(url).origin;
  const key = new URL(url).hash.slice(5);
  assert.ok(key.length > 20);
  assert.ok(!(await (await page.request.get(origin)).text()).includes(key));
  assert.equal((await page.request.get(origin + "/events")).status(), 403);
  for (const payload of [
    { hash: "unknown" },
    { upload: "YQ==", delivery: "D-999" },
  ]) {
    const response = await page.request.post(origin + "/api", {
      headers: { "X-SDW": key },
      data: {
        cmd: "evidence add",
        arg: "proof",
        delivery: "D-001",
        ...payload,
      },
    });
    assert.equal(response.status(), 409);
  }
  await page.goto(url);
  assert.ok(!page.url().includes(key));
  await page.locator(".logo img").evaluate((img) => img.decode());
  const icon = await page.request.get(
    await page.locator('link[rel="icon"]').evaluate((el) => el.href),
  );
  assert.match(icon.headers()["content-type"], /^image\/svg\+xml/);
  await page.locator(".row").first().click();
  await page
    .locator(".prose p")
    .first()
    .evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
  await page.locator(".compose .quote").waitFor();
  await page.locator(".compose textarea").fill("请补充测量周期。");
  await page.getByText("发送", { exact: true }).click();
  await page.getByText("解决", { exact: true }).waitFor();
  await page.screenshot({
    animations: "disabled",
    path: "/tmp/sdw-review.png",
  });
  const comment = run("review", "show", "C-001");
  assert.match(comment.meta.quote, /800ms/);
  const click = async (text) =>
    page.getByText(text, { exact: true }).first().click();
  await click("解决");
  await page.locator(".toast").getByText("撤销").click();
  await page.getByText("解决", { exact: true }).waitFor();
  await page.getByLabel("外观", { exact: true }).click();
  await click("深色");
  await page.locator("html[data-theme=dark]").waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ animations: "disabled", path: "/tmp/sdw-dark.png" });

  await page.getByText("要求修改", { exact: true }).click();
  await page.locator("dialog textarea").fill("补充周期");
  await page.locator("dialog .primary").click();
  await page.getByText("请求审阅", { exact: true }).waitFor();
  run("review", "reply", "C-001", "--body", "已补充七天窗口");
  run("review", "resolve", "C-001");
  run(
    "doc",
    "write",
    "intent",
    "--body",
    "# 统一账户体系\n\n测量周期为七天。",
    "--base",
    "1",
  );
  run("review", "request", "A-001", "--base", "2");
  await page.locator(".row").filter({ hasText: "v2" }).click();
  await page.getByText("差异", { exact: true }).click();
  await page.locator(".plus").first().waitFor();
  await page.getByText("批准", { exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector("footer")?.innerText.includes("已批准"),
  );
  await click("撤回决定");
  await page.locator("dialog textarea").fill("需要复核");
  await page.locator("dialog .primary").click();
  await page.getByText("批准", { exact: true }).waitFor();
  assert.equal(run("review", "show", "R-002").status, "pending");
  await click("批准");
  await page.getByText("撤回决定", { exact: true }).waitFor();
  assert.equal(run("stage", "advance").stage, "design");
  await page.getByText("设置", { exact: true }).click();
  assert.equal(await page.locator("[name=gates]").count(), 6);
  assert.equal(await page.locator("[name=gates]:checked").count(), 4);
  await click("审批流程");
  await page.locator("[name=gates][value=design]").uncheck();
  await page.locator("[name=gates][value=test]").check();
  await click("外观与语言");
  await page.locator("[name=ui]").selectOption("en");
  await page.getByText("保存", { exact: true }).click();
  await page.getByText("Settings", { exact: true }).first().waitFor();
  assert.equal(run("config", "show").ui, "en");
  assert.equal(run("config", "show").gates, "plan build test deploy");
  await page.reload();
  await page.locator("nav").getByText("Settings", { exact: true }).click();
  assert.equal(
    await page.locator("[name=gates][value=test]").isChecked(),
    true,
  );
  await click("Workflow");
  for (const gate of await page.locator("[name=gates]").all())
    await gate.uncheck();
  await page.locator("#config .primary").click();
  await page.locator(".toast").waitFor();
  assert.equal(run("config", "show").gates, "");
  await page.locator(".toast button").last().click();
  await page.locator("nav").getByText("Projects", { exact: true }).click();
  await page.locator(".empty button").click();
  await page.locator("[name=arg]").fill("Path test");
  await page.locator("[name=path]").fill(env.SDW_HOME);
  await page.getByText("Browse", { exact: true }).click();
  await page.getByText("Use folder", { exact: true }).click();
  await page.locator(".modal .primary").click();
  await page
    .locator(".bindings")
    .getByText(env.SDW_HOME, { exact: true })
    .waitFor();
  await page.getByText("Bind path", { exact: true }).click();
  await page.locator("[name=path]").fill(env.SDW_HOME);
  await page.getByText("Browse", { exact: true }).click();
  await page.locator(".picker").getByText("sdw.db", { exact: true }).click();
  await page.getByText("Save binding", { exact: true }).click();
  const file = join(env.SDW_HOME, "sdw.db");
  await page.locator(".bindings").getByText(file, { exact: true }).waitFor();
  assert.equal(run("project", "show", "P-001").meta["file-" + file], file);

  await page
    .locator(".bindings .bar")
    .filter({ hasText: "sdw.db" })
    .locator("button")
    .click();
  await page.locator("dialog .primary").click();
  await page
    .locator(".bindings")
    .getByText(file, { exact: true })
    .waitFor({ state: "detached" });
  assert.equal(run("project", "show", "P-001").meta["file-" + file], undefined);
  console.log(
    "Approval stage selection, folder binding, file linking and unlinking passed",
  );
  await page.getByText("Deliveries", { exact: true }).first().click();
  await page
    .locator(".line")
    .filter({ hasText: "统一账户体系" })
    .first()
    .click();
  await page.locator(".next").waitFor();
  await page.screenshot({
    animations: "disabled",
    path: "/tmp/sdw-overview.png",
  });
  await page.locator(".tree").getByText("intent.md", { exact: true }).click();
  await page.getByText("Edit", { exact: true }).click();
  await page.getByText("Rich text", { exact: true }).click();
  await page.locator(".tiptap").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" expanded");
  await page.getByText("Save", { exact: true }).click();
  await page.locator("footer").filter({ hasText: "v3" }).waitFor();
  assert.match(run("doc", "read", "intent").body, /expanded/);
  assert.match(JSON.stringify(run("next")), /Changed since approval/);
  await page.locator(".paper button").filter({ hasText: "History" }).click();
  await page.locator(".versions button").last().click();
  await click("Restore version");
  await page.locator("dialog textarea").fill("Revisit initial draft");
  await page.locator("dialog .primary").click();
  await page.locator("footer").filter({ hasText: "v4" }).waitFor();
  assert.equal(run("doc", "read", "intent").version, 4);
  run("activity", "add", "updated");
  run("inbox", "add", "Verify numbers");
  await page.locator("nav").getByText("Inbox").click();
  await page.locator(".row").filter({ hasText: "Verify numbers" }).click();
  await page.locator(".content").getByText("Done", { exact: true }).click();
  await page.locator(".toast").getByText("Undo").click();
  await page.locator(".content").getByText("Done", { exact: true }).click();
  await page.reload();
  await page.locator(".inbox .tabs").getByText("Done").click();
  await page.locator(".row").filter({ hasText: "Verify numbers" }).click();
  await click("Reopen");
  await page.locator(".content").getByText("Tomorrow").click();
  await click("Cancel reminder");
  await page.locator(".content").getByText("Tomorrow").waitFor();
  await page.keyboard.press("Control+k");
  await page.locator(".palette input").fill("light");
  await page.keyboard.press("Enter");
  await page.locator("html[data-theme=light]").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByLabel("Appearance", { exact: true }).click();
  assert.equal(
    await page
      .locator(".theme-pop")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page.getByLabel("Appearance", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Appearance", { exact: true }).click();
  assert.equal(await page.locator(".theme-pop button:visible").count(), 3);
  await page.getByLabel("Appearance", { exact: true }).click();
  await page.screenshot({
    animations: "disabled",
    path: "/tmp/sdw-mobile.png",
  });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );

  assert.equal(run("review", "show", "R-002").status, "approved");
  assert.equal(
    (
      await page.request.post(origin + "/api", { data: { cmd: "snapshot" } })
    ).status(),
    403,
  );
  console.log(
    "Rich text, approval invalidation, activity IDs and API access check passed",
  );
  console.log(
    "Browser review, selection, replies, diff, approval, language passed",
  );
} finally {
  await browser?.close();
  server.kill();
}
