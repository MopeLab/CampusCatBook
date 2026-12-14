import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import f from "../docs/examples.json" with { type: "json" };

const { contrast, palette, presets } =
  await import("../miniprogram/dist/theme.js");
for (const { color, theme } of [
  ...presets,
  ...["#ffffff", "#000000", "#777777", "#00FF00", "#FF00FF"].map((color) => ({
    color,
    theme: "warm",
  })),
]) {
  const p = palette(color, theme);
  assert.equal(p.accent, color.toUpperCase());
  assert.ok(contrast(p.accent, p.onAccent) >= 4.5);
  for (const bg of [p.paper, p.surface, p.accentSoft]) {
    for (const fg of [p.muted, p.ink, p.accentStrong])
      assert.ok(contrast(bg, fg) >= 4.5, [color, bg, fg].join(" "));
  }
}
assert.deepEqual(palette("invalid"), palette());

const project = JSON.parse(
  readFileSync(
    new URL("../miniprogram/dist/project.config.json", import.meta.url),
    "utf8",
  ),
);
assert.equal(project.setting.compileWorklet, true);
assert.deepEqual(project.packOptions.include, [
  { type: "folder", value: "assets/covers" },
  { type: "folder", value: "assets/status" },
]);
for (const { code } of f.config.coatColors) {
  const jpg = readFileSync(
    new URL(`../miniprogram/dist/assets/covers/${code}.jpg`, import.meta.url),
  );
  assert.deepEqual([...jpg.subarray(0, 2)], [0xff, 0xd8]);
}
const { lifeStatuses } = await import("../miniprogram/dist/cat-status.js");
for (const { icon } of Object.values(lifeStatuses)) {
  const png = readFileSync(
    new URL(`../miniprogram/dist${icon}`, import.meta.url),
  );
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
}

