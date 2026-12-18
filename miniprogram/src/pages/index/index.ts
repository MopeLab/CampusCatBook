import { editorId, edit, burst, identify, logout, confirmAction, message } from "../../editor";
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
import { area, cardActions, interactive, renderSchoolCard } from "../../school-cards";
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
  ...cardActions,
  data: {
    editing: false,
    webview: false,
    ...appearance(),
    ...archiveData,
    navTop: 24,
    navHeight: 44,
    configPending: !school(),
    logoPending: false,
    revealBrand: false,
    revealLogo: false,
    revealFeatured: false,
    coverPending: false,
    schoolName: school()?.schoolName || "",
    logo: cachedLogo(school()?.logoId),
    cards: [] as ReturnType<typeof renderSchoolCard>[],
    notice: null as ReturnType<typeof renderSchoolCard> | null,
    calendar: today(),
    featured: null as Featured | null,
    randomLoading: false,
    state: "loading",
  },
  coverRequest: undefined as Promise<string> | undefined,
  midnight: 0,
  alive: true,
  retried: false,
  featuredRequest: undefined as ReturnType<typeof request<TodayCat>> | undefined,
  randomRequest: undefined as ReturnType<typeof request<Detail>> | undefined,
  ...archiveMethods,
  onLoad() {
    this.setData({ ...navigationMetrics(), webview: this.renderer === "webview" });
  },
  schoolTap: burst(3),
  async enter() {
    if (editorId()) {
      if (await confirmAction("退出编辑模式？","未提交的本机草稿会保留。","退出")) logout();
      return;
    }
    if (!this.schoolTap()) return;
    try {
      await identify(false);
      this.setData({ editing: !!editorId() });
    } catch (e) { message(e); }
  },
  noticeEdit() {
    const first = area(school(), "home")[0];
    if (first && interactive(first))
      return message(Error("含插图或可复制文字的卡片请在网页后台编辑"));
    edit("notice");
  },
  onShow() {
    this.setData({ editing: !!editorId() });
    const initial = school();
    this.applyConfig();
    void refresh().then(
      () => {
        if (this.alive && school() !== initial) this.applyConfig();
      },
      () => {
        if (this.alive && this.data.configPending)
          this.setData({ configPending: false, revealBrand: true });
      },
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
    const logo = cachedLogo(logoId);
    if (logoId)
      void loadLogo(logoId).then(
        (logo) => {
          if (
            this.alive &&
            school()?.logoId === logoId &&
            (this.data.logo !== logo || this.data.logoPending)
          )
            this.setData({ logo, logoPending: false, revealLogo: true });
        },
        () => {
          if (this.alive && school()?.logoId === logoId)
            this.setData({ logoPending: false });
        },
      );
    const featured = this.data.featured;
    this.setData({
      ...appearance(),
      schoolName: config?.schoolName || "",
      configPending: !config,
      revealBrand: !!config && this.data.configPending,
      logo,
      logoPending: !!logoId && !logo,
      cards: area(config, "home").map(renderSchoolCard),
      notice: !config?.sections && config?.notice ? renderSchoolCard(config.notice) : null,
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
    if (this.data.state === "error") this.setData({ state: "loading" });
    if (this.data.state === "loading") {
      const saved = cachedToday(this.data.calendar.key);
      if (saved) this.showFeatured(saved.cat, true);
    }
    const pending = request<TodayCat>("/cats/today");
    this.featuredRequest = pending;
    try {
      const { status, data } = await pending.response;
      if (this.featuredRequest !== pending) return;
      if (status !== 200 || !validToday(data) || data.date !== this.data.calendar.key)
        throw Error();
      saveToday(data);
      this.showFeatured(data.cat);
    } catch {
      if (this.featuredRequest === pending && this.data.state === "loading")
        this.setData({ state: "error" });
    } finally {
      if (this.featuredRequest === pending) this.featuredRequest = undefined;
    }
  },
  showFeatured(cat: CatCard | null, cached = false) {
    if (!cat) {
      this.coverRequest = undefined;
      this.setData({ featured: null, state: "empty", coverPending: false });
      return;
    }
    this.retried = false;
    const previous = this.data.featured;
    const src =
      cardImage(cat) ||
      (previous?.coverId === cat.coverId ? previous.src : "");
    const coverId = photoCoverId(cat.coverId);
    this.setData({
      featured: { ...cat, ...cardLabels(cat), src },
      state: "ready",
      revealFeatured: !cached && !previous,
      coverPending: !!coverId &&
        (previous?.coverId !== coverId || this.data.coverPending || !previous.src),
    });
    // A cached card and its refresh can share the same in-flight LAN image.
    if (src || previous?.coverId !== coverId) this.coverRequest = undefined;
    if (coverId && !src && !this.coverRequest)
      void this.resolveCover(lanCover(coverId));
  },
  async resolveCover(pending: Promise<string>) {
    this.coverRequest = pending;
    try {
      const src = await pending;
      if (this.coverRequest === pending) this.setData({ "featured.src": src });
    } catch {
      if (this.coverRequest === pending) this.setData({ coverPending: false });
    } finally {
      if (this.coverRequest === pending) this.coverRequest = undefined;
    }
  },
  coverLoaded(e: WechatMiniprogram.CustomEvent) {
    if (this.data.coverPending && this.data.featured?.src === e.currentTarget.dataset.src)
      this.setData({ coverPending: false });
  },
  cancelFeatured() {
    const pending = this.featuredRequest;
    this.featuredRequest = undefined;
    pending?.abort();
    if (this.coverRequest) {
      this.coverRequest = undefined;
      this.setData({ coverPending: false });
    }
  },
  coverError(e: WechatMiniprogram.CustomEvent) {
    const cat = this.data.featured;
    if (!cat || cat.src !== e.currentTarget.dataset.src) return;
    const coverId = photoCoverId(cat.coverId);
    if (!coverId) return;
    this.setData({ "featured.src": "" });
    if (!cat.coverUrl || this.retried) {
      this.setData({ coverPending: false });
      return;
    }
    this.retried = true;
    void this.resolveCover(imageLink(coverId, "card"));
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
