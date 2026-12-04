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
  NETWORK_PREFIX: "172.29.88",
  DB_PASSWORD: secret(),
  POSTGRES_PASSWORD: secret(),
};
function compose(args, input) {
  return execFileSync(
    "docker",
    ["compose", "-p", project, "-f", "deploy/compose.yaml", ...args],
    { env, input, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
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
  const password = secret() + "Aa1!";
  compose(
    ["exec", "-T", "api", "dotnet", "Api.dll", "init-admin"],
    "tester\n" + password + "\n" + password + "\n",
  );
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
      get(url, { ca, family: 4, headers }, (res) => {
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
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  const input = (name) => page.getByLabel(name, { exact: false });
  const status = (text) => expect(page.getByRole("status")).toHaveText(text);
  await page.goto(origin + "/admin/");
  await input("账号").fill("tester");
  await input("密码").fill(password);
  await button("登录").click();
  await button("新建档案").click();
  await input("主名").fill("团子");
  await input("校区").selectOption({ label: "主校区" });
  await input("花色").selectOption("unknown");
  await input("别名").fill("小团\n团团");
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
  await expect(page.locator(".photos img")).toBeVisible();
  await button("保存草稿").click();
  await status("草稿已保存");
  const id = new URL(page.url()).searchParams.get("id");
  const path = origin + "/api/v1/cats/" + id;
  const hidden = async (url) => {
    const r = await read(url);
    assert.equal(r.statusCode, 404);
    validate("Problem", JSON.parse(r.body));
  };
  await hidden(path);
  await page.reload();
  await expect(input("主名")).toHaveValue("团子");
  await expect
    .poll(() => page.locator(".photos img").evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);
  await button("预览发布").click();
  await expect(page.getByRole("dialog")).toContainText("小团、团团");
  await button("确认发布").click();
  await status("档案已发布");
  const detail = JSON.parse((await read(path)).body);
  validate("CatDetail", detail);

  // Run the compiled page against real HTTPS with a minimal wx.request adapter.
  const require = createRequire(import.meta.url);
  require("../miniprogram/dist/env.js").base = origin + "/api/v1";
  let mini;
  globalThis.Page = (p) => {
    mini = Object.assign(p, {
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
  mini.onLoad({ id });
  mini.onShow();
  await expect.poll(() => mini.data.campus).toBe("主校区");
  assert.equal(mini.data.cat.name, "团子");
  const cover = mini.data.cover;
  const photo = await read(cover);
  assert.equal(photo.header["content-type"], "image/jpeg");
  assert.equal(photo.header["cache-control"], "no-store");
  await input("主名").fill("豆包");
  await button("保存草稿").click();
  await status("草稿已保存");
  compose(["up", "-d", "--force-recreate", "--wait"]);
  assert.deepEqual(JSON.parse((await read(path)).body), detail);
  assert.deepEqual((await read(cover)).body, photo.body);
  await page.reload();
  await expect(input("主名")).toHaveValue("豆包");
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
  mini.onShow();
  await expect.poll(() => mini.data.state).toBe("hidden");
  await button("退出登录").click();
  await expect(button("登录")).toBeVisible();
  console.log("本机 HTTPS、后台、详情页逻辑、容器重建与下架检查通过");
} finally {
  await browser?.close();
  // This randomly named project is created solely for this test.
  compose(["down", "--volumes", "--rmi", "local"]);
}
