import { adminPassword, localPage, isolation } from "./isolation.mjs";
import { setDefaultCACertificates } from "node:tls";
import { chromium, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { get } from "node:https";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import spec from "../docs/openapi.json" with { type: "json" };

const secret = () => randomBytes(24).toString("hex");
const project = "cat-test-" + secret().slice(0, 16);
const origin = "https://localhost:18443";
const env = {
  ...process.env,
  DOMAIN: "localhost",
  BIND: "127.0.0.1",
  HTTP_PORT: "18088",
  HTTPS_PORT: "18443",
  NETWORK_PREFIX: process.env.SMOKE_NETWORK_PREFIX || "172.29.88",
  DB_PASSWORD: secret(),
  POSTGRES_PASSWORD: secret(),
};
function compose(args) {
  return execFileSync(
    "docker",
    ["compose", "-p", project, "-f", "deploy/compose.yaml", ...args],
    { env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
}
const ajv = new Ajv();
addFormats(ajv);
ajv.addSchema(
  {
    $defs: JSON.parse(
      JSON.stringify(spec.components.schemas).replaceAll(
        "#/components/schemas/",
        "#/$defs/",
      ),
    ),
  },
  "dto",
);
function validate(name, data) {
  const check = ajv.getSchema("dto#/$defs/" + name);
  assert(check(data), ajv.errorsText(check.errors));
}
let browser;
try {
  compose(["up", "-d", "--build", "--wait"]);
  const password = adminPassword(compose(["logs", "--no-color", "api"]));
  const ca = compose([
    "exec",
    "-T",
    "web",
    "cat",
    "/data/caddy/pki/authorities/local/root.crt",
  ]);
  const read = (url, headers = {}) =>
    new Promise((resolve, reject) => {
      assert.equal(new URL(url).origin, origin);
      get(url, { ca, agent: false, family: 4, headers }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode,
            header: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      }).on("error", reject);
    });
  const config = await read(origin + "/api/v1/config");
  validate("Config", JSON.parse(config.body));
  assert.equal((await read(origin + "/api/absent")).statusCode, 404);
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || undefined,
  });
  setDefaultCACertificates([ca]);
  const page = await localPage(browser, origin);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const input = (name) => page.getByLabel(name, { exact: false });
  const status = (text) => expect(page.getByRole("status")).toHaveText(text);
  await page.goto(origin + "/admin/");
  await expect(button("登录")).toBeEnabled();
  await input("账号").fill("admin");
  await input("密码").fill(password);
  await button("登录").click();
  await button("新建档案").click();
  await input("主名").fill("团子");
  await input("校区").selectOption({ label: "主校区" });
  await input("花色").selectOption("unknown");
  await input("别名").fill("小团\n团团");
  await expect(input("猫咪当前状态")).toHaveValue("healthy");
  await input("猫咪当前状态").selectOption("adopted");
  await input("送养日期").fill("2026-12-01");
  await input("出没地点").fill("图书馆南侧");
  await expect(input("绝育情况")).toHaveValue("unknown");
  await input("绝育情况").selectOption("neutered");
  await page.locator("summary").filter({ hasText: "快捷填充" }).click();
  await expect(
    page.getByText("这里会出现快捷选项", { exact: false }),
  ).toBeVisible();
  const temperament = page.getByLabel("性格", { exact: true });
  await temperament.fill("亲人不可抱");
  await button("添加字段").click();
  await input("字段名称").first().fill("体重");
  await input("内容").first().fill("5 kg");
  await button("添加字段").click();
  await input("字段名称").last().fill("生日");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 60;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#236552";
    ctx.fillRect(0, 0, 96, 60);
    return c.toDataURL().split(",")[1];
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  const thumbs = page.locator(".photos img");
  await expect(thumbs).toHaveCount(1);
  const firstPhoto = await thumbs.first().getAttribute("src");
  await page.locator("input[type=file]").setInputFiles({
    name: "second.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(thumbs).toHaveCount(2);
  await button("后移").first().click();
  assert.equal(await thumbs.nth(1).getAttribute("src"), firstPhoto);
  await button("保存草稿").click();
  await status("草稿已保存");
  const id = new URL(page.url()).searchParams.get("id");
  const path = origin + "/api/v1/cats/" + id;
  const hidden = async (url) => {
    const r = await read(url);
    assert.equal(r.statusCode, 404);
    assert.equal(r.header["cache-control"], "no-store");
    validate("Problem", JSON.parse(r.body));
  };
  await hidden(path);
  await page.reload();
  await expect(input("主名")).toHaveValue("团子");
  await expect(input("猫咪当前状态")).toHaveValue("adopted");
  await expect(input("送养日期")).toHaveValue("2026-12-01");
  await expect(input("出没地点")).toHaveValue("图书馆南侧");
  await expect(input("绝育情况")).toHaveValue("neutered");
  await expect(temperament).toHaveValue("亲人不可抱");
  await expect(input("字段名称").last()).toHaveValue("生日");
  await expect
    .poll(() => thumbs.first().evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);
  await button("预览发布").click();
  await expect(page.getByRole("dialog")).toContainText("小团、团团");
  await expect(page.getByRole("dialog")).toContainText("5 kg");
  await expect(page.getByRole("dialog")).toContainText("图书馆南侧");
  await expect(page.getByRole("dialog")).toContainText("已绝育");
  await expect(page.getByRole("dialog")).toContainText("亲人不可抱");
  await expect(page.getByRole("dialog")).not.toContainText("生日");
  await expect(page.getByRole("dialog")).not.toContainText("送养说明");
  await button("确认发布").click();
  await status("档案已发布");
  const detail = JSON.parse((await read(path)).body);
  validate("CatDetail", detail);
  assert.equal(detail.photoIds.length, 2);
  assert(firstPhoto.includes(detail.photoIds[1]));
  assert.equal(detail.coverId, detail.photoIds[0]);
  assert.equal(detail.lifeStatus, "adopted");
  assert.equal(detail.statusDate, "2026-12-01");
  assert.equal(detail.statusNote, undefined);
  assert.equal(detail.location, "图书馆南侧");
  assert.equal(detail.neuterStatus, "neutered");
  assert.equal(detail.temperament, "亲人不可抱");
  assert.deepEqual(detail.customFields, [{ label: "体重", value: "5 kg" }]);
  const graduated = JSON.parse(
    (await read(origin + "/api/v1/cats?statusGroup=graduated")).body,
  );
  const onCampus = JSON.parse(
    (await read(origin + "/api/v1/cats?statusGroup=on-campus")).body,
  );
  assert.deepEqual(
    graduated.items.map((card) => card.id),
    [id],
  );
  assert.deepEqual(onCampus.items, []);

  // Run the compiled page against real HTTPS with a minimal wx.request adapter.
  const require = createRequire(import.meta.url);
  require("../miniprogram/dist/env.js").base = origin + "/api/v1";
  let mini, archive, archiveDefinition;
  globalThis.getCurrentPages = () => [mini];
  globalThis.Component = (definition) => {
    archiveDefinition = definition;
  };
  globalThis.Page = (p) => {
    mini = Object.assign(p, {
      selectComponent() {
        return archive;
      },
      setData(d) {
        Object.assign(this.data, d);
      },
    });
  };
  globalThis.wx = {
    getStorageSync() {},
    setStorageSync() {},
    request(r) {
      read(r.url, r.header)
        .then((res) =>
          r.success({
            ...res,
            data: res.body.length ? JSON.parse(res.body) : null,
          }),
        )
        .catch(r.fail);
    },
  };
  require("../miniprogram/dist/pages/cat/detail.js");
  require("../miniprogram/dist/components/cat-detail/cat-detail.js");
  const openArchive = (catId) => {
    if (archive) archiveDefinition.lifetimes.detached.call(archive);
    mini.onLoad({ id: catId });
    archive = {
      ...archiveDefinition.methods,
      data: { ...archiveDefinition.data, ...mini.data },
      setData(d) {
        Object.assign(this.data, d);
      },
    };
    archiveDefinition.lifetimes.attached.call(archive);
  };
  openArchive(id);
  await expect.poll(() => archive.data.campus).toBe("主校区");
  assert.equal(archive.data.cat.name, "团子");
  assert.equal(archive.data.cat.location, "图书馆南侧");
  assert.equal(archive.data.neuterStatusLabel, "已绝育");
  assert.equal(archive.data.cat.temperament, "亲人不可抱");
  const shared = mini.onShareAppMessage();
  const [coverPhoto] = archive.data.photos;
  assert.equal(coverPhoto.id, detail.coverId);
  assert.equal(coverPhoto.requested, true);
  const cover = coverPhoto.src;
  const photo = await read(cover);
  assert.equal(photo.statusCode, 200);
  assert.equal(photo.header["content-type"], "image/jpeg");
  assert.equal(photo.header["cache-control"], "private, max-age=300");
  const stale = await localPage(browser, origin, {
    storageState: await page.context().storageState(),
  });
  await stale.goto(page.url());
  await stale.getByLabel("主名").fill("保留此修改");
  await input("主名").fill("豆包");
  await button("保存草稿").click();
  await status("草稿已保存");
  await stale.getByRole("button", { name: "保存草稿" }).click();
  await expect(stale.getByRole("alert")).toContainText("最新版本");
  await expect(stale.getByLabel("主名")).toHaveValue("保留此修改");
  await expect(
    stale.getByRole("link", { name: "另开最新版本进行比较" }),
  ).toBeVisible();
  await stale.unrouteAll({ behavior: "wait" });
  await stale.context().close();
  await page.waitForLoadState("networkidle");
  compose(["up", "-d", "--force-recreate", "--wait"]);
  assert.deepEqual(JSON.parse((await read(path)).body), detail);
  assert.deepEqual((await read(cover)).body, photo.body);
  await page.reload();
  await expect(input("主名")).toHaveValue("豆包");
  await button("预览发布").click();
  await button("确认发布").click();
  await status("档案已发布");
  await page.waitForLoadState("networkidle");
  await isolation({
    browser,
    page,
    origin,
    project,
    env,
    secret,
    ca,
    password,
    id,
  });
  openArchive(new URL(shared.path, origin).searchParams.get("id"));
  await expect.poll(() => archive.data.campus).toBe("东校区");
  assert.equal(archive.data.cat.name, "豆包");
  assert.equal(mini.onShareAppMessage().title, "东猫志 · 豆包");
  validate("CatPage", JSON.parse((await read(origin + "/api/v1/cats")).body));
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await button("下架").click();
  await status("档案已下架");
  await hidden(path);
  await hidden(cover);
  archiveDefinition.pageLifetimes.hide.call(archive);
  archiveDefinition.pageLifetimes.show.call(archive);
  await expect.poll(() => archive.data.state).toBe("hidden");
  await button("新建档案").click();
  await input("主名").fill("留白");
  await input("校区").selectOption({ label: "东校区" });
  await input("花色").selectOption("unknown");
  await button("保存草稿").click();
  await status("草稿已保存");
  await button("预览发布").click();
  const defaultCover = page.getByRole("img", { name: "默认封面" });
  await expect
    .poll(() => defaultCover.evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);
  await button("确认发布").click();
  await status("档案已发布");
  const photoLessId = new URL(page.url()).searchParams.get("id");
  const photoLess = JSON.parse(
    (await read(origin + "/api/v1/cats/" + photoLessId)).body,
  );
  validate("CatDetail", photoLess);
  assert.equal(photoLess.coverId, null);
  assert.deepEqual(photoLess.photoIds, []);
  assert.equal(photoLess.photoUrls, undefined);
  const cards = JSON.parse((await read(origin + "/api/v1/cats")).body);
  assert.equal(
    cards.items.find((item) => item.id === photoLessId)?.coverId,
    null,
  );
  await input("主名").fill("留白 · 更新");
  await button("保存草稿").click();
  await status("草稿已保存");
  const placeholder = await read(
    origin + "/api/v1/media/00000000-0000-4000-8000-000000000000/share",
  );
  assert.equal(placeholder.header["content-type"], "image/jpeg");
  assert.deepEqual(
    placeholder.body,
    (await read(origin + "/api/v1/media/default-cover")).body,
  );
  await button("退出登录").click();
  await expect(button("登录")).toBeEnabled();
  const resetPassword = adminPassword(
    compose(["exec", "-T", "api", "dotnet", "Api.dll", "init-admin"]),
  );
  await input("账号").fill("admin");
  await input("密码").fill(password);
  await button("登录").click();
  await expect(page.getByRole("alert")).toContainText("密码错误");
  await input("密码").fill(resetPassword);
  await button("登录").click();
  await expect(button("新建档案")).toBeEnabled();
  await button("修改密码").click();
  await input("原密码").fill(resetPassword);
  await input("新密码").fill("Example8");
  await button("确认修改").click();
  await expect(button("登录")).toBeEnabled();
  await input("账号").fill("admin");
  await input("密码").fill("Example8");
  await button("登录").click();
  await expect(button("退出登录")).toBeVisible();
  console.log("本机 HTTPS、后台、详情页逻辑、容器重建与下架检查通过");
} finally {
  try {
    await browser?.close();
  } finally {
    // This randomly named project is created solely for this test.
    compose(["down", "--volumes", "--rmi", "local"]);
  }
}
