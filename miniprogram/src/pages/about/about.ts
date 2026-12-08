import { appearance, navigationMetrics, refresh } from "../../api";
import { reduceMotion, saveReduceMotion } from "../../cat-route";
import { build } from "../../env";

Page({
  data: { navTop: 24, navHeight: 44, style: "", build, reduceMotion: false },
  onLoad() {
    this.setData(navigationMetrics());
  },
  onShow() {
    this.setData({ reduceMotion: reduceMotion() });
    const applyTheme = () => this.setData({ style: appearance().style });
    applyTheme();
    void refresh().then(applyTheme, () => {});
  },
  changeMotion(e: WechatMiniprogram.SwitchChange) {
    const value = e.detail.value;
    try {
      saveReduceMotion(value);
      this.setData({ reduceMotion: value });
    } catch {
      wx.showToast({ title: "暂时无法保存设置", icon: "none" });
    }
  },
});
