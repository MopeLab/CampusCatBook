import { takeCatPreview } from "../../cat-route";

Page({
  data: {
    catId: "",
    preview: null as ReturnType<typeof takeCatPreview> | null,
    backToList: false,
    loaded: false,
  },
  onLoad(options) {
    const catId = options.id || "";
    this.setData({
      catId,
      preview: takeCatPreview(catId, options.preview) || null,
      backToList: getCurrentPages().length > 1,
      loaded: true,
    });
  },
  onShareAppMessage() {
    return this.selectComponent("#archive")?.share();
  },
  home() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
      return;
    }
    wx.switchTab({ url: "/pages/index/index" });
  },
});