const requests = [];
let page;
globalThis.getCurrentPages = () => [page];
globalThis.wx = {
  request(r) {
    requests.push(r);
    return {
      abort() {
        r.aborted = true;
        r.fail({ errMsg: "request:fail abort" });
      },
    };
  },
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
let detailComponent;
globalThis.Component = (definition) => {
  detailComponent = definition;
};
function mountDetail(props) {
  const { methods, data, lifetimes, pageLifetimes } = detailComponent;
  Page({
    ...methods,
    data: { ...structuredClone(data), ...props },
    onShow: pageLifetimes.show,
    onHide: pageLifetimes.hide,
    onUnload: lifetimes.detached,
  });
  lifetimes.attached.call(page);
}
await import("../miniprogram/dist/pages/cat/detail.js");
await import("../miniprogram/dist/components/cat-detail/cat-detail.js");
const ok = (r, data, statusCode = 200) =>
  r.success({ statusCode, data, header: { ETag: '"1"' } });
const { openCatDetail } = await import("../miniprogram/dist/cat-route.js");
const detailPage = page;
let navigation;
wx.navigateTo = (options) => {
  navigation = options;
  options.complete();
};
const src = "data:image/jpeg;base64,/9j/2Q==";
openCatDetail({ ...f.page.items[0], src, coat: "橘系" });
assert(!navigation.url.includes(src));
page.onLoad(
  Object.fromEntries(
    new URL(navigation.url, "https://example.test").searchParams,
  ),
);
assert.equal(page.data.catId, f.details[0].id);
mountDetail(page.data);
assert.equal(page.data.thumbnail, src);
assert.equal(page.data.preview.name, "团子");
assert.equal(page.data.configPending, true);
assert.equal(page.data.coat, "橘系");
assert.equal(page.data.showAdoptable, true);
assert.equal(page.data.lifeStatusLabel, "健康");
assert.equal(page.data.lifeStatusIcon, lifeStatuses.healthy.icon);
const edgeEvents = [];
page.triggerEvent = (name) => edgeEvents.push(name);
const touchAt = (clientX, clientY, identifier = 1) => ({
  identifier,
  clientX,
  clientY,
});
const startTouch = (x, y) => page.edgeTouchStart({ touches: [touchAt(x, y)] });
const endTouch = (x, y) =>
  page.edgeTouchEnd({ touches: [], changedTouches: [touchAt(x, y)] });
startTouch(6, 200);
endTouch(90, 202);
page.setData({ edgeBack: true });
startTouch(80, 200);
endTouch(160, 202);
startTouch(6, 200);
endTouch(35, 202);
startTouch(6, 200);
page.edgeTouchMove({ touches: [touchAt(10, 240)] });
endTouch(92, 242);
startTouch(6, 200);
page.cancelEdgeTouch();
endTouch(92, 202);
startTouch(6, 200);
page.edgeTouchMove({ touches: [touchAt(30, 201), touchAt(50, 212, 2)] });
endTouch(96, 202);
assert.deepEqual(edgeEvents, []);
startTouch(6, 200);
page.edgeTouchMove({ touches: [touchAt(46, 205)] });
endTouch(92, 208);
assert.deepEqual(edgeEvents, ["close"]);
const [config, detail] = requests.splice(0);
ok(detail, null, 503);
await tick();
assert.equal(page.data.state, "error");
assert.match(page.data.errorMessage, /服务繁忙/);
assert.equal(page.data.thumbnail, src);
assert.equal(page.data.preview.name, "团子");
page.load();
const related = {
  targetCatId: f.details[1].id,
  name: f.details[1].name,
  type: "mother",
};
const playmate = {
  targetCatId: "00000000-0000-4000-8000-000000000091",
  name: "煤球",
  type: "playmate",
};
const custom = {
  targetCatId: "00000000-0000-4000-8000-000000000092",
  name: "乌龙",
  type: "custom",
  label: "饭搭子",
};
ok(requests.shift(), {
  ...f.details[0],
  relations: [related, playmate, custom],
});
await tick();
assert.equal(page.data.state, "ready");
assert.equal(page.data.cat.name, "团子");
assert.equal(page.data.configPending, true);
assert.equal(page.data.revealDetail, true);
assert.equal(page.data.coat, "橘系");
assert.equal(page.data.neuterStatusLabel, "已绝育");
assert.equal(page.data.genderLabel, "母");
assert.equal(page.data.cat.adoptable, true);
assert.equal(page.data.cat.neuterDate, "2026-11-18");
assert.equal(page.data.cat.notes, "需要一点时间熟悉新环境。");
assert.equal(page.data.cat.location, "图书馆南侧");
assert.equal(page.data.cat.temperament, "亲人不可抱");
assert.deepEqual(
  page.data.relations.map(({ label }) => label),
  ["母亲", "玩伴", "饭搭子"],
);
assert.equal(page.data.relations[0].src, "/assets/covers/unknown.jpg");
page.related({ currentTarget: { dataset: { id: related.targetCatId } } });
assert.equal(navigation.url, "/pages/cat/detail?id=" + related.targetCatId);
assert(page.data.photos[0].requested);
assert(!page.data.photos[1].requested);
page.changePhoto({ detail: { current: 1 } });
assert.equal(page.data.slide, 1);
assert.equal(page.data["photos[1].requested"], true);
config.fail();
await tick();
assert(page.data.configError);
assert.equal(page.data.configPending, false);
page.config();
assert.equal(page.data.configPending, true);
ok(requests.shift(), f.config);
await tick();
assert.equal(page.data.campus, "东校区");
assert.equal(page.data.configPending, false);
const share = page.share();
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
assert(stale.aborted);
ok(cached, null, 304);
ok(requests.shift(), null, 404);
ok(stale, f.details[0]);
await tick();
assert.equal(page.data.state, "hidden");
assert.equal(page.data.cat, null);
assert.equal(page.data.lifeStatusLabel, "");
assert.equal(page.data.lifeStatusIcon, "");
assert.equal(page.data.preview, null);
assert.equal(page.data.thumbnail, "");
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
  coverId: null,
  photoIds: [],
});
await tick();
assert.equal(page.data.state, "ready");
assert.deepEqual(page.data.photos, []);
assert.equal(page.data.cover, "/assets/covers/orange.jpg");
assert.equal(page.share().imageUrl, page.data.cover);
assert.equal(requests.length, 0);
page.onUnload();
mountDetail({ catId: f.details[1].id });
const [adoptedConfig, adoptedDetail] = requests.splice(0);
ok(adoptedConfig, null, 304);
ok(adoptedDetail, f.details[1]);
await tick();
assert.equal(page.data.lifeStatusLabel, "送养");
assert.equal(page.data.neuterStatusLabel, "未知");
assert.equal(page.data.genderLabel, "");
assert.equal(page.data.cat.adoptable, undefined);
assert.equal(page.data.cat.neuterDate, undefined);
assert.equal(page.data.cat.notes, undefined);
assert.equal(page.data.cat.location, undefined);
assert.equal(page.data.cat.temperament, undefined);
assert.equal(page.data.lifeStatusIcon, lifeStatuses.adopted.icon);
assert.equal(page.data.statusDateLabel, "送养日期");
assert.equal(page.data.cat.statusDate, "2026-11-20");
assert.equal(page.data.cat.statusNote, undefined);
assert.deepEqual(page.data.cat.customFields, [
  { label: "体重", value: "5 kg" },
]);
page.onUnload();
console.log("详情并行加载、缓存、迟到响应和不可见状态检查通过");
await import("../miniprogram/dist/pages/categories/categories.js");
page.onLoad();
page.onShow();
const old = requests.shift();
assert.equal(page.data.configPending, false);
assert.equal(page.data.coatsKnown, false);
ok(requests.shift(), null, 304);
const [orangeCoat, unknownCoat] = f.page.availableCoats;
const coatCodes = () => page.data.coats.map(({ code }) => code);
assert.equal(new URL(old.url).searchParams.get("includeCoats"), "true");
assert.equal(new URL(old.url).searchParams.get("statusGroup"), "on-campus");
assert.deepEqual(coatCodes(), [""]);
page.selectCampus({ detail: { value: 1 } });
assert(old.aborted);
const east = requests.shift();
assert.equal(
  new URL(east.url).searchParams.get("campusId"),
  f.page.items[0].campusId,
);
ok(east, {
  items: [f.page.items[0]],
  nextCursor: "abc",
  availableCoats: [orangeCoat],
});
ok(old, f.page);
await tick();
assert.equal(page.data.items.length, 1);
assert.equal(page.data.items[0].showAdoptable, true);
assert.deepEqual(coatCodes(), ["", "orange"]);
assert.match(page.data.items[0].src, /^https:.*\/card$/);
page.next();
page.reachBottom();
const continuation = requests.shift();
assert.equal(new URL(continuation.url).searchParams.has("includeCoats"), false);
assert.equal(
  new URL(continuation.url).searchParams.get("statusGroup"),
  "on-campus",
);
continuation.fail();
await tick();
assert.equal(page.data.more, "error");
assert.equal(page.data.coatsKnown, true);
assert.equal(page.data.state, "ready");
assert.equal(page.data.cursor, "abc");
page.onShow();
ok(requests.shift(), null, 304);
await tick();
assert.equal(page.data.items[0].campus, "东校区");
assert.equal(page.data.cursor, "abc");
assert.equal(requests.length, 0);
page.renderer = "skyline";
const card = page.data.items[0];
const cardTap = { currentTarget: { dataset: { id: card.id } } };
card.src = "";
const sourceRect = { left: 12, top: 380, bottom: 490, width: 170, height: 110 };
const landingRect = {
  left: 32,
  top: 130,
  bottom: 330,
  width: 330,
  height: 200,
};
const viewport = { top: 95, bottom: 790 };
wx.createSelectorQuery = () => ({
  select() {
    return { boundingClientRect() {} };
  },
  exec(callback) {
    callback([sourceRect, landingRect]);
  },
});
const interruptedFrame = { ...landingRect, left: 22, top: 250, width: 250 };
page.selectComponent = () => ({
  coverRects: async () => ({
    media: landingRect,
    frame: interruptedFrame,
    viewport,
  }),
});
wx.canIUse = (name) => name === "page-container";
navigation = undefined;
page.openCat(cardTap);
page.openCat(cardTap);
await tick();
assert.equal(navigation, undefined);
assert.equal(page.data.archive.id, card.id);
await page.closeArchive();
assert.equal(page.data.archiveLeaving, true);
page.archiveMotionEnd();
assert.equal(page.data.archive, null);
wx.getStorageSync = (key) => (key === "reduce-motion" ? true : undefined);
page.openCat(cardTap);
await tick();
assert.equal(navigation, undefined);
assert.equal(page.data.archive.id, card.id);
await page.closeArchive();
assert.equal(page.data.archiveLeaving, true);
page.archiveMotionEnd();
assert.equal(page.data.archive, null);
wx.getStorageSync = () => undefined;
page.scroll({ detail: { scrollTop: 480 } });
page.clear();
assert.equal(page.data.scrollTop, 0);
ok(requests.shift(), { items: [], nextCursor: null, availableCoats: [] });
await tick();
assert.equal(page.data.state, "empty");
assert.deepEqual(coatCodes(), [""]);
const selectCoat = (code) =>
  page.selectCoat({ currentTarget: { dataset: { code } } });
