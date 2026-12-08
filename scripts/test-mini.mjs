import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { setImmediate as tick } from "node:timers/promises";
import f from "../docs/examples.json" with { type: "json" };

const requests = [];
let page;
globalThis.getCurrentPages = () => [page];
globalThis.wx = {
  request: (r) => requests.push(r),
  getStorageSync: () => undefined,
  setStorageSync: () => {},
};
globalThis.Page = (p) => {
  page = Object.assign(p, {
    setData(data, callback) {
      Object.assign(this.data, data);
      callback?.();
    },
  });
};
await import("../miniprogram/dist/pages/cat/detail.js");
const ok = (r, data, statusCode = 200) =>
  r.success({ statusCode, data, header: { ETag: '"1"' } });
page.onLoad({ id: f.details[0].id });
page.onShow();
const [config, detail] = requests.splice(0);
ok(detail, f.details[0]);
await tick();
assert.equal(page.data.state, "ready");
assert.equal(page.data.cat.name, "团子");
config.fail();
await tick();
assert(page.data.configError);
page.config();
ok(requests.shift(), f.config);
await tick();
assert.equal(page.data.campus, "东校区");
const share = page.onShareAppMessage();
assert.equal(share.path, "/pages/cat/detail?id=" + f.details[0].id);
assert(share.imageUrl.endsWith("/share"));
wx.previewImage = ({ urls, current }) => {
  assert.equal(urls.length, 2);
  assert.equal(current, urls[1]);
};
page.zoom({ currentTarget: { dataset: { i: 1 } } });
page.onHide();
page.onShow();
const [cached, stale] = requests.splice(0);
assert.equal(cached.header["If-None-Match"], '"1"');
page.load();
ok(cached, null, 304);
ok(requests.shift(), null, 404);
ok(stale, f.details[0]);
await tick();
assert.equal(page.data.state, "hidden");
assert.equal(page.data.cat, null);
page.load();
requests.splice(0).forEach((r) => r.fail());
await tick();
assert.equal(page.data.state, "error");
page.load();
const [refreshConfig, withoutPhoto] = requests.splice(0);
ok(refreshConfig, null, 304);
const defaultCoverId = "00000000-0000-4000-8000-000000000000";
ok(withoutPhoto, {
  ...f.details[0],
  coverId: defaultCoverId,
  photoIds: [defaultCoverId],
});
await tick();
assert.equal(page.data.state, "ready");
assert.deepEqual(page.data.photos, []);
assert(page.data.cover.endsWith(`/${defaultCoverId}/detail`));
assert(page.onShareAppMessage().imageUrl.endsWith(`/${defaultCoverId}/share`));
console.log("详情并行加载、缓存、迟到响应和不可见状态检查通过");
await import("../miniprogram/dist/pages/categories/categories.js");
page.onLoad();
const old = requests.shift();
page.selectCampus({ detail: { value: 1 } });
ok(requests.shift(), { items: [f.page.items[0]], nextCursor: "abc" });
ok(old, f.page);
await tick();
assert.equal(page.data.items.length, 1);
assert.match(page.data.items[0].src, /^https:.*\/card$/);
page.next();
page.reachBottom();
requests.shift().fail();
await tick();
assert.equal(page.data.more, "error");
assert.equal(page.data.cursor, "abc");
page.onShow();
ok(requests.shift(), null, 304);
await tick();
assert.equal(page.data.items[0].campus, "东校区");
assert.equal(page.data.cursor, "abc");
assert.equal(requests.length, 0);
page.scroll({ detail: { scrollTop: 480 } });
page.clear();
assert.equal(page.data.scrollTop, 0);
ok(requests.shift(), { items: [], nextCursor: null });
await tick();
assert.equal(page.data.state, "empty");
page.selectCoat({
  currentTarget: { dataset: { code: f.config.coatColors[0].code } },
});
const filtered = requests.shift();
assert(
  new URL(filtered.url).searchParams.get("coatColor") ===
    f.config.coatColors[0].code,
);
ok(filtered, { items: [], nextCursor: null });
await tick();
assert.equal(page.data.state, "filtered");
console.log("分类筛选、续页失败、返回位置和分享路径检查通过");

const { today, dailyCat } = await import("../miniprogram/dist/daily.js");
const beforeNewYear = today(Date.parse("2026-02-16T15:59:59Z"));
const newYear = today(Date.parse("2026-02-16T16:00:00Z"));
assert.equal(beforeNewYear.untilMidnight, 1000);
assert.equal(newYear.key, "2026-02-17");
assert.equal(newYear.solar, "2月17日");
assert.equal(newYear.lunar, "正月初一");
assert.notEqual(newYear.good, beforeNewYear.good);
assert.notEqual(newYear.avoid, beforeNewYear.avoid);
assert.equal(today(Date.parse("2025-07-25T04:00:00Z")).lunar, "闰六月初一");

