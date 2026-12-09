import {
  appearance,
  cardImage,
  cardLabels,
  image,
  imageLink,
  lanCover,
  navigationMetrics,
  photoCoverId,
  refresh,
  request,
  school,
  validDetail,
  type CatCard,
  type Detail,
} from "../../api";
import { dailyCat, today } from "../../daily";
import { renderSchoolCard } from "../../school-cards";
import { openCatalogSearch } from "../../catalog-search";
import { openCatDetail, reduceMotion } from "../../cat-route";
import {
  archiveData,
  archiveMethods,
  shareArchive,
  suspendArchive,
} from "../../archive-transition";

type Featured = CatCard & ReturnType<typeof cardLabels> & { src: string };

Page({
  data: {
    ...appearance(),
    ...archiveData,
    navTop: 24,
    navHeight: 44,
    schoolName: "",
    logo: "",
    notice: null as ReturnType<typeof renderSchoolCard> | null,
    calendar: today(),
    featured: null as Featured | null,
    reduceMotion: false,
    randomLoading: false,
    state: "loading",
  },
  sequence: 0,
  midnight: 0,
  logoRequest: "",
  alive: true,
  retried: false,
  randomRequest: undefined as ReturnType<typeof request<Detail>> | undefined,
  ...archiveMethods,
  onLoad() {
    this.setData(navigationMetrics());
  },
  onShow() {
    this.setData({ reduceMotion: reduceMotion() });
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
    this.cancelRandom();
    suspendArchive(this);
    clearTimeout(this.midnight);
  },
  onTabItemTap() {
    this.dismissArchive();
  },
  onUnload() {
    this.cancelRandom();
    suspendArchive(this);
    this.alive = false;
    clearTimeout(this.midnight);
    ++this.sequence;
  },
  applyConfig() {
    const config = school();
    const logoId = config?.logoId;
    const logoRequest = logoId ? config.version + ":" + logoId : "";
    if (logoRequest !== this.logoRequest) {
      this.logoRequest = logoRequest;
      if (logoId && config.imageProvider === "oss") {
        this.setData({ logo: "" });
        void imageLink(logoId, "logo").then(
          (logo) => {
            if (this.alive && this.logoRequest === logoRequest)
              this.setData({ logo });
          },
          () => {
            if (this.logoRequest === logoRequest) this.logoRequest = "";
          },
        );
      } else this.setData({ logo: logoId ? image(logoId, "logo") : "" });
    }
    const featured = this.data.featured;
    this.setData({
      ...appearance(),
      schoolName: config?.schoolName || "",
      notice: config?.notice ? renderSchoolCard(config.notice) : null,
      featured: featured && { ...featured, ...cardLabels(featured) },
    });
  },
  updateToday() {
    clearTimeout(this.midnight);
    const calendar = today();
    if (calendar.key !== this.data.calendar.key)
      this.setData({ featured: null, state: "loading" });
    this.setData({ calendar });
    this.loadFeatured();
    this.midnight = setTimeout(
      () => this.updateToday(),
      calendar.untilMidnight,
    );
  },
  async loadFeatured() {
    const seq = ++this.sequence;
    const day = this.data.calendar.key;
    if (!this.data.featured) this.setData({ state: "loading" });
    try {
      const cat = await dailyCat(day);
      if (seq !== this.sequence) return;
      if (!cat) {
        this.setData({ featured: null, state: "empty" });
        return;
      }
      this.retried = false;
      const previous = this.data.featured;
      const src =
        cardImage(cat) ||
        (previous?.coverId === cat.coverId ? previous.src : "");
      this.setData({
        featured: { ...cat, ...cardLabels(cat), src },
        state: "ready",
      });
      const coverId = photoCoverId(cat.coverId);
      if (!src && coverId) {
        void lanCover(coverId).then(
          (cover) => {
            if (seq === this.sequence) this.setData({ "featured.src": cover });
          },
          () => {},
        );
      }
    } catch {
      if (seq === this.sequence && !this.data.featured)
        this.setData({ state: "error" });
    }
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