selectCoat("orange");
assert.equal(requests.length, 0);
page.retry();
ok(requests.shift(), f.page);
await tick();
selectCoat("orange");
const filtered = requests.shift();
assert.equal(new URL(filtered.url).searchParams.get("coatColor"), "orange");
ok(filtered, {
  items: [],
  nextCursor: null,
  availableCoats: f.page.availableCoats,
});
await tick();
assert.equal(page.data.state, "filtered");
page.setData({ keyword: "团" });
page.clearKeyword();
const clearedSearch = requests.shift();
assert.equal(page.data.keyword, "");
assert.equal(
  new URL(clearedSearch.url).searchParams.get("coatColor"),
  "orange",
);
ok(clearedSearch, { ...f.page, items: [] });
await tick();
assert.deepEqual(coatCodes(), ["", "orange", "unknown"]);
page.retry();
ok(requests.shift(), {
  items: [],
  nextCursor: null,
  availableCoats: [unknownCoat],
});
await tick();
assert.equal(page.data.coat, "");
assert.deepEqual(coatCodes(), ["", "unknown"]);
const afterRemoval = requests.shift();
assert.equal(new URL(afterRemoval.url).searchParams.has("coatColor"), false);
ok(afterRemoval, {
  items: [{ ...f.page.items[1], adoptable: true }],
  nextCursor: null,
  availableCoats: [unknownCoat],
});
await tick();
assert.equal(page.data.items[0].showAdoptable, false);
selectCoat("unknown");
const staleSelection = requests.shift();
page.selectCampus({ detail: { value: 1 } });
assert(staleSelection.aborted);
assert.equal(page.data.coat, "");
assert.deepEqual(coatCodes(), [""]);
const weakNetwork = requests.shift();
weakNetwork.fail();
await tick();
assert.equal(page.data.state, "error");
assert.deepEqual(coatCodes(), [""]);
page.retry();
ok(requests.shift(), {
  items: [f.page.items[0]],
  nextCursor: null,
  availableCoats: [orangeCoat],
});
await tick();
assert.deepEqual(coatCodes(), ["", "orange"]);
assert.equal(page.data.state, "ready");
const { openCatalogSearch, takeCatalogSearchFocus } =
  await import("../miniprogram/dist/catalog-search.js");