const paged = dailyCat(newYear.key);
ok(requests.shift(), { items: [f.page.items[0]], nextCursor: "a+b" });
await tick();
const secondPage = requests.shift();
assert.equal(new URL(secondPage.url).searchParams.get("cursor"), "a+b");
ok(secondPage, { items: [f.page.items[1]], nextCursor: null });
const selected = await paged;
const reversed = dailyCat(newYear.key);
ok(requests.shift(), { items: f.page.items.toReversed(), nextCursor: null });
assert.equal((await reversed)?.id, selected?.id);

await import("../miniprogram/dist/pages/index/index.js");
page.onLoad();
page.onShow();
const [homeConfig, homeCats] = requests.splice(0);
ok(homeConfig, null, 304);
ok(homeCats, { items: [f.page.items[0]], nextCursor: null });
await tick();
assert.equal(page.data.state, "ready");
assert.equal(page.data.featured.campus, f.config.campuses[0].name);
assert.match(page.data.featured.src, /\/card$/);
wx.navigateTo = ({ url }) =>
  assert.equal(url, "/pages/cat/detail?id=" + f.page.items[0].id);
page.openFeatured();
page.onUnload();
console.log("小黄历日期和农历换日、跨页每日抽选、首页档案入口检查通过");

const require = createRequire(import.meta.url);
const categoryPath = "../miniprogram/dist/pages/categories/categories.js";
const lanBase = "http://192.168.1.2:8090/api/v1";
require("../miniprogram/dist/env.js").base = lanBase;
delete require.cache[require.resolve("../miniprogram/dist/api.js")];
delete require.cache[require.resolve(categoryPath)];
wx.arrayBufferToBase64 = (bytes) => Buffer.from(bytes).toString("base64");
require(categoryPath);
page.onLoad();
ok(requests.shift(), f.page);
await tick();
assert.deepEqual(
  page.data.items.map(({ src }) => src),
  ["", ""],
);
const [firstCover, staleCover, schoolConfig] = requests.splice(0);
assert.equal(
  firstCover.url,
  `${lanBase}/media/${f.page.items[0].coverId}/card`,
);
assert.equal(firstCover.responseType, "arraybuffer");
const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9).buffer;
ok(firstCover, jpeg);
await tick();
assert.equal(page.data["items[0].src"], "data:image/jpeg;base64,/9j/2Q==");
ok(schoolConfig, f.config);
await tick();
page.clear();
ok(staleCover, jpeg);
await tick();
assert.equal(page.data["items[1].src"], undefined);
ok(requests.shift(), { items: [], nextCursor: null });
await tick();
assert.equal(page.data.state, "empty");
console.log("局域网 HTTP 分类封面使用原生请求，筛选后丢弃旧封面响应");

const signedCover = "https://bucket.example.invalid/card.jpg?signature=test";
page.clear();
ok(requests.shift(), {
  items: [{ ...f.page.items[0], coverUrl: signedCover }],
  nextCursor: null,
});
await tick();
assert.equal(page.data.items[0].src, signedCover);
assert.equal(requests.length, 0);
page.coverError({ currentTarget: { dataset: { index: 0, src: signedCover } } });
const link = requests.shift();
assert.equal(link.url, `${lanBase}/media/${f.page.items[0].coverId}/card/link`);
const refreshed = signedCover + "2";
ok(link, { url: refreshed });
await tick();
assert.equal(page.data["items[0].src"], refreshed);

const detailPath = "../miniprogram/dist/pages/cat/detail.js";
delete require.cache[require.resolve(detailPath)];
require(detailPath);
page.onLoad({ id: f.details[0].id });
page.onShow();
const [ossConfig, ossDetail] = requests.splice(0);
ok(ossConfig, { ...f.config, imageProvider: "oss" });
const photoUrls = f.details[0].photoIds.map(
  (_, i) => `https://bucket.example.invalid/photo-${i}.jpg?signature=test`,
);
ok(ossDetail, { ...f.details[0], photoUrls });
await tick();
assert.deepEqual(
  page.data.photos.map(({ src }) => src),
  photoUrls,
);
console.log("OSS 分类和详情直接使用签名链接，失败帧向 API 刷新链接");
