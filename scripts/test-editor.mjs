import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import f from "../docs/examples.json" with { type: "json" };

const storage = new Map();
const requests = [];
let editor,
  authorized = false;
let errors = [];
const id = f.draft.id;
let cat = {
  ...f.draft,
  relations: [
    {
      ownerCatId: id,
      targetCatId: f.details[0].id,
      name: "测试",
      type: "mother",
      reverseType: "son",
    },
  ],
};
globalThis.Page = (p) => {
  editor = p;
};
globalThis.getCurrentPages = () => [];
globalThis.wx = {
  getStorageSync: (key) => structuredClone(storage.get(key)),
  setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
  removeStorageSync: (key) => storage.delete(key),
  hideShareMenu() {},
  navigateBack() {},
  setNavigationBarTitle() {},
  setNavigationBarColor() {},
  showToast() {},
  showModal(o) {
    if (!o.showCancel && o.showCancel !== undefined) errors.push(o.content);
    o.success?.({ confirm: true });
  },
  login: (o) => o.success({ code: "verified" }),
  request(o) {
    const path = new URL(o.url).pathname.slice("/api/v1".length);
    const reply = (data, statusCode = 200) =>
      o.success({ data, statusCode, header: {} });
    if (path === "/config") return reply(f.config);
    if (path === "/wechat/login") {
      assert.equal(o.data.code, "verified");
      if (o.data.identifyOnly) return reply({ openId: "example" });
      return authorized
        ? reply({ userId: "writer", token: "synthetic", expiresIn: 3600 })
        : reply(null, 204);
    }
    assert.equal(o.header.Authorization, "Bearer synthetic");
    requests.push([path, o.method, o.data]);
    if (path.endsWith("temperaments")) return reply([]);
    if (path === "/admin/school-cards") {
      const aboutLogo = { mode: "none", id: null };
      if (o.method === "PUT") {
        assert.deepEqual(o.data.about, f.config.about);
        assert.equal(o.data.expectedVersion, 5);
        if (o.data.contact)
          assert.equal(o.data.contact.copyText, "club@example.edu");
        else assert.equal(o.data.notice.title, "新标题");
        return reply({ ...o.data, version: 6 });
      }
      return reply({
        version: 5,
        about: f.config.about,
        notice: { title: "旧标题", body: [] },
        aboutLogo,
      });
    }
    if (path.endsWith("/publish")) {
      assert.equal(o.data.expectedVersion, cat.version);
      cat = {
        ...cat,
        version: cat.version + 1,
        published: cat.draft,
        draft: null,
        status: "published",
      };
    }
    if (path.endsWith("/unpublish")) {
      assert.equal(o.data.expectedVersion, cat.version);
      cat = {
        ...cat,
        version: cat.version + 1,
        draft: cat.published,
        published: null,
        status: "unpublished",
      };
    }
    if (path.endsWith("/draft")) {
      if (o.data.expectedVersion !== cat.version)
        return reply({ title: "版本冲突" }, 409);
      cat = { ...cat, draft: o.data.draft, version: cat.version + 1 };
    }
    return reply(cat);
  },
};
const { burst, editorId, identify, logout, draftKey } =
  await import("../miniprogram/dist/editor.js");
const { toRuns } = await import("../miniprogram/dist/pages/editor/editor.js");
const gesture = burst(3);
assert.deepEqual(
  [gesture(), gesture(), gesture(), gesture()],
  [false, false, true, false],
);
assert.equal(await identify(true), "example");
await identify(false);
assert.equal(editorId(), undefined);
authorized = true;
await identify(false);
assert.equal(editorId(), "writer");
assert.deepEqual(
  toRuns([
    { insert: "一", attributes: { bold: true, color: "red" } },
    { insert: "二", attributes: { bold: true } },
    { insert: "\n三\n" },
  ]),
  [{ text: "一二", marks: ["bold"] }, { text: "\n三" }],
);
async function open(id = "") {
  const page = {
    ...editor,
    data: structuredClone(editor.data),
    setData(patch) {
      Object.assign(this.data, patch);
    },
  };
  page.onLoad({ id });
  await tick();
  assert.equal(page.data.ready, true, page.data.error);
  return page;
}
const add = await open();
assert.equal(requests.filter(([, method]) => method === "POST").length, 0);
add.change({ form: { ...add.data.form, name: "本机草稿" } });
add.onUnload();
assert.equal((await open()).data.form.name, "本机草稿");
const page = await open(id);
assert.equal(page.data.form.relations[0].reverseType, "son");
page.change({ form: { ...page.data.form, name: "修改后" } });
page.onHide();
const restored = await open(id);
assert.equal(restored.data.form.name, "修改后");
const save = { currentTarget: { dataset: { action: "draft" } } };
await restored.save(save);
assert.equal(cat.draft.name, "修改后");
assert.equal(storage.has(draftKey(id)), false);
restored.change({ form: { ...restored.data.form, name: "保留" } });
cat.version++;
await restored.save(save);
assert.deepEqual(errors, ["版本冲突"]);
assert.equal(storage.get(draftKey(id)).form.name, "保留");
const stale = await open(id);
assert.equal(stale.data.conflict, true);
assert.equal(stale.data.preview, true);
const notice = await open("notice");
notice.change({ card: { title: "新标题", body: [] } });
await notice.save({ currentTarget: { dataset: { action: "publish" } } });
assert.equal(notice.data.version, 6);
assert.equal(storage.has(draftKey("notice")), false);
const about = await open("about");
about.change({
  contact: { text: "社团", copyText: "club@example.edu", imageId: null },
});
about.onHide();
const resumed = await open("about");
assert.equal(resumed.data.contact.copyText, "club@example.edu");
await resumed.save({ currentTarget: { dataset: { action: "publish" } } });
assert.equal(requests.at(-1)[2].contact.copyText, "club@example.edu");
const fresh = await open();
fresh.change({
  form: {
    ...fresh.data.form,
    name: "新猫",
    campusId: f.config.campuses[0].id,
    coatColor: "orange",
  },
});
await fresh.save({ currentTarget: { dataset: { action: "publish" } } });
assert.deepEqual(
  requests.slice(-3).map(([path]) => path),
  [
    "/admin/cats",
    "/admin/cats/" + id + "/draft",
    "/admin/cats/" + id + "/publish",
  ],
);
assert.equal(fresh.data.published, true);
assert.equal(storage.has(draftKey("new")), false);
await fresh.save({ currentTarget: { dataset: { action: "unpublish" } } });
assert.equal(fresh.data.published, false);
assert.equal(cat.status, "unpublished");
assert.deepEqual(errors, ["版本冲突"]);
logout();
assert.equal(editorId(), undefined);
console.log("微信静默鉴权、建档、关联、草稿恢复与版本冲突检查通过");
