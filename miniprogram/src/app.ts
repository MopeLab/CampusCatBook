import { refresh } from "./api";
App({
  onShow() {
    void refresh().catch(() => {});
  },
});
