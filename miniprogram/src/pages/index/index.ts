import {
  appearance,
  get,
  image,
  refresh,
  school,
  validId,
  type CatPage,
} from "../../api";

type Card = CatPage["items"][number];
function describe(card: Card) {
  const config = school();
  return {
    ...card,
    src: image(card.coverId, "card"),
    campus: config?.campuses.find((c) => c.id === card.campusId)?.name || "",
    coat:
      config?.coatColors.find((c) => c.code === card.coatColor)?.label || "",
  };
}
Page({
  data: {
    name: "校猫志",
    style: "",
    schoolName: "",
    logo: "",
    configError: false,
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
  onLoad() {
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
    this.setData({
      ...appearance(),
      schoolName: c?.schoolName || "",
      logo: c?.logoId ? image(c.logoId, "logo") : "",
      campuses,
      coats,
      campus: Math.max(0, campus),
      coat: Math.max(0, coat),
      configError: false,
    });
    if (campus < 0 || coat < 0) this.reset();
    else
      d.items.forEach((item, i) => {
        const labels = describe(item);
        if (item.campus !== labels.campus || item.coat !== labels.coat)
          this.setData({ ["items[" + i + "]"]: labels });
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
  reset(debounce = false) {
    clearTimeout(this.timer);
    ++this.sequence;
    this.setData({ items: [], cursor: "", more: "", state: "loading" });
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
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
        if (cards.some((card) => !card.campus || !card.coat)) this.config();
      })
      .catch(() => {
        if (seq === this.sequence)
          this.setData(first ? { state: "error" } : { more: "error" });
      });
  },
  retry() {
    this.reset();
  },
  onReachBottom() {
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
