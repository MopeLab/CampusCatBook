import { editorId, edit, catalogRevision } from "../../editor";
import {
  appearance,
  cardImage,
  cardLabels,
  imageLink,
  lanCover,
  lanCovers,
  navigationMetrics,
  photoCoverId,
  refresh,
  request,
  school,
  validId,
  type CatCard,
  type CatPage,
} from "../../api";
import {
  archiveData,
  archiveMethods,
  shareArchive,
  suspendArchive,
} from "../../archive-transition";
import { takeCatalogSearchFocus } from "../../catalog-search";
import { lifeStatuses, type CatStatusGroup } from "../../cat-status";

type CoatOption = NonNullable<CatPage["availableCoats"]>[number];
const allCoats = { code: "" as const, label: "所有" };
const statusGroups: { code: CatStatusGroup | ""; label: string }[] = [
  { code: "", label: "全部状态" },
  { code: "on-campus", label: "在校" },
  { code: "graduated", label: "毕业" },
  { code: "on-leave", label: "休学" },
  { code: "memorial", label: "喵星" },
];
const defaultStatus = 1;

function labels(
  card: CatCard,
  coats: readonly { code: string; label: string }[],
) {
  const text = cardLabels(card);
  return {
    ...text,
    coat: coats.find((c) => c.code === card.coatColor)?.label || text.coat,
  };
}