const tabSwitches = [];
wx.switchTab = (options) => tabSwitches.push(options);
openCatalogSearch();
openCatalogSearch();
assert.equal(tabSwitches.length, 1);
assert.equal(tabSwitches[0].url, "/pages/categories/categories");
page.setData({ keyword: "团", coat: "orange" });
page.changeStatus({ detail: { value: 2 } });
const graduated = requests.shift();
assert.equal(
  new URL(graduated.url).searchParams.get("statusGroup"),
  "graduated",
);
assert.equal(page.data.cursor, "");
page.scroll({ detail: { scrollTop: 360 } });
page.onShow();
const homeResults = requests.shift();
assert(graduated.aborted);
assert(!new URL(homeResults.url).searchParams.has("statusGroup"));
ok(homeResults, {
  items: [f.page.items[0]],
  nextCursor: null,
  availableCoats: [orangeCoat],
});
ok(graduated, f.page);
ok(requests.shift(), null, 304);
await tick();
assert.equal(page.data.scrollTop, 0);
assert.equal(page.data.searchFocus, true);
assert.equal(page.data.keyword, "团");
assert.equal(page.data.coat, "orange");
assert.equal(page.data.statusIndex, 0);
assert.deepEqual(
  page.data.items.map(({ id }) => id),
  [f.page.items[0].id],
);
page.onSearchFocus();
assert.equal(page.data.searchActive, true);
page.onHide();
assert.equal(page.data.searchFocus, false);
assert.equal(page.data.searchActive, false);
tabSwitches[0].complete();
page.onShow();
page.onTabItemTap();
ok(requests.shift(), null, 304);
const manual = requests.shift();
assert.equal(new URL(manual.url).searchParams.get("statusGroup"), "on-campus");
ok(manual, {
  items: [f.page.items[0]],
  nextCursor: null,
  availableCoats: [orangeCoat],
});
await tick();
assert.equal(page.data.searchFocus, false);
wx.showToast = () => {};
openCatalogSearch();
tabSwitches[1].fail();
tabSwitches[1].complete();
assert.equal(takeCatalogSearchFocus(), false);
page.onUnload();
console.log("分类筛选、续页失败、返回位置、首页搜索聚焦和分享路径检查通过");

const { today } = await import("../miniprogram/dist/daily.js");
// 真机可能从模块初始化时就没有 Intl，单独加载以避开模块缓存。
const library = { exports: {}, Intl: undefined };
runInNewContext(
  readFileSync(
    new URL("../miniprogram/dist/solarlunar.js", import.meta.url),
    "utf8",
  ),
  library,
);
const phone = {
  exports: {},
  Intl: undefined,
  require(path) {
    assert.equal(path, "./solarlunar");
    return library.exports;
  },
};
runInNewContext(
  readFileSync(
    new URL("../miniprogram/dist/daily.js", import.meta.url),
    "utf8",
  ),
  phone,
);
for (const [instant, expected] of [
  ["2026-12-14T04:00:00Z", "十一月初六"],
  ["2026-02-16T15:59:59Z", "腊月廿九"],
  ["2026-02-16T16:00:00Z", "正月初一"],
  ["2025-07-25T04:00:00Z", "闰六月初一"],
]) {
  assert.equal(
    phone.exports.today(Date.parse(instant)).lunar,
    expected,
    instant,
  );
}
const beforeNewYear = today(Date.parse("2026-02-16T15:59:59Z"));
const newYear = today(Date.parse("2026-02-16T16:00:00Z"));
assert.equal(beforeNewYear.untilMidnight, 1000);
assert.equal(newYear.key, "2026-02-17");
assert.equal(newYear.solar, "2月17日");
assert.equal(newYear.lunar, "正月初一");
assert.notEqual(newYear.good, beforeNewYear.good);
assert.notEqual(newYear.avoid, beforeNewYear.avoid);
const sameDay = today(Date.parse("2026-02-17T12:00:00Z"));
assert.equal(sameDay.good, newYear.good);
assert.equal(sameDay.avoid, newYear.avoid);
for (let day = 1; day <= 31; day++) {
  const { good, avoid } = today(Date.UTC(2026, 0, day));
  for (const row of [good, avoid]) {
    const entries = row.split(" · ");
    assert.equal(entries.length, 2);
    assert.equal(new Set(entries).size, 2);
    assert(entries.every(Boolean));
  }
}
assert.equal(today(Date.parse("2025-07-25T04:00:00Z")).lunar, "闰六月初一");

