import { editorId, edit, burst, identify, message } from "../../editor";
import { appearance, navigationMetrics, refresh, school } from "../../api";
import { build } from "../../env";
import {
  area,
  cardActions,
  interactive,
  defaultAbout,
  renderSchoolCard,
} from "../../school-cards";
import { cachedLogo, loadLogo } from "../../school-logo";

function footerLines(value?: string) {
  return value?.trim() ? value.trim().split("\n") : [];
}

Page({
  ...cardActions,
  data: {
    editing: false,
    cards: area(school(), "about").map(renderSchoolCard),
    aboutFooter: footerLines(school()?.aboutFooter),
    openId: "",
    navTop: 24,
    navHeight: 44,
    style: appearance().style,
    webview: false,
    configPending: !school(),
    logoPending: false,
    revealCopy: false,
    revealLogo: false,
    build,
    about: school()?.sections
      ? null
      : renderSchoolCard(school()?.about ?? defaultAbout),
    logo: cachedLogo(school()?.aboutLogoId),
  },
  alive: true,
  onLoad() {
    this.setData({
      ...navigationMetrics(),
      webview: this.renderer === "webview",
    });
  },
  versionTap: burst(5),
  async revealId() {
    if (!this.versionTap()) return;
    try {
      const openId = await identify(true);
      if (openId) this.setData({ openId });
    } catch (e) {
      message(e);
    }
  },
  copyId() {
    if (this.data.openId) wx.setClipboardData({ data: this.data.openId });
  },
  onHide() {
    this.setData({ openId: "" });
  },
  feedback() {
    wx.navigateTo({ url: "/pages/submit/submit" });
  },
  sighting() {
    wx.navigateTo({ url: "/pages/submit/submit?type=cat" });
  },
  inbox() {
    if (editorId()) wx.navigateTo({ url: "/pages/inbox/inbox" });
  },
  aboutEdit() {
    const first = area(school(), "about")[0];
    if (first && interactive(first))
      return message(Error("含插图或可复制文字的卡片请在网页后台编辑"));
    edit("about");
  },
  onShow() {
    this.setData({ editing: !!editorId() });
    const initial = school();
    this.applyConfig();
    void refresh().then(
      () => {
        if (school() !== initial) this.applyConfig();
      },
      () => {
        if (this.alive && this.data.configPending)
          this.setData({ configPending: false, revealCopy: true });
      },
    );
  },
  onUnload() {
    this.alive = false;
  },
  applyConfig() {
    if (!this.alive) return;
    const config = school();
    const id = config?.aboutLogoId;
    const logo = cachedLogo(id);
    this.setData({
      style: appearance().style,
      aboutFooter: footerLines(config?.aboutFooter),
      cards: area(config, "about").map(renderSchoolCard),
      about: config?.sections
        ? null
        : renderSchoolCard(config?.about ?? defaultAbout),
      configPending: !config,
      revealCopy: !!config && this.data.configPending,
      logoPending: !!id && !logo,
      logo,
    });
    if (id)
      void loadLogo(id).then(
        (logo) => {
          if (
            this.alive &&
            school()?.aboutLogoId === id &&
            (this.data.logo !== logo || this.data.logoPending)
          )
            this.setData({ logo, logoPending: false, revealLogo: true });
        },
        () => {
          if (this.alive && school()?.aboutLogoId === id)
            this.setData({ logoPending: false });
        },
      );
  },
});
