import { school, refresh, validId, image, get, type Detail } from "../../api";

Page({
  data: {
    cat: null as Detail | null,
    aliases: "",
    campus: "",
    coat: "",
    cover: "",
    photoError: false,
    configError: false,
    state: "loading",
  },
  id: "",
  sequence: 0,
  onLoad(options) {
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
    this.setData({ cat: null, state: "loading", photoError: false, cover: "" });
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
        this.setData({
          cat: r.data,
          state: "ready",
          aliases: r.data.aliases.join("、"),
          cover: image(r.data.coverId) + "?v=" + Date.now(),
        });
        this.labels();
      })
      .catch(() => {
        if (this.sequence === seq) this.setData({ state: "error" });
      });
  },
  failed() {
    this.setData({ photoError: true });
  },
  retryImage() {
    if (this.data.cat)
      this.setData({
        photoError: false,
        cover: image(this.data.cat.coverId) + "?v=" + Date.now(),
      });
  },
  home() {
    wx.reLaunch({ url: "/pages/index/index" });
  },
});
