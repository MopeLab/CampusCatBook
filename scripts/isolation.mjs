import { expect, request } from "@playwright/test";
import assert from "node:assert/strict";
import { setDefaultCACertificates } from "node:tls";
import { execFileSync } from "node:child_process";

export function adminPassword(log) {
  const password = log.match(/用户名 admin，密码 ([A-Za-z0-9]{12})\b/)?.[1];
  assert(password, "日志中缺少 admin 的 12 位随机密码");
  return password;
}

// Limit this browser's traffic to the test origin. Node validates the local CA.
export async function localPage(browser, origin, options = {}) {
  const page = await browser.newPage(options);
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    try {
      const response = await route.fetch({
        maxRedirects: 0,
        maxRetries: route.request().method() === "GET" ? 2 : 0,
      });
      await route.fulfill({ response });
      await response.dispose();
    } catch {
      await route.abort().catch(() => {});
    }
  });
  return page;
}

async function configure(page, origin, key, color) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("学校设置").click();
  await page.getByLabel("学校全称").fill(key + "大学");
  await page.getByLabel("图鉴名称").fill(key + "猫志");
  await page.getByLabel("主题").selectOption(key === "东" ? "default" : "warm");
  await page.getByLabel("主色").fill(color);
  await page.getByLabel("校区名称 1").fill(key + "校区");
  const png = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 80;
    canvas.height = 40;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 80, 40);
    return canvas.toDataURL().split(",")[1];
  }, color);
  await page.locator("input[type=file]").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  const crop = page.getByRole("dialog", { name: "裁切标识" });
  await expect(crop).toBeVisible();
  await crop.getByRole("slider", { name: "缩放" }).press("ArrowRight");
  const pixels = await crop.locator("canvas").evaluate((canvas) => {
    const ctx = canvas.getContext("2d");
    return [
      ctx.getImageData(0, 0, 1, 1).data[3],
      ctx.getImageData(128, 128, 1, 1).data[3],
    ];
  });
  assert.deepEqual(pixels, [0, 255]);
  await crop.getByRole("button", { name: "确认裁切并上传" }).click();
  const logo = page.getByAltText("学校标识");
  await expect.poll(() => logo.evaluate((img) => img.naturalWidth)).toBe(256);
  const path = (await logo.getAttribute("src")).replace("/admin/", "/");
  assert.equal((await page.request.get(origin + path)).status(), 404);
  await button("保存设置").click();
  await expect(page.getByRole("status")).toHaveText("设置已保存");
  const config = await (
    await page.request.get(origin + "/api/v1/config")
  ).json();
  assert.equal(config.schoolName, key + "大学");
  assert.equal(config.displayName, key + "猫志");
  assert.equal(config.primaryColor, color);
  assert.equal(config.campuses[0].name, key + "校区");
  assert.equal(config.theme, key === "东" ? "default" : "warm");
  assert(path.includes(config.logoId));
  const visitor = await request.newContext();
  try {
    const publicLogo = await visitor.get(origin + path);
    assert.equal(publicLogo.status(), 200);
    assert.equal(
      publicLogo.headers()["cache-control"],
      "private, max-age=86400, immutable",
    );
  } finally {
    await visitor.dispose();
  }
  await button("人员账号").click();
  await page.getByLabel("新账号").fill(key === "东" ? "east" : "west");
  await page
    .getByLabel("初始密码")
    .fill(key === "东" ? "EastCat8" : "WestCat8");
  await button("创建账号").click();
  await expect(page.getByRole("status")).toHaveText("账号已创建");
  await button("操作记录").click();
  await expect(page.getByText("创建账号", { exact: true })).toBeVisible();
  return path;
}

async function configureCards(page, origin, schoolLogo) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(origin + "/admin/");
  await expect(button("登录")).toBeEnabled();
  await page.getByLabel("账号").fill("east");
  await page.getByLabel("密码").fill("EastCat8");
  await button("登录").click();
  await expect(button("新建档案")).toBeEnabled();
  await button("新建档案").click();
  const temperament = page.getByLabel("性格", { exact: true });
  await expect(temperament).toHaveValue("");
  await page.locator("summary").filter({ hasText: "快捷填充" }).click();
  await button("亲人不可抱").click();
  await expect(temperament).toHaveValue("亲人不可抱");
  await temperament.fill("");
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.url() === origin + "/api/v1/admin/school-cards",
    ),
    button("展示卡片").click(),
  ]);
  assert.equal(response.status(), 200, "读取展示卡片失败");
  await expect(button("学校设置")).toHaveCount(0);
  const notice = page.getByRole("textbox", { name: "注意事项正文" });
  await notice.fill("让猫猫主动靠近");
  const noticeToolbar = page
    .getByRole("button", { name: "粗体", exact: true })
    .first();
  await notice.press("Home");
  await notice.press("Shift+End");
  await noticeToolbar.click();
  await expect(notice.locator("strong")).toHaveText("让猫猫主动靠近");
  await page.getByLabel("关于卡片标题").fill("关于东校猫协");
  await page
    .getByRole("textbox", { name: "关于卡片正文" })
    .fill("今天也一起照顾校园猫咪。");
  await page.getByLabel("关于标识来源").selectOption("custom");
  await expect(button("保存卡片")).toBeDisabled();
  const logo = await page.request.get(origin + schoolLogo);
  await page.getByLabel("上传关于标识").setInputFiles({
    name: "about.png",
    mimeType: "image/png",
    buffer: await logo.body(),
  });
  await button("确认裁切并上传").click();
  await expect(page.getByAltText("关于标识预览")).toBeVisible();
  await button("保存卡片").click();
  await expect(page.getByRole("status")).toHaveText("卡片已保存");
  const config = await (
    await page.request.get(origin + "/api/v1/config")
  ).json();
  assert.equal(config.about.title, "关于东校猫协");
  assert.deepEqual(config.notice.body, [
    { text: "让猫猫主动靠近", marks: ["bold"] },
  ]);
  assert.notEqual(config.aboutLogoId, config.logoId);
  assert.equal(
    (
      await page.request.get(
        `${origin}/api/v1/media/${config.aboutLogoId}/logo`,
      )
    ).status(),
    200,
  );
  await button("重新读取").click();
  await expect(notice.locator("strong")).toHaveText("让猫猫主动靠近");
}

