import { editorId, edit, burst, identify, message } from "../../editor";
import { appearance, navigationMetrics, refresh, school } from "../../api";
import { build } from "../../env";
import { defaultAbout, renderSchoolCard } from "../../school-cards";
import { cachedLogo, loadLogo } from "../../school-logo";

Page({
  data: {
    editing: false,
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
    about: renderSchoolCard(school()?.about ?? defaultAbout),
    logo: cachedLogo(school()?.aboutLogoId),
  },
  alive: true,
  onLoad() {
    this.setData({ ...navigationMetrics(), webview: this.renderer === "webview" });
  },
  versionTap: burst(5),
  async revealId() {
    if (!this.versionTap()) return;
    try {
      const openId = await identify(true);
      if (openId) this.setData({ openId });
    } catch(e) { message(e); }
  },
  copyId() { if(this.data.openId) wx.setClipboardData({data: this.data.openId}); },
  onHide() { this.setData({openId: ""}); },
  aboutEdit() { edit("about"); },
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
      about: renderSchoolCard(config?.about ?? defaultAbout),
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