const homeStorage = new Map();
wx.getStorageSync = (key) => homeStorage.get(key);
wx.setStorageSync = (key, value) =>
  homeStorage.set(key, structuredClone(value));

await import("../miniprogram/dist/pages/index/index.js");
page.onLoad();
page.onShow();
page.openSearch();
assert.equal(tabSwitches[2].url, "/pages/categories/categories");
assert.equal(takeCatalogSearchFocus(), true);
tabSwitches[2].complete();
const [homeConfig, homeCats] = requests.splice(0);
assert.match(homeCats.url, /\/cats\/today$/);
const notice = {
  title: "请保持安静",
  body: [
    { text: "这是" },
    { text: "粗体，", marks: ["bold"] },
    { text: "斜体，", marks: ["italic"] },
    { text: "下划线，", marks: ["underline"] },
    { text: "删除线\n", marks: ["strike"] },
    {
      text: "这是大杂烩",
      marks: ["bold", "italic", "underline", "strike"],
    },
    { text: "\n\nA < B & C" },
  ],
};
const logoId = "4a5bf129-5e62-4cd3-b8cf-89f6f77f548c";
wx.arrayBufferToBase64 = (bytes) => Buffer.from(bytes).toString("base64");
assert.equal(page.data.notice, null);
assert.equal(page.data.logo, "");
ok(homeConfig, { ...f.config, notice, logoId, imageProvider: "oss" });
const feature = (cat) => ({ date: page.data.calendar.key, cat });
ok(homeCats, feature(f.page.items[0]));
await tick();
assert.equal(page.data.configPending, false);
assert.equal(page.data.logoPending, true);
assert.equal(page.data.coverPending, true);
const logoRequest = requests.shift();
assert.match(logoRequest.url, new RegExp(`/media/${logoId}/logo$`));
const logoBytes = Uint8Array.of(0x89, 0x50, 0x4e, 0x47).buffer;
ok(logoRequest, logoBytes);
await tick();
assert.equal(page.data.logo, "data:image/png;base64,iVBORw==");
assert.equal(page.data.logoPending, false);
page.coverLoaded({ currentTarget: { dataset: { src: "stale" } } });
assert.equal(page.data.coverPending, true);
page.coverLoaded({
  currentTarget: { dataset: { src: page.data.featured.src } },
});
assert.equal(page.data.coverPending, false);
const { cachedLogo, loadLogo } =
  await import("../miniprogram/dist/school-logo.js");
assert.equal(await loadLogo(logoId), cachedLogo(logoId));
assert.equal(requests.length, 0);
assert.equal(page.data.state, "ready");
assert.equal(page.data.notice.title, notice.title);
const noticeLines = page.data.notice.nodes.map(
  (node) => node.children[0].children,
);
assert.deepEqual(
  noticeLines.map((line) =>
    line.map((run) => run.text ?? run.children[0].text).join(""),
  ),
  [
    "这是粗体，斜体，下划线，删除线",
    "这是大杂烩",
    "&nbsp;",
    "A &lt; B &amp; C",
  ],
);
assert.deepEqual(
  noticeLines[0].map((run) => run.attrs?.style),
  [
    undefined,
    "font-weight:700",
    "font-style:italic",
    "text-decoration:underline",
    "text-decoration:line-through",
  ],
);
assert.equal(
  noticeLines[1][0].attrs.style,
  "font-weight:700;font-style:italic;text-decoration:line-through",
);
const extraUnderlines = page.data.notice.underlines;
assert.equal(extraUnderlines.length, noticeLines.length);
assert.equal(
  extraUnderlines[1].children[0].children[0].attrs.style,
  "font-weight:700;font-style:italic;text-decoration:underline solid #4C5F58",
);
assert.equal(page.data.featured.campus, f.config.campuses[0].name);
assert.equal(page.data.featured.showAdoptable, true);
assert.match(page.data.featured.src, /\/card$/);
page.selectComponent = () => ({ coverRects: async () => null });
navigation = undefined;
page.openFeatured();
await tick();
assert.equal(page.data.archive.id, f.page.items[0].id);
assert.equal(navigation, undefined);
await page.closeArchive();
assert.equal(page.data.archiveLeaving, true);
page.archiveMotionEnd();
assert.equal(page.data.archive, null);
wx.canIUse = () => false;
page.openFeatured();
assert.equal(
  new URL(navigation.url, "https://example.test").searchParams.get("id"),
  f.page.items[0].id,
);
const signedFeatured = page.loadFeatured();
const coverUrl = "https://oss.example.test/cover.jpg?signature=temporary";
ok(requests.shift(), feature({ ...f.page.items[0], coverUrl }));
await signedFeatured;
assert.equal(page.data.featured.src, coverUrl);

// A fresh page can render today's card before the first request returns.
page.setData({ featured: null, state: "loading" });
const offlineFeatured = page.loadFeatured();
await page.loadFeatured();
assert.equal(requests.length, 1);
assert.equal(page.data.featured.id, f.page.items[0].id);
assert.equal(page.data.featured.showAdoptable, true);
assert.match(page.data.featured.src, /\/card$/);
ok(requests.shift(), {}, 503);
await offlineFeatured;
assert.equal(page.data.state, "ready");
assert.equal(page.data.featured.id, f.page.items[0].id);