export async function isolation({
  browser,
  page,
  origin,
  project,
  env,
  secret,
  ca,
  password,
  id,
}) {
  const second = "https://localhost:19443";
  const config = {
    ...env,
    HTTP_PORT: "19088",
    HTTPS_PORT: "19443",
    NETWORK_PREFIX: process.env.SMOKE_SECOND_NETWORK_PREFIX || "172.29.89",
    DB_PASSWORD: secret(),
    POSTGRES_PASSWORD: secret(),
  };
  function compose(args, input) {
    return execFileSync(
      "docker",
      ["compose", "-p", project + "-b", "-f", "deploy/compose.yaml", ...args],
      { env: config, input, encoding: "utf8" },
    );
  }
  const services = Object.fromEntries(
    ["api", "migrate", "web"].map((s) => [
      s,
      { image: project + "-" + s + ":latest" },
    ]),
  );
  let other;
  try {
    compose(
      ["-f", "-", "up", "-d", "--no-build", "--wait"],
      JSON.stringify({ services }),
    );
    const passB = adminPassword(compose(["logs", "--no-color", "api"]));
    setDefaultCACertificates([
      ca,
      compose([
        "exec",
        "-T",
        "web",
        "cat",
        "/data/caddy/pki/authorities/local/root.crt",
      ]),
    ]);
    other = await localPage(browser, second);
    await other.goto(second + "/admin/");
    await expect(
      other.getByRole("button", { name: "登录", exact: true }),
    ).toBeEnabled();
    await other.getByLabel("账号").fill("admin");
    await other.getByLabel("密码").fill(password);
    await other.getByRole("button", { name: "登录" }).click();
    await expect(other.getByRole("alert")).toContainText("密码错误");
    await other.getByLabel("密码").fill(passB);
    await other.getByRole("button", { name: "登录" }).click();
    const a = await configure(page, origin, "东", "#236552");
    const b = await configure(other, second, "西", "#ffc684");
    const editor = await localPage(browser, origin);
    try {
      await configureCards(editor, origin, a);
    } finally {
      await editor.unrouteAll({ behavior: "wait" });
      await editor.close();
    }
    for (const [tab, host, foreign, user] of [
      [page, origin, b, "east"],
      [other, second, a, "west"],
    ]) {
      assert.equal((await tab.request.get(host + foreign)).status(), 404);
      const users = await (
        await tab.request.get(host + "/api/v1/admin/users")
      ).json();
      assert.deepEqual(
        users.map((u) => u.username).sort(),
        ["admin", user].sort(),
      );
    }
    assert.equal(
      (await other.request.get(second + "/api/v1/cats/" + id)).status(),
      404,
    );
    const secondOptions = await other.request.get(
      second + "/api/v1/admin/cats/temperaments",
    );
    assert.equal(secondOptions.status(), 200);
    assert.deepEqual(await secondOptions.json(), []);
    const first = await (
      await page.request.get(origin + "/api/v1/config")
    ).json();
    assert.equal(first.displayName, "东猫志");
    // Replay a signed session in a fresh client without disturbing either browser context.
    const stranger = await browser.newContext({
      storageState: await page.context().storageState(),
    });
    try {
      assert.equal(
        (await stranger.request.get(second + "/api/v1/admin/auth/me")).status(),
        401,
      );
    } finally {
      await stranger.close();
    }
    await page.getByRole("button", { name: "猫咪档案" }).click();
    console.log("同一镜像双校配置、Logo、账号、会话和档案隔离检查通过");
  } finally {
    await other?.unrouteAll({ behavior: "wait" });
    await other?.context().close();
    compose(["down", "--volumes"]);
    setDefaultCACertificates([ca]);
  }
}
