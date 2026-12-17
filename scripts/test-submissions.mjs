import assert from "node:assert/strict";
let definition,
  calls = 0,
  fail = false;
const requests = [],
  uploads = [];
globalThis.Page = (p) => {
  definition = p;
};
globalThis.getCurrentPages = () => [
  { route: "pages/about/about", renderer: "skyline" },
  {},
];
globalThis.wx = {
  getStorageSync() {},
  showToast() {},
  setNavigationBarTitle() {},
  getDeviceInfo() {
    calls++;
    return {
      brand: "test",
      model: "sample",
      system: "OS 1",
      platform: "ios",
      deviceId: "excluded",
    };
  },
  getAppBaseInfo: () => ({
    version: "8",
    SDKVersion: "3",
    fontSizeSetting: 16,
    fontSizeScaleFactor: 1.2,
  }),
  getNetworkType: async () => ({
    networkType: "wifi",
    ssid: "excluded",
    signalStrength: -50,
    hasSystemProxy: true,
  }),
  getWindowInfo: () => ({
    screenWidth: 390,
    screenHeight: 844,
    windowWidth: 390,
    windowHeight: 753,
    pixelRatio: 3,
    screenTop: 91,
    statusBarHeight: 47,
    safeArea: {
      left: 0,
      right: 390,
      top: 47,
      bottom: 810,
      width: 390,
      height: 763,
    },
  }),
  getAccountInfoSync: () => ({
    miniProgram: { version: "2", appId: "excluded" },
  }),
  showModal() {},
  request(o) {
    requests.push(o);
    o.success({ statusCode: 204 });
  },
  async chooseMedia({ count }) {
    assert.equal(count, 9);
    return {
      tempFiles: [10 * 1024 * 1024, 10 * 1024 * 1024 - 1, 1].map((size, i) => ({
        size,
        tempFilePath: "img" + i,
      })),
    };
  },
  uploadFile(o) {
    assert.equal(o.header, undefined);
    uploads.push(o.filePath);
    if (fail && o.filePath === "img2") return o.fail({});
    o.success({ statusCode: 200, data: JSON.stringify({ id: o.filePath }) });
  },
};
await import("../miniprogram/dist/pages/submit/submit.js");
function open(options = {}) {
  const p = {
    ...definition,
    data: structuredClone(definition.data),
    renderer: "webview",
    setData(patch) {
      Object.assign(this.data, patch);
    },
  };
  p.onLoad(options);
  return p;
}
const change = (value) => ({ detail: { value } });
const p = open();
await p.submit();
assert.equal(requests.length, 0);
p.category(change("1"));
assert.equal(p.data.include, false);
assert.equal(calls, 0);
await p.previewInfo();
assert(p.data.previewOpen);
assert.deepEqual(
  p.data.groups.map((group) => group.rows.length),
  [5, 6, 7, 6],
);
const rows = p.data.groups.flatMap((group) => group.rows);
assert.equal(rows.find((row) => row.key === "screenWidth").display, "390 px");
assert.equal(rows.find((row) => row.key === "networkType").display, "Wi-Fi");
const preview = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
assert.equal(preview.renderer, "skyline");
assert.equal(preview.networkType, "wifi");
assert.equal(preview.pixelRatio, "3");
assert.equal(preview.safeAreaLeft, "0");
assert.equal(preview.safeAreaBottom, "810");
assert.equal(preview.windowHeight, "753");
assert.equal(preview.fontSizeScaleFactor, "1.2");
assert(!("signalStrength" in preview || "hasSystemProxy" in preview));
assert(!JSON.stringify(preview).includes("excluded"));
p.closePreview();
assert(!p.data.previewOpen);
assert(!p.data.include);
p.toggle(change(["yes"]));
p.setData({ title: "标题", content: "正文" });
await p.choose();
assert.deepEqual(p.data.paths, ["img1", "img2"]);
fail = true;
await p.submit();
assert.equal(requests.length, 0);
assert.equal(p.data.busy, false);
fail = false;
await p.submit();
assert.equal(calls, 1);
assert.deepEqual(uploads, ["img1", "img2", "img1", "img2"]);
assert.deepEqual(requests[0].data.images, p.data.paths);
assert.deepEqual(requests[0].header, {});
assert.deepEqual(requests[0].data.diagnostics, preview);
assert(!JSON.stringify(requests[0].data).includes("excluded"));
wx.getNetworkType = async () => {
  throw Error("unavailable");
};
wx.getWindowInfo = () => ({ screenWidth: 320, screenHeight: 600 });
const partial = open();
partial.category(change("1"));
await partial.previewInfo();
assert.equal(partial.data.groups.length, 3);
assert.equal((await partial.diagnostics()).networkType, "unknown");
assert(!("safeAreaWidth" in (await partial.diagnostics())));
const changing = open();
changing.category(change("1"));
const late = changing.previewInfo();
changing.category(change("0"));
await late;
assert(!changing.data.previewOpen);
assert(!changing.data.reading);
const other = open();
other.category(change("1"));
other.toggle(change(["yes"]));
other.category(change("2"));
assert(!other.data.include);
other.setData({ title: "建议", content: "其他" });
await other.submit();
assert.equal(requests[1].data.kind, "other");
assert(!("photoCredit" in requests[1].data));
assert(!("diagnostics" in requests[1].data));
const cat = open({ type: "cat" });
cat.radio(change("unknown"));
await cat.submit();
assert.equal(requests.length, 2);
cat.setData({ location: "图书馆" });
await cat.submit();
assert.equal(requests[2].data.kind, "unknown");
assert(!("photoCredit" in requests[2].data));
const credited = open({ type: "cat" });
credited.setData({
  location: "北门",
  photoCredit: "  拍猫同学  ",
  contact: "private",
  paths: ["img1"],
});
await credited.submit();
assert.equal(requests[3].data.photoCredit, "拍猫同学");
assert.equal(requests[3].data.contact, "private");
assert.deepEqual(requests[3].data.images, ["img1"]);
assert(!("diagnostics" in requests[2].data));
console.log("匿名反馈、诊断预览和同意、图片限制和失败重试、目击投稿检查通过");