function describe(card: CatCard, coats: (CoatOption | typeof allCoats)[]) {
  return {
    ...card,
    ...labels(card, coats),
    lifeLabel: card.lifeStatus === "healthy" ? "" : lifeStatuses[card.lifeStatus]?.label || "",
    src: cardImage(card),
    retried: false,
  };
}
Page({
  data: {
    editing: false,
    webview: false,
    style: appearance().style,
    configPending: !school(),
    coatsKnown: false,
    navTop: 24,
    navHeight: 44,
    scrollTop: 0,
    configError: false,
    lanCovers,
    items: [] as ReturnType<typeof describe>[],
    campuses: [{ id: "", name: "全部校区" }],
    coats: [allCoats] as (CoatOption | typeof allCoats)[],
    campus: 0,
    statusGroups,
    statusIndex: defaultStatus,
    coat: "" as CoatOption["code"] | "",
    keyword: "",
    searchFocus: false,
    searchActive: false,
    state: "loading",
    cursor: "",
    more: "",
    id: "",
    direct: false,
    ...archiveData,
  },
  sequence: 0,
  cancelList: undefined as (() => void) | undefined,
  timer: 0,
  alive: true,
  visible: true,
  listStarted: false,
  coverBatch: 0,
  coverQueue: [] as { index: number; coverId: string }[],
  activeCovers: 0,
  scrollOffset: 0,
  searchArrival: 0,
  ...archiveMethods,
  onLoad() {
    this.coverQueue = [];
    this.setData({ ...navigationMetrics(), webview: this.renderer === "webview" });
  },
  revision: 0,
  addCat() { edit(); },
  manage() { edit("list"); },
  onShow() {
    this.setData({ editing: !!editorId() });
    if (this.revision !== catalogRevision) {
      this.revision = catalogRevision;
      this.listStarted = false;
    }
    this.visible = true;
    const fromHomeSearch = takeCatalogSearchFocus();
    if (fromHomeSearch) this.selectStatus(0);
    this.applyConfig();
    if (!this.listStarted) {
      this.listStarted = true;
      this.load(true);
    }
    if (fromHomeSearch) this.focusSearch();
    this.loadCovers();
    void this.refreshConfig();
  },
  onHide() {
    this.visible = false;
    ++this.searchArrival;
    this.onSearchBlur();
    suspendArchive(this);
  },
  onTabItemTap() {
    this.dismissArchive();
    this.selectStatus(defaultStatus);
  },
  onUnload() {
    this.alive = false;
    ++this.searchArrival;
    clearTimeout(this.timer);
    suspendArchive(this);
    ++this.sequence;
    this.cancelList?.();
    this.coverQueue = [];
  },
  config() {
    this.applyConfig();
    void this.refreshConfig();
  },
  refreshConfig() {
    return refresh().then(
      () => {
        if (this.alive) this.applyConfig();
      },
      () => {
        if (this.alive) this.setData({ configError: true, configPending: false });
      },
    );
  },
  applyConfig() {
    const c = school(),
      d = this.data;
    const campuses = [d.campuses[0], ...(c?.campuses || [])];
    const campus = campuses.findIndex((x) => x.id === d.campuses[d.campus].id);
    const labelsPatch: Record<string, string> = {};
    if (campus >= 0) {
      d.items.forEach((item, i) => {
        const text = labels(item, d.coats);
        if (item.campus !== text.campus) labelsPatch["items[" + i + "].campus"] = text.campus;
        if (item.coat !== text.coat) labelsPatch["items[" + i + "].coat"] = text.coat;
      });
    }
    this.setData({
      ...labelsPatch,
      style: appearance().style,
      configPending: !c,
      campuses,
      campus: Math.max(0, campus),
      configError: false,
    });
    if (campus < 0) {
      this.setData({ coat: "", coatsKnown: false, coats: [allCoats] });
      this.reset();
    }
  },
  focusSearch() {
    this.dismissArchive();
    const arrival = ++this.searchArrival;
    this.setData({ scrollTop: this.scrollOffset }, () => {
      if (arrival !== this.searchArrival) return;
      this.setData({ scrollTop: 0 }, () => {
        if (arrival === this.searchArrival) this.setData({ searchFocus: true });
      });
    });
  },
  onSearchFocus() {
    if (this.visible) this.setData({ searchActive: true });
  },
  onSearchBlur() {
    if (this.data.searchFocus || this.data.searchActive)
      this.setData({ searchFocus: false, searchActive: false });
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ keyword: e.detail.value });
    this.reset(true);
  },
  clearKeyword() {
    this.setData({ keyword: "", searchFocus: true });
    this.reset();
  },
  selectCampus(e: WechatMiniprogram.PickerChange) {
    const campus = Number(e.detail.value);
    if (!this.data.campuses[campus] || campus === this.data.campus) return;
    this.setData({ campus, coat: "", coatsKnown: false, coats: [allCoats] });
    this.reset();
  },
  changeStatus(e: WechatMiniprogram.PickerChange) {
    this.selectStatus(Number(e.detail.value));
  },
  selectStatus(statusIndex: number) {
    if (!statusGroups[statusIndex] || statusIndex === this.data.statusIndex) return;
    this.setData({ statusIndex });
    if (this.listStarted) this.reset();
  },
  selectCoat(e: WechatMiniprogram.TouchEvent) {
    const option = this.data.coats.find(
      (c) => c.code === e.currentTarget.dataset.code,
    );
    if (!option || option.code === this.data.coat) return;
    this.setData({ coat: option.code });
    this.reset();
  },
  clear() {
    const coats = this.data.campus ? [allCoats] : this.data.coats;
    this.setData({
      keyword: "", campus: 0, statusIndex: 0, coat: "", coats,
      coatsKnown: !this.data.campus && this.data.coatsKnown,
    });
    this.reset();
  },
  scroll(e: WechatMiniprogram.CustomEvent<{ scrollTop: number }>) {
    this.scrollOffset = e.detail.scrollTop;
  },
  reset(debounce = false) {
    clearTimeout(this.timer);
    ++this.sequence;
    this.cancelList?.();
    ++this.coverBatch;
    this.coverQueue = [];
    this.setData(
      {
        items: [],
        cursor: "",
        more: "",
        state: "loading",
        scrollTop: this.scrollOffset,
      },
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
      coatColor: d.coat,
      statusGroup: statusGroups[d.statusIndex].code,
      cursor: first ? "" : d.cursor,
    };
    const params = Object.entries(query)
      .filter(([, v]) => v)
      .map(([k, v]) => k + "=" + encodeURIComponent(v))
      .join("&");
    if (!first) this.setData({ more: "loading" });
    const search = first
      ? [params, "includeCoats=true"].filter(Boolean).join("&")
      : params;
    const pending = request<CatPage>("/cats?" + search);
    this.cancelList = pending.abort;
    void pending.response
      .then((r) => {
        if (seq !== this.sequence) return;
        if (!first && r.status === 400) {
          this.reset();
          return;
        }
        if (r.status !== 200) throw Error();
        const available = first ? r.data.availableCoats : undefined;
        const coats = available ? [allCoats, ...available] : d.coats;
        if (
          query.coatColor &&
          available &&
          !available.some((c) => c.code === query.coatColor)
        ) {
          this.setData({ coat: "", coats, coatsKnown: true });
          this.reset();
          return;
        }
        const cards = r.data.items.map((card) => describe(card, coats));
        const start = first ? 0 : d.items.length;
        const patch: Record<string, unknown> = {};
        if (first) {
          patch.items = cards;
          patch.coats = coats;
          patch.coatsKnown = true;
        } else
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
            const id = photoCoverId(coverId);
            if (id && !coverUrl) this.coverQueue.push({ index: start + i, coverId: id });
          });
          this.loadCovers();
        }
        if (!d.configPending && !d.configError && cards.some((card) => !card.campus || !card.coat))
          this.config();
      })
      .catch(() => {
        if (seq === this.sequence)
          this.setData(first ? { state: "error" } : { more: "error" });
      })
      .finally(() => {
        if (this.cancelList === pending.abort) this.cancelList = undefined;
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
    const coverId = photoCoverId(card.coverId);
    if (!coverId) return;
    const batch = this.coverBatch;
    this.setData({
      ["items[" + index + "].retried"]: true,
      ["items[" + index + "].src"]: "",
    });
    void imageLink(coverId, "card").then(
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
    if (card && this.visible) void this.openArchive(card);
  },
  onShareAppMessage() {
    return shareArchive(this, "/pages/categories/categories");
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
