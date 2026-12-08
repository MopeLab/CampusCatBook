import {
  appearance,
  cardLabels,
  image,
  imageLink,
  navigationMetrics,
  refresh,
  request,
  validId,
  type Detail,
} from "../../api";
import { takeCatPreview, type CatPreview } from "../../cat-route";

const defaultCoverId = "00000000-0000-4000-8000-000000000000";
type Photo = {
  id: string;
  src: string;
  requested: boolean;
  loaded: boolean;
  failed: boolean;
};

Page({
  data: {
    cat: null as Detail | null,
    preview: null as CatPreview | null,
    aliases: "",
    campus: "",
    coat: "",
    thumbnail: "",
    photos: [] as Photo[],
    cover: "",
    slide: 0,
    atCover: true,
    heroKey: "",
    animateCopy: false,
    style: "",
    navTop: 24,
    navHeight: 44,
    backToList: false,
    name: "校猫志",
    configError: false,
    state: "loading",
    errorMessage: "",
  },
  id: "",
  sequence: 0,
  abortDetail: undefined as (() => void) | undefined,
  onLoad(options) {
    this.id = options.id || "";
    const handoff = takeCatPreview(this.id, options.preview);
    const preview = handoff?.cat || null;
    const hero = handoff?.hero && this.renderer === "skyline";
    this.setData({
      ...navigationMetrics(),
      ...appearance(),
      ...(preview ? cardLabels(preview) : {}),
      backToList: getCurrentPages().length > 1,
      preview,
      thumbnail: preview?.src || "",
      heroKey: hero ? "cat-cover-" + this.id : "",
      animateCopy: !!hero,
    });
  },
  onShow() {
    this.load();
  },
  onHide() {
    this.cancelLoad();
  },
  onUnload() {
    this.cancelLoad();
  },
  cancelLoad() {
    ++this.sequence;
    this.abortDetail?.();
    this.abortDetail = undefined;
  },
  labels() {
    const cat = this.data.cat || this.data.preview;
    this.setData({ ...appearance(), ...(cat ? cardLabels(cat) : {}) });
  },
  config() {
    const seq = this.sequence;
    this.setData({ configError: false });
    void refresh().then(
      () => {
        if (this.sequence === seq) this.labels();
      },
      () => {
        if (this.sequence === seq) this.setData({ configError: true });
      },
    );
  },
  load() {
    this.cancelLoad();
    const seq = this.sequence;
    if (!validId(this.id)) {
      this.hideArchive();
      return;
    }
    if (this.data.state !== "ready") this.setData({ state: "loading" });
    this.config();
    const { response, abort } = request<Detail>("/cats/" + this.id);
    this.abortDetail = abort;
    void response
      .then((r) => {
        if (this.sequence !== seq) return;
        if (r.status === 404) {
          this.hideArchive();
          return;
        }
        if (r.status === 429 || r.status === 503) {
          this.setData({
            state: "error",
            errorMessage: "服务繁忙，请稍后重试",
          });
          return;
        }
        if (r.status !== 200 || !validId(r.data?.coverId)) throw Error();
        const cat = r.data;
        const hasPhotos = cat.coverId !== defaultCoverId;
        const slide = hasPhotos
          ? Math.min(this.data.slide, cat.photoIds.length - 1)
          : 0;
        const photos = hasPhotos
          ? cat.photoIds.map((id, i) => {
              const src = cat.photoUrls?.[i] || image(id);
              const previous = this.data.photos.find(
                (p) => p.id === id && p.src === src,
              );
              return {
                id,
                src,
                requested: i === slide || previous?.requested === true,
                loaded: previous?.loaded === true,
                failed: previous?.failed === true,
              };
            })
          : [];
        this.setData({
          cat,
          slide,
          photos,
          aliases: cat.aliases.join("、"),
          thumbnail:
            this.data.preview?.coverId === cat.coverId
              ? this.data.thumbnail
              : "",
          cover: hasPhotos ? "" : cat.photoUrls?.[0] || image(cat.coverId),
          state: "ready",
        });
        this.labels();
      })
      .catch(() => {
        if (this.sequence === seq)
          this.setData({ state: "error", errorMessage: "暂时无法读取档案" });
      })
      .finally(() => {
        if (this.sequence === seq) this.abortDetail = undefined;
      });
  },
  hideArchive() {
    this.setData({
      state: "hidden",
      cat: null,
      preview: null,
      aliases: "",
      thumbnail: "",
      cover: "",
      photos: [],
      heroKey: "",
      campus: "",
      coat: "",
    });
  },
  scroll(e: WechatMiniprogram.CustomEvent<{ scrollTop: number }>) {
    if (!this.data.heroKey) return;
    const atCover = e.detail.scrollTop < 32;
    if (atCover !== this.data.atCover) this.setData({ atCover });
  },
  changePhoto(e: WechatMiniprogram.CustomEvent<{ current: number }>) {
    const slide = e.detail.current;
    if (this.data.photos[slide] && slide !== this.data.slide)
      this.setData({ slide, ["photos[" + slide + "].requested"]: true });
  },
  loaded(e: WechatMiniprogram.CustomEvent) {
    const { i, src } = e.currentTarget.dataset;
    if (this.data.photos[i]?.src === src)
      this.setData({ ["photos[" + i + "].loaded"]: true });
  },
  failed(e: WechatMiniprogram.CustomEvent) {
    const { i, src } = e.currentTarget.dataset;
    if (this.data.photos[i]?.src === src)
      this.setData({ ["photos[" + i + "].failed"]: true });
  },
  async retryImage(e: WechatMiniprogram.TouchEvent) {
    const i = e.currentTarget.dataset.i;
    const cat = this.data.cat;
    const photo = this.data.photos[i];
    if (!cat || !photo) return;
    const seq = this.sequence;
    try {
      const src = cat.photoUrls
        ? await imageLink(photo.id)
        : image(photo.id) + "?v=" + Date.now();
      if (seq !== this.sequence || this.data.photos[i]?.src !== photo.src)
        return;
      this.setData({
        ["photos[" + i + "]"]: { ...photo, src, loaded: false, failed: false },
      });
    } catch {
      if (seq === this.sequence)
        wx.showToast({ title: "暂时无法加载照片", icon: "none" });
    }
  },
  zoom(e: WechatMiniprogram.TouchEvent) {
    const urls = this.data.photos.map((p) => p.src);
    wx.previewImage({ urls, current: urls[e.currentTarget.dataset.i] });
  },
  onShareAppMessage() {
    const { cat, name } = this.data;
    return cat
      ? {
          title: name + " · " + cat.name,
          path: "/pages/cat/detail?id=" + cat.id,
          imageUrl: image(cat.coverId, "share"),
        }
      : { title: name, path: "/pages/index/index" };
  },
  home() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
      return;
    }
    wx.switchTab({ url: "/pages/index/index" });
  },
});
