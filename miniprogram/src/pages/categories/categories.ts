import {
  appearance,
  cardImage,
  cardLabels,
  get,
  imageLink,
  lanCover,
  lanCovers,
  navigationMetrics,
  refresh,
  school,
  validId,
  type CatCard,
  type CatPage,
} from "../../api";
import {
  canAnimateCatRoute,
  coverFlightDuration,
  openCatDetail,
  registerCatRoute,
} from "../../cat-route";

function describe(card: CatCard) {
  return {
    ...card,
    ...cardLabels(card),
    src: cardImage(card),
    retried: false,
  };
}
Page({
  data: {
    style: "",
    navTop: 24,
    navHeight: 44,
    scrollTop: 0,
    configError: false,
    lanCovers,
    items: [] as ReturnType<typeof describe>[],
    campuses: [{ id: "", name: "全部校区" }],
    coats: [{ code: "", label: "所有" }],
    campus: 0,
    coat: 0,
    keyword: "",
    state: "loading",
    cursor: "",
    more: "",
    id: "",
    direct: false,
    flightId: "",
    flightSrc: "",
    flightStyle: "",
  },
  sequence: 0,
  timer: 0,
  alive: true,
  visible: true,
  coverBatch: 0,
  coverQueue: [] as { index: number; coverId: string }[],
  activeCovers: 0,
  scrollOffset: 0,
  selectedCat: undefined as ReturnType<typeof describe> | undefined,
  flightTimer: 0,
  onLoad() {
    if (this.renderer === "skyline") registerCatRoute();
    this.coverQueue = [];
    this.setData(navigationMetrics());
    this.applyConfig();
    this.load(true);
  },
  onShow() {
    this.clearFlight();
    this.visible = true;
    this.loadCovers();
    this.config();
  },
  onHide() {
    // Keep the cover at its landing position until the new page has taken over.
    if (this.visible) this.clearFlight();
    this.visible = false;
  },
  onUnload() {
    this.alive = false;
    clearTimeout(this.timer);
    this.clearFlight();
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
    this.setData({
      style: appearance().style,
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
  selectCoat(e: WechatMiniprogram.TouchEvent) {
    const coat = this.data.coats.findIndex((c) => c.code === e.currentTarget.dataset.code);
    if (coat < 0 || coat === this.data.coat) return;
    this.setData({ coat });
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
    while (this.alive && this.visible && this.activeCovers < 4 && this.coverQueue.length) {
      const { index, coverId } = this.coverQueue.shift()!;
      const batch = this.coverBatch;
      ++this.activeCovers;
      void lanCover(coverId)
        .then((src) => {
          if (this.alive && batch === this.coverBatch)
            this.setData({ ["items[" + index + "].src"]: src });
        })
        .catch((error) => {
          if (this.alive && batch === this.coverBatch)
            console.warn("局域网封面加载失败", coverId, error);
        })
        .finally(() => {
          --this.activeCovers;
          this.loadCovers();
        });
    }
  },
  coverError(e: WechatMiniprogram.CustomEvent) {
    const index = Number(e.currentTarget.dataset.index);
    const card = this.data.items[index];
    if (!card?.coverUrl || card.retried || card.src !== e.currentTarget.dataset.src) return;
    const batch = this.coverBatch;
    this.setData({
      ["items[" + index + "].retried"]: true,
      ["items[" + index + "].src"]: "",
    });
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
    const card = this.data.items.find(
      (item) => item.id === e.currentTarget.dataset.id,
    );
    if (!card || this.selectedCat || !this.visible) return;
    this.selectedCat = card;
    if (this.renderer !== "skyline" || !canAnimateCatRoute()) {
      this.enterCat(false);
      return;
    }
    const query = wx.createSelectorQuery();
    query.select("#cover-" + card.id).boundingClientRect();
    query.select("#cover-flight-target").boundingClientRect();
    query.exec(([from, to]: WechatMiniprogram.BoundingClientRectCallbackResult[]) => {
      if (this.selectedCat !== card || !this.visible) return;
      if (!from?.width || !from.height || !to?.width || !to.height) {
        this.enterCat(false);
        return;
      }
      this.setData(
        {
          flightId: card.id,
          flightSrc: card.src,
          flightStyle: [
            `left:${to.left}px`,
            `top:${to.top}px`,
            `width:${to.width}px`,
            `height:${to.height}px`,
            `--cover-x:${from.left - to.left}px`,
            `--cover-y:${from.top - to.top}px`,
            `--cover-scale-x:${from.width / to.width}`,
            `--cover-scale-y:${from.height / to.height}`,
            `--cover-duration:${coverFlightDuration}ms`,
          ].join(";"),
        },
        () => {
          if (this.selectedCat === card && this.visible)
            this.flightTimer = setTimeout(
              () => this.finishFlight(),
              coverFlightDuration + 40,
            );
        },
      );
    });
  },
  finishFlight() {
    this.enterCat(true);
  },
  enterCat(animated: boolean) {
    const card = this.selectedCat;
    if (!card || !this.visible) return;
    this.visible = false;
    clearTimeout(this.flightTimer);
    openCatDetail(card, animated, () => {
      this.visible = true;
      this.clearFlight();
      this.loadCovers();
    });
  },
  clearFlight() {
    this.selectedCat = undefined;
    clearTimeout(this.flightTimer);
    if (this.data.flightId)
      this.setData({ flightId: "", flightSrc: "", flightStyle: "" });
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
