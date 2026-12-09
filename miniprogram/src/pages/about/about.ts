import { appearance, navigationMetrics, refresh, school } from "../../api";
import { build } from "../../env";
import { defaultAbout, renderSchoolCard } from "../../school-cards";
import { cachedLogo, loadLogo } from "../../school-logo";

Page({
  data: {
    navTop: 24,
    navHeight: 44,
    style: "",
    build,
    about: renderSchoolCard(defaultAbout),
    logo: "",
  },
  alive: true,
  onLoad() {
    this.setData(navigationMetrics());
  },
  onShow() {
    this.applyConfig();
    void refresh().then(
      () => this.applyConfig(),
      () => {},
    );
  },
  onUnload() {
    this.alive = false;
  },
  applyConfig() {
    if (!this.alive) return;
    const config = school();
    const id = config?.aboutLogoId;
    this.setData({
      style: appearance().style,
      about: renderSchoolCard(config?.about ?? defaultAbout),
      logo: cachedLogo(id),
    });
    if (id)
      void loadLogo(id).then(
        (logo) => {
          if (
            this.alive &&
            school()?.aboutLogoId === id &&
            this.data.logo !== logo
          )
            this.setData({ logo });
        },
        () => {},
      );
  },
});
