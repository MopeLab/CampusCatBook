import { appearance, navigationMetrics, refresh, school } from "../../api";
import { reduceMotion, saveReduceMotion } from "../../cat-route";
import { build } from "../../env";
import { defaultAbout, renderSchoolCard } from "../../school-cards";

Page({
  data: {
    navTop: 24,
    navHeight: 44,
    style: "",
    build,
    reduceMotion: false,
    about: renderSchoolCard(defaultAbout),
  },
  onLoad() {
    this.setData(navigationMetrics());
  },
  onShow() {
    this.setData({ reduceMotion: reduceMotion() });
    const applyConfig = () =>
      this.setData({
        style: appearance().style,
        about: renderSchoolCard(school()?.about ?? defaultAbout),
      });
    applyConfig();
    void refresh().then(applyConfig, () => {});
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
