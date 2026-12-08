import {
  appearance,
  get,
  image,
  imageLink,
  navigationMetrics,
  refresh,
  school,
  validId,
  type CatPage,
} from "../../api";
import { base } from "../../env";

type Card = CatPage["items"][number];
const lanCovers = base.startsWith("http://");
function cardLabels(card: Card) {
  const config = school();
  return {
    campus: config?.campuses.find((c) => c.id === card.campusId)?.name || "",
    coat:
      config?.coatColors.find((c) => c.code === card.coatColor)?.label || "",
  };
}
function describe(card: Card) {
  return {
    ...card,
    ...cardLabels(card),
    src: card.coverUrl || (lanCovers ? "" : image(card.coverId, "card")),
    retried: false,
  };
}
Page({
  data: {
    name: "校猫志",
    style: "",
    schoolName: "",
    logo: "",
    navTop: 24,
    navHeight: 44,
    scrollTop: 0,
    configError: false,
    lanCovers,
    items: [] as ReturnType<typeof describe>[],
    campuses: [{ id: "", name: "全部校区" }],
    coats: [{ code: "", label: "全部花色" }],
    campus: 0,
    coat: 0,
    keyword: "",
    state: "loading",
    cursor: "",
    more: "",
    id: "",
    direct: false,
  },
  sequence: 0,
  timer: 0,
  alive: true,
  coverBatch: 0,
  coverQueue: [] as { index: number; coverId: string }[],
  activeCovers: 0,
  logoRequest: "",
  scrollOffset: 0,
  onLoad() {
    this.coverQueue = [];
    this.setData(navigationMetrics());
    this.applyConfig();
    this.load(true);
  },
  onShow() {
    this.config();
  },
  onUnload() {
    this.alive = false;
    clearTimeout(this.timer);
    ++this.sequence;
    this.coverQueue = [];
  },
  config() {
    this.applyConfig();
    void refresh().then(
      () => {
        if (this.alive) this.applyConfig();
      },
      () => {
        if (this.alive) this.setData({ configError: true });
      },
    );
  },
  applyConfig() {
    const c = school(),
      d = this.data;
    const campuses = [d.campuses[0], ...(c?.campuses || [])],
      coats = [d.coats[0], ...(c?.coatColors || [])];
    const campus = campuses.findIndex((x) => x.id === d.campuses[d.campus].id);
    const coat = coats.findIndex((x) => x.code === d.coats[d.coat].code);
    const ossLogo = c?.imageProvider === "oss" && c.logoId;
    const logoRequest = ossLogo ? c.version + ":" + ossLogo : "";
    if (logoRequest !== this.logoRequest) {
      this.logoRequest = logoRequest;
      if (ossLogo)
        void imageLink(ossLogo, "logo").then(
          (logo) => {
            if (this.alive && this.logoRequest === logoRequest) this.setData({ logo });
          },
          () => {
            if (this.logoRequest === logoRequest) this.logoRequest = "";
          },
        );
      this.setData({ logo: "" });
    }
    this.setData({
      ...appearance(),
      schoolName: c?.schoolName || "",
      ...(ossLogo ? {} : { logo: c?.logoId ? image(c.logoId, "logo") : "" }),
      campuses,
      coats,
      campus: Math.max(0, campus),
      coat: Math.max(0, coat),
      configError: false,
    });
    if (campus < 0 || coat < 0) this.reset();
    else
      d.items.forEach((item, i) => {
        const labels = cardLabels(item);
        if (item.campus !== labels.campus || item.coat !== labels.coat)
          this.setData({ ["items[" + i + "]"]: { ...item, ...labels } });
      });
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ keyword: e.detail.value });
    this.reset(true);
  },
  selectCampus(e: WechatMiniprogram.PickerChange) {
    this.setData({ campus: Number(e.detail.value) });
    this.reset();
  },
  selectCoat(e: WechatMiniprogram.PickerChange) {
    this.setData({ coat: Number(e.detail.value) });
    this.reset();
  },
  clear() {
    this.setData({ keyword: "", campus: 0, coat: 0 });
    this.reset();
  },
  scroll(e: WechatMiniprogram.CustomEvent<{ scrollTop: number }>) {
    this.scrollOffset = e.detail.scrollTop;
  },
  reset(debounce = false) {
    clearTimeout(this.timer);
    ++this.sequence;
    ++this.coverBatch;
    this.coverQueue = [];
    this.setData(
      { items: [], cursor: "", more: "", state: "loading", scrollTop: this.scrollOffset },
      () => {
        if (this.alive) this.setData({ scrollTop: 0 });
      },
    );
    if (debounce) this.timer = setTimeout(() => this.load(true), 280);
    else this.load(true);
  },
  load(first: boolean) {
    const d = this.data;
    if (!first && (!d.cursor || d.more === "loading")) return;
    const seq = ++this.sequence;
    const query = {
      q: d.keyword.trim(),
      campusId: d.campuses[d.campus].id,
      coatColor: d.coats[d.coat].code,
      cursor: first ? "" : d.cursor,
    };
    const params = Object.entries(query)
      .filter(([, v]) => v)
      .map(([k, v]) => k + "=" + encodeURIComponent(v))
      .join("&");
    if (!first) this.setData({ more: "loading" });
    void get<CatPage>("/cats?" + params)
      .then((r) => {
        if (seq !== this.sequence) return;
        if (!first && r.status === 400) {
          this.reset();
          return;
        }
        if (r.status !== 200) throw Error();
        const cards = r.data.items.map(describe);
        const start = first ? 0 : d.items.length;
        const patch: Record<string, unknown> = {};
        if (first) patch.items = cards;
        else
          cards.forEach((card, i) => {
            patch["items[" + (d.items.length + i) + "]"] = card;
          });
        this.setData({
          ...patch,
          cursor: r.data.nextCursor || "",
          more: "",
          state:
            !first || cards.length ? "ready" : params ? "filtered" : "empty",
        });
        if (lanCovers) {
          cards.forEach(({ coverId, coverUrl }, i) => {
            if (!coverUrl) this.coverQueue.push({ index: start + i, coverId });
          });
          this.loadCovers();
        }
        if (cards.some((card) => !card.campus || !card.coat)) this.config();
      })
      .catch(() => {
        if (seq === this.sequence)
          this.setData(first ? { state: "error" } : { more: "error" });
      });
  },
  loadCovers() {
    // Use the native request path for LAN HTTP in both renderers.
    while (this.alive && this.activeCovers < 4 && this.coverQueue.length) {
      const { index, coverId } = this.coverQueue.shift()!;
      const batch = this.coverBatch;
      ++this.activeCovers;
      wx.request<ArrayBuffer>({
        url: image(coverId, "card"),
        responseType: "arraybuffer",
        timeout: 10000,
        success: ({ statusCode, data }) => {
          if (!this.alive || batch !== this.coverBatch) return;
          const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : [];
          if (statusCode === 200 && bytes[0] === 0xff && bytes[1] === 0xd8) {
            this.setData({
              ["items[" + index + "].src"]:
                "data:image/jpeg;base64," + wx.arrayBufferToBase64(data),
            });
          } else {
            console.warn("局域网封面响应无效", coverId, statusCode);
          }
        },
        fail: ({ errMsg }) => {
          if (this.alive && batch === this.coverBatch)
            console.warn("局域网封面加载失败", coverId, errMsg);
        },
        complete: () => {
          --this.activeCovers;
          this.loadCovers();
        },
      });
    }
  },
  coverError(e: WechatMiniprogram.CustomEvent) {
    const index = Number(e.currentTarget.dataset.index);
    const card = this.data.items[index];
    if (!card?.coverUrl || card.retried || card.src !== e.currentTarget.dataset.src) return;
    const batch = this.coverBatch;
    this.setData({ ["items[" + index + "].retried"]: true, ["items[" + index + "].src"]: "" });
    void imageLink(card.coverId, "card").then(
      (src) => {
        if (this.alive && this.coverBatch === batch)
          this.setData({ ["items[" + index + "].src"]: src });
      },
      () => {},
    );
  },
  retry() {
    this.reset();
  },
  reachBottom() {
    if (this.data.more !== "error") this.load(false);
  },
  next() {
    this.load(false);
  },
  openCat(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({
      url: "/pages/cat/detail?id=" + e.currentTarget.dataset.id,
    });
  },
  toggle() {
    this.setData({ direct: !this.data.direct });
  },
  inputId(e: WechatMiniprogram.Input) {
    this.setData({ id: e.detail.value.trim() });
  },
  open() {
    if (!validId(this.data.id)) {
      wx.showToast({ title: "请输入完整的档案 ID", icon: "none" });
      return;
    }
    wx.navigateTo({ url: "/pages/cat/detail?id=" + this.data.id });
  },
});