const emptyFeatured = page.loadFeatured();
ok(requests.shift(), feature(null));
await emptyFeatured;
assert.equal(page.data.featured, null);
assert.equal(page.data.state, "empty");

const featuredWithoutPhoto = page.loadFeatured();
ok(requests.shift(), feature({ ...f.page.items[0], coverId: null }));
await featuredWithoutPhoto;
assert.equal(page.data.featured.src, "/assets/covers/orange.jpg");
assert.equal(page.data.coverPending, false);

// Even with a saved card, a different date starts empty and can be retried.
const calendar = page.data.calendar;
page.setData({ calendar: beforeNewYear, featured: null, state: "loading" });
const nextDay = page.loadFeatured();
const lateFeatured = requests.shift();
assert.equal(page.data.featured, null);
page.cancelFeatured();
ok(lateFeatured, { date: calendar.key, cat: f.page.items[0] });
await nextDay;
assert(lateFeatured.aborted);
assert.equal(page.data.featured, null);
const noCache = page.loadFeatured();
requests.shift().fail({ errMsg: "request:fail timeout" });
await noCache;
assert.equal(page.data.state, "error");
page.setData({ calendar });
page.setData({ featured: null });
const { saveToday } = await import("../miniprogram/dist/api.js");
saveToday(feature(f.page.items[1]));
const outdatedFeatured = page.loadFeatured();
assert.equal(page.data.featured, null);
ok(requests.shift(), feature(f.page.items[1]));
await outdatedFeatured;
assert.equal(page.data.featured, null);
assert.equal(page.data.state, "error");
const retryFeatured = page.loadFeatured();
ok(requests.shift(), feature({ ...f.page.items[1], lifeStatus: "healthy" }));
await retryFeatured;
assert.equal(page.data.featured.id, f.page.items[1].id);
assert.equal(page.data.featured.showAdoptable, false);
assert.equal(requests.length, 0);

page.openCategories();
assert.equal(tabSwitches.at(-1).url, "/pages/categories/categories");
assert.equal(takeCatalogSearchFocus(), false);
const notices = [];
wx.showToast = ({ title }) => notices.push(title);
navigation = undefined;
const slowDraw = page.openRandom();
await page.openRandom();
assert.equal(page.data.randomLoading, true);
assert.equal(requests.length, 1);
assert.match(requests[0].url, /\/cats\/random$/);
requests.shift().fail({ errMsg: "request:fail timeout" });
await slowDraw;
assert.equal(page.data.randomLoading, false);
assert.equal(notices.at(-1), "抽选失败，请再试一次");
assert.equal(navigation, undefined);

const emptyDraw = page.openRandom();
ok(requests.shift(), null, 204);
await emptyDraw;
assert.equal(notices.at(-1), "还没有公开档案");
assert.equal(navigation, undefined);

const abandonedDraw = page.openRandom();
const abandonedRequest = requests.shift();
page.onHide();
assert(abandonedRequest.aborted);
ok(abandonedRequest, f.details[0]);
await abandonedDraw;
assert.equal(notices.length, 2);
assert.equal(navigation, undefined);

const drawn = page.openRandom();
ok(requests.shift(), f.details[0]);
await drawn;
assert.equal(page.data.randomLoading, false);
page.onUnload();
page = detailPage;
page.onLoad(
  Object.fromEntries(
    new URL(navigation.url, "https://example.test").searchParams,
  ),
);
mountDetail(page.data);
page.onShow();
assert.equal(page.data.state, "ready");
assert.equal(page.data.cat.id, f.details[0].id);
assert.equal(page.data.revealDetail, false);
assert(page.data.photos[0].requested);
assert(!page.data.photos[1].requested);
assert.equal(page.share().path, "/pages/cat/detail?id=" + f.details[0].id);
assert.equal(requests.length, 1);
assert.match(requests[0].url, /\/config$/);
requests.shift().fail({ errMsg: "request:fail timeout" });
await tick();
assert.equal(page.data.state, "ready");
page.onUnload();
console.log("小黄历、首页分类入口、随机抽选及单次请求打开详情检查通过");

await import("../miniprogram/dist/pages/about/about.js");
page.onLoad();
page.onShow();
assert.equal(page.data.configPending, false);
assert.equal(page.data.revealCopy, false);
assert.equal(page.data.about.title, f.config.about.title);
assert.equal(
  page.data.about.nodes[0].children[0].children[0].children[0].text,
  "校猫志",
);
assert.deepEqual(page.data.about.underlines, []);
requests.shift().fail({ errMsg: "request:fail timeout" });
await tick();
assert.equal(page.data.about.title, f.config.about.title);
page.onShow();
ok(requests.shift(), {
  ...f.config,
  aboutLogoId: logoId,
  about: { title: "关于猫协", body: [] },
});
await tick();
assert.deepEqual(page.data.about, {
  title: "关于猫协",
  nodes: [],
  underlines: [],
});
assert.equal(page.data.logo, cachedLogo(logoId));
assert.equal(requests.length, 0);
page.onShow();
ok(requests.shift(), { ...f.config, aboutLogoId: null });
await tick();
assert.equal(page.data.logo, "");
console.log("展示卡片格式、换行、缓存与弱网回退检查通过");

