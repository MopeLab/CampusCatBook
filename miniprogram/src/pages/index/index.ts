import {
  appearance,
  cachedToday,
  cardImage,
  cardLabels,
  imageLink,
  lanCover,
  navigationMetrics,
  photoCoverId,
  refresh,
  request,
  saveToday,
  school,
  validDetail,
  validToday,
  type CatCard,
  type Detail,
  type TodayCat,
} from "../../api";
import { today } from "../../daily";
import { renderSchoolCard } from "../../school-cards";
import { cachedLogo, loadLogo } from "../../school-logo";
import { openCatalogSearch } from "../../catalog-search";
import { openCatDetail } from "../../cat-route";
import {
  archiveData,
  archiveMethods,
  shareArchive,
  suspendArchive,
} from "../../archive-transition";

type Featured = CatCard & ReturnType<typeof cardLabels> & { src: string };

Page({
  data: {
    webview: false,
    ...appearance(),
    ...archiveData,
    navTop: 24,
    navHeight: 44,
    schoolName: "",
    logo: "",
    notice: null as ReturnType<typeof renderSchoolCard> | null,
    calendar: today(),
    featured: null as Featured | null,
    randomLoading: false,
    state: "loading",
  },
  sequence: 0,
  midnight: 0,
  alive: true,
  retried: false,
  featuredRequest: undefined as ReturnType<typeof request<TodayCat>> | undefined,
  randomRequest: undefined as ReturnType<typeof request<Detail>> | undefined,
  ...archiveMethods,
  onLoad() {
    this.setData({ ...navigationMetrics(), webview: this.renderer === "webview" });
  },
  onShow() {
    this.applyConfig();
    void refresh().then(
      () => {
        if (this.alive) this.applyConfig();
      },
      () => {},
    );
    this.updateToday();
  },
  onHide() {
    this.cancelFeatured();
    this.cancelRandom();
    suspendArchive(this);
    clearTimeout(this.midnight);
  },
  onTabItemTap() {
    this.dismissArchive();
  },
  onUnload() {
    this.cancelFeatured();
    this.cancelRandom();
    suspendArchive(this);
    this.alive = false;
    clearTimeout(this.midnight);
  },
  applyConfig() {
    const config = school();
    const logoId = config?.logoId;
    if (logoId)
      void loadLogo(logoId).then(
        (logo) => {
          if (
            this.alive &&
            school()?.logoId === logoId &&
            this.data.logo !== logo
          )
            this.setData({ logo });
        },
        () => {},
      );
    const featured = this.data.featured;
    this.setData({
      ...appearance(),
      schoolName: config?.schoolName || "",
      logo: cachedLogo(logoId),
      notice: config?.notice ? renderSchoolCard(config.notice) : null,
      featured: featured && { ...featured, ...cardLabels(featured) },
    });
  },
  updateToday() {
    clearTimeout(this.midnight);
    const calendar = today();
    if (calendar.key !== this.data.calendar.key) {
      this.cancelFeatured();
      this.setData({ featured: null, state: "loading" });
    }
    this.setData({ calendar });
    this.loadFeatured();
    this.midnight = setTimeout(
      () => this.updateToday(),
      calendar.untilMidnight,
    );
  },
  async loadFeatured() {
    if (this.featuredRequest) return;
    const seq = ++this.sequence;
    if (this.data.state === "error") this.setData({ state: "loading" });
    if (this.data.state === "loading") {
      const saved = cachedToday(this.data.calendar.key);
      if (saved) this.showFeatured(saved.cat);
    }
    const pending = request<TodayCat>("/cats/today");
    this.featuredRequest = pending;
    try {
      const { status, data } = await pending.response;
      if (this.featuredRequest !== pending) return;
      if (status !== 200 || !validToday(data)) throw Error();
      saveToday(data);
      this.showFeatured(data.cat);
      const cat = this.data.featured;
      const coverId = cat && photoCoverId(cat.coverId);
      if (cat && !cat.src && coverId) {
        void lanCover(coverId).then(
          (cover) => {
            if (seq === this.sequence) this.setData({ "featured.src": cover });
          },
          () => {},
        );
      }
    } catch {
      if (this.featuredRequest === pending && this.data.state === "loading")
        this.setData({ state: "error" });
    } finally {
      if (this.featuredRequest === pending) this.featuredRequest = undefined;
    }
  },
  showFeatured(cat: CatCard | null) {
    if (!cat) {
      this.setData({ featured: null, state: "empty" });
      return;
    }
    this.retried = false;
    const previous = this.data.featured;
    const src =
      cardImage(cat) ||
      (previous?.coverId === cat.coverId ? previous.src : "");
    this.setData({ featured: { ...cat, ...cardLabels(cat), src }, state: "ready" });
  },
  cancelFeatured() {
    const pending = this.featuredRequest;
    this.featuredRequest = undefined;
    pending?.abort();
    ++this.sequence;
  },
  coverError(e: WechatMiniprogram.CustomEvent) {
    const cat = this.data.featured;
    if (!cat || cat.src !== e.currentTarget.dataset.src) return;
    const coverId = photoCoverId(cat.coverId);
    if (!coverId) return;
    this.setData({ "featured.src": "" });
    if (!cat.coverUrl || this.retried) return;
    this.retried = true;
    const seq = this.sequence;
    void imageLink(coverId, "card").then(
      (src) => {
        if (seq === this.sequence) this.setData({ "featured.src": src });
      },
      () => {},
    );
  },
  openFeatured() {
    const cat = this.data.featured;
    if (cat) {
      this.cancelRandom();
      void this.openArchive(cat);
    }
  },
  openSearch() {
    this.cancelRandom();
    openCatalogSearch();
  },
  openCategories() {
    this.cancelRandom();
    wx.switchTab({
      url: "/pages/categories/categories",
      fail: () => wx.showToast({ title: "暂时无法打开分类", icon: "none" }),
    });
  },
  async openRandom() {
    if (this.randomRequest || this.data.archive) return;
    const pending = request<Detail>("/cats/random");
    this.randomRequest = pending;
    this.setData({ randomLoading: true });
    try {
      const { status, data } = await pending.response;
      if (this.randomRequest !== pending) return;
      if (status === 204) {
        wx.showToast({ title: "还没有公开档案", icon: "none" });
        return;
      }
      if (status !== 200 || !validDetail(data)) throw Error();
      openCatDetail(data, () =>
        wx.showToast({ title: "暂时无法打开档案，请重试", icon: "none" }),
      );
    } catch {
      if (this.randomRequest === pending)
        wx.showToast({ title: "抽选失败，请再试一次", icon: "none" });
    } finally {
      if (this.randomRequest === pending) {
        this.randomRequest = undefined;
        this.setData({ randomLoading: false });
      }
    }
  },
  cancelRandom() {
    const pending = this.randomRequest;
    if (!pending) return;
    this.randomRequest = undefined;
    pending.abort();
    this.setData({ randomLoading: false });
  },
  onShareAppMessage() {
    return shareArchive(this, "/pages/index/index");
  },
});
