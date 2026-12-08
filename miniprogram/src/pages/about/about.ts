import { navigationMetrics } from "../../api";

Page({
  data: { navTop: 24, navHeight: 44 },
  onLoad() {
    this.setData(navigationMetrics());
  },
});