const require = createRequire(import.meta.url);
// Cold launch with malformed storage. Today's card can arrive before its labels.
const homePath = "../miniprogram/dist/pages/index/index.js";
const apiPath = "../miniprogram/dist/api.js";
const logoPath = "../miniprogram/dist/school-logo.js";
const coldBase = "https://cold.example.invalid/api/v1";
require("../miniprogram/dist/env.js").base = coldBase;
homeStorage.set("school-v1:" + coldBase, {
  config: { ...f.config, campuses: [null] },
  etag: "obsolete",
});
homeStorage.set("school-logo-v1:" + coldBase, [null]);
for (const path of [homePath, apiPath, logoPath])
  delete require.cache[require.resolve(path)];
require(homePath);
page.onLoad();
page.onShow();
const [coldConfig, coldToday] = requests.splice(0);
assert.equal(coldConfig.header["If-None-Match"], undefined);
assert.equal(page.data.configPending, true);
assert.match(page.data.style, /#236552/);
ok(coldToday, feature({ ...f.page.items[0], coverId: null }));
await tick();
assert.equal(page.data.state, "ready");
assert.equal(page.data.configPending, true);
assert.equal(page.data.featured.campus, "");
coldConfig.fail();
await tick();
assert.equal(page.data.configPending, false);
assert.equal(page.data.name, "校猫志");
page.onShow();
const [recoverConfig, wrongDay] = requests.splice(0);
ok(recoverConfig, { ...f.config, logoId, primaryColor: "#AE3F57" });
ok(wrongDay, { date: "2000-01-01", cat: null });
await tick();
assert.equal(page.data.featured.campus, f.config.campuses[0].name);
assert.match(page.data.style, /#AE3F57/);
assert.equal(page.data.logoPending, true);
requests.shift().fail();
await tick();
assert.equal(page.data.logoPending, false);
page.onUnload();
delete require.cache[require.resolve(homePath)];
require(homePath);
page.onLoad();
page.onShow();
assert.equal(page.data.configPending, false);
assert.equal(page.data.revealBrand, false);
assert.equal(page.data.revealFeatured, false);
assert.equal(page.data.state, "ready");
assert.match(page.data.style, /#AE3F57/);
for (const pending of requests.splice(0)) pending.fail();
await tick();
assert.equal(page.data.state, "ready");
page.onUnload();
console.log("冷启动、损坏缓存、分段加载、跨日响应和离线主题回退检查通过");

// About content and logo settle independently, even if refresh changes logo IDs.
const aboutPath = "../miniprogram/dist/pages/about/about.js";
require("../miniprogram/dist/env.js").base =
  "https://about.example.invalid/api/v1";
for (const path of [aboutPath, apiPath, logoPath])
  delete require.cache[require.resolve(path)];
require(aboutPath);
page.onLoad();
page.onShow();
assert.equal(page.data.configPending, true);
requests.shift().fail();
await tick();
assert.equal(page.data.configPending, false);
assert.equal(page.data.about.title, "关于校猫志");
page.onShow();
ok(requests.shift(), {
  ...f.config,
  aboutLogoId: logoId,
  about: { title: "关于示例大学", body: [{ text: "欢迎" }] },
});
await tick();
assert.equal(page.data.configPending, false);
assert.equal(page.data.revealCopy, true);
assert.equal(page.data.about.title, "关于示例大学");
assert.equal(page.data.logoPending, true);
const lateLogo = requests.shift();
page.onShow();
ok(requests.shift(), { ...f.config, aboutLogoId: null });
await tick();
ok(lateLogo, logoBytes);
await tick();
assert.equal(page.data.logoPending, false);
assert.equal(page.data.logo, "");
page.onUnload();
console.log("关于卡片无缓存回退、正文先到和旧标识迟到检查通过");

const categoryPath = "../miniprogram/dist/pages/categories/categories.js";
const lanBase = "http://192.168.1.2:8090/api/v1";
require("../miniprogram/dist/env.js").base = lanBase;
delete require.cache[require.resolve("../miniprogram/dist/api.js")];
delete require.cache[require.resolve(categoryPath)];
wx.arrayBufferToBase64 = (bytes) => Buffer.from(bytes).toString("base64");
require(categoryPath);
page.onLoad();
page.onShow();
ok(requests.shift(), f.page);
await tick();
assert.deepEqual(
  page.data.items.map(({ src }) => src),
  ["", ""],
);
assert.equal(page.data.configPending, true);
assert.equal(page.data.coatsKnown, true);
const [schoolConfig, firstCover, staleCover] = requests.splice(0);
assert.deepEqual(coatCodes(), ["", "orange", "unknown"]);
assert.equal(page.data.items[0].coat, orangeCoat.label);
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
assert.equal(page.data.configPending, false);
page.clear();
assert.equal(page.data.coatsKnown, true);
ok(staleCover, jpeg);
await tick();
assert.equal(page.data["items[1].src"], undefined);
ok(requests.shift(), { items: [], nextCursor: null });
await tick();
assert.equal(page.data.state, "empty");
page.clear();
ok(requests.shift(), {
  items: [
    { ...f.page.items[0], coverId: null, coatColor: "gray" },
    {
      ...f.page.items[1],
      coverId: defaultCoverId,
      coverUrl: "https://example.test/old-placeholder.jpg",
    },
  ],
  nextCursor: null,
});
await tick();
assert.deepEqual(
  page.data.items.map(({ src }) => src),
  ["/assets/covers/gray.jpg", "/assets/covers/unknown.jpg"],
);
assert.equal(requests.length, 0);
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

const detailPath = "../miniprogram/dist/components/cat-detail/cat-detail.js";
delete require.cache[require.resolve(detailPath)];
require(detailPath);
mountDetail({ catId: f.details[0].id, preview: null });
const [ossConfig, ossDetail] = requests.splice(0);
ok(ossConfig, { ...f.config, imageProvider: "oss" });
const photoUrls = f.details[0].photoIds.map(
  (_, i) => `https://bucket.example.invalid/photo-${i}.jpg?signature=test`,
);
ok(ossDetail, {
  ...f.details[0],
  photoUrls,
  relations: [
    {
      ...related,
      coatColor: "calico",
      coverId: f.details[1].coverId,
      coverUrl: signedCover,
    },
  ],
});
await tick();
assert.deepEqual(
  page.data.photos.map(({ src }) => src),
  photoUrls,
);
assert.equal(page.data.relations[0].src, signedCover);
assert.equal(page.data.relations[0].fallback, "/assets/covers/calico.jpg");
assert.equal(requests.length, 0);
const coverFailure = page.relatedCoverError({
  currentTarget: { dataset: { i: 0, src: signedCover } },
});
const relatedLink = requests.shift();
assert.equal(
  relatedLink.url,
  `${lanBase}/media/${f.details[1].coverId}/card/link`,
);
page.data.relations[0] = page.data["relations[0]"];
assert.equal(page.data.relations[0].src, "/assets/covers/calico.jpg");
ok(relatedLink, { url: refreshed });
await coverFailure;
assert.equal(page.data["relations[0].src"], refreshed);

page.showDetail({
  ...f.details[0],
  relations: [
    { ...related, coverId: f.details[1].coverId },
    {
      ...related,
      targetCatId: f.details[0].id,
      coatColor: "gray",
    },
  ],
});
const relatedLan = `${lanBase}/media/${f.details[1].coverId}/card`;
assert.deepEqual(
  page.data.relations.map(({ src }) => src),
  [relatedLan, "/assets/covers/gray.jpg"],
);
const lanFailure = page.relatedCoverError({
  currentTarget: { dataset: { i: 0, src: relatedLan } },
});
const relatedImage = requests.shift();
assert.equal(relatedImage.url, relatedLan);
assert.equal(relatedImage.responseType, "arraybuffer");
page.data.relations[0] = page.data["relations[0]"];
ok(relatedImage, jpeg);
await lanFailure;
assert.equal(page.data["relations[0].src"], "data:image/jpeg;base64,/9j/2Q==");
console.log("OSS 分类和详情直接使用签名链接，失败帧向 API 刷新链接");

// A new gesture cancels the old reset. Hiding and detaching must release timers.
const calicoTimers = new Set();
let calico;
runInNewContext(
  readFileSync(
    new URL("../miniprogram/dist/components/calico/calico.js", import.meta.url),
    "utf8",
  ),
  {
    Component(definition) {
      calico = definition;
    },
    setTimeout(callback) {
      calicoTimers.add(callback);
      return callback;
    },
    clearTimeout(timer) {
      calicoTimers.delete(timer);
    },
  },
);
const mascot = {
  ...calico.methods,
  data: { ...calico.data },
  setData(patch) {
    Object.assign(this.data, patch);
  },
};
mascot.tap();
assert.equal(mascot.data.pose, "wink");
mascot.tap();
assert.equal(mascot.data.pose, "wave");
mascot.pet();
assert.equal(mascot.data.pose, "nuzzle");
assert.equal(calicoTimers.size, 1);
const [resetCat] = calicoTimers;
resetCat();
assert.equal(mascot.data.pose, "");
mascot.tap();
assert.equal(mascot.data.pose, "peek");
calico.pageLifetimes.hide.call(mascot);
assert.equal(mascot.data.pose, "");
assert.equal(calicoTimers.size, 0);
mascot.tap();
assert.equal(mascot.data.pose, "wink");
calico.lifetimes.detached.call(mascot);
assert.equal(calicoTimers.size, 0);
console.log("三花猫轻点轮换、长按、动作复位和离页清理检查通过");
