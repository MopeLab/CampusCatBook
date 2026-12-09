import type { Detail } from "../../api";
import { takeCatEntry, type CatPreview } from "../../cat-route";

Page({
  data: {
    catId: "",
    preview: null as CatPreview | null,
    initialDetail: null as Detail | null,
    backToList: false,
    loaded: false,
  },
  onLoad(options) {
    const catId = options.id || "";
    const entry = takeCatEntry(catId, options.entry);
    this.setData({
      catId,
      preview: entry && "preview" in entry ? entry.preview : null,
      initialDetail: entry && "detail" in entry ? entry.detail : null,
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
