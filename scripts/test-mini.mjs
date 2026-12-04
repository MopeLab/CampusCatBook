import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import f from "../docs/examples.json" with { type: "json" };

const requests = [];
let page;
globalThis.wx = {
  request: (r) => requests.push(r),
  getStorageSync: () => undefined,
  setStorageSync: () => {},
};
globalThis.Page = (p) => {
  page = Object.assign(p, {
    setData(data) {
      Object.assign(this.data, data);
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
console.log("详情并行加载、缓存、迟到响应和不可见状态检查通过");
