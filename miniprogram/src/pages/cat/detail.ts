import {
  appearance,
  school,
  refresh,
  validId,
  image,
  imageLink,
  get,
  type Detail,
} from "../../api";

const defaultCoverId = "00000000-0000-4000-8000-000000000000";

Page({
  data: {
    cat: null as Detail | null,
    aliases: "",
    campus: "",
    coat: "",
    cover: "",
    photos: [] as { src: string; failed: boolean }[],
    style: "",
    navTop: 24,
    navHeight: 44,
    backToList: false,
    name: "校猫志",
    configError: false,
    state: "loading",
  },
  id: "",
  sequence: 0,
  onLoad(options) {
    const capsule = wx.getMenuButtonBoundingClientRect?.();
    this.setData({ backToList: getCurrentPages().length > 1 });
    if (capsule?.height)
      this.setData({
        navTop: Math.max(0, capsule.top - Math.max(0, (44 - capsule.height) / 2)),
        navHeight: Math.max(44, capsule.height),
      });
    this.id = options.id || "";
  },
  onShow() {
    this.load();
  },
  onHide() {
    ++this.sequence;
    this.setData({ cat: null, cover: "", state: "loading" });
  },
  onUnload() {
    ++this.sequence;
  },
  labels() {
    const cat = this.data.cat,
      config = school();
    this.setData(appearance(false));
    if (!cat) return;
    this.setData({
      campus: config?.campuses.find((c) => c.id === cat.campusId)?.name || "",
      coat:
        config?.coatColors.find((c) => c.code === cat.coatColor)?.label || "",
    });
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
    const seq = ++this.sequence;
    this.setData({
      cat: null,
      state: "loading",
      photos: [],
      cover: "",
      ...appearance(false),
    });
    if (!validId(this.id)) {
      this.setData({ state: "hidden" });
      return;
    }
    this.config();
    get<Detail>("/cats/" + this.id)
      .then((r) => {
        if (this.sequence !== seq) return;
        if (r.status === 404) {
          this.setData({ state: "hidden" });
          return;
        }
        if (r.status !== 200 || !validId(r.data?.coverId)) throw Error();
        const hasPhotos = r.data.coverId !== defaultCoverId;
        this.setData({
          cat: r.data,
          photos: hasPhotos
            ? r.data.photoIds.map((id, i) => ({
                src: r.data.photoUrls?.[i] || image(id),
                failed: false,
              }))
            : [],
          state: "ready",
          aliases: r.data.aliases.join("、"),
          cover: r.data.photoUrls?.[0] || image(r.data.coverId),
        });
        this.labels();
      })
      .catch(() => {
        if (this.sequence === seq) this.setData({ state: "error" });
      });
  },
  failed(e: WechatMiniprogram.CustomEvent) {
    const i = e.currentTarget.dataset.i;
    if (this.data.photos[i]?.src === e.currentTarget.dataset.src)
      this.setData({ ["photos[" + i + "].failed"]: true });
  },
  async retryImage(e: WechatMiniprogram.TouchEvent) {
    const i = e.currentTarget.dataset.i;
    const cat = this.data.cat;
    if (!cat?.photoIds[i]) return;
    const seq = this.sequence;
    try {
      const src = cat.photoUrls
        ? await imageLink(cat.photoIds[i])
        : image(cat.photoIds[i]) + "?v=" + Date.now();
      if (seq !== this.sequence) return;
      this.setData({
        ["photos[" + i + "]"]: { failed: false, src },
      });
    } catch {
      if (seq === this.sequence) wx.showToast({ title: "暂时无法加载照片", icon: "none" });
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
    wx.reLaunch({ url: "/pages/index/index" });
  },
});
