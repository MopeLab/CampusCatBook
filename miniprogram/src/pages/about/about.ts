import { appearance, navigationMetrics, refresh } from "../../api";
import { build } from "../../env";

Page({
  data: { navTop: 24, navHeight: 44, style: "", build },
  onLoad() {
    this.setData(navigationMetrics());
  },
  onShow() {
    const applyTheme = () => this.setData({ style: appearance().style });
    applyTheme();
    void refresh().then(applyTheme, () => {});
  },
});
