import { school, refresh, validId } from "../../api";
Page({
  data: { id: "", name: "校猫志" },
  onShow() {
    const show = () =>
      this.setData({ name: school()?.displayName || "校猫志" });
    show();
    void refresh().then(show, () => {});
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ id: e.detail.value.trim() });
  },
  open() {
    if (!validId(this.data.id)) {
      wx.showToast({ title: "请输入完整的档案 ID", icon: "none" });
      return;
    }
    wx.navigateTo({ url: "/pages/cat/detail?id=" + this.data.id });
  },
});
