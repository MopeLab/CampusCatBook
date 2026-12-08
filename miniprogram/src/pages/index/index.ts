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
  school,
  type CatCard,
} from "../../api";
import { dailyCat, today } from "../../daily";
import { openCatalogSearch } from "../../catalog-search";
import { reduceMotion } from "../../cat-route";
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
    calendar: today(),
    featured: null as Featured | null,
    reduceMotion: false,
    state: "loading",
  },
  sequence: 0,
  midnight: 0,
  logoRequest: "",
  alive: true,
  retried: false,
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
    suspendArchive(this);
    clearTimeout(this.midnight);
  },
  onTabItemTap() {
    this.dismissArchive();
  },
  onUnload() {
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
    if (cat) void this.openArchive(cat);
  },
  openSearch() {
    openCatalogSearch();
  },
  onShareAppMessage() {
    return shareArchive(this, "/pages/index/index");
  },
});
