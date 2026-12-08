let switching = false;
let focusOnArrival = false;

export function openCatalogSearch() {
  if (switching) return;
  switching = true;
  focusOnArrival = true;
  wx.switchTab({
    url: "/pages/categories/categories",
    fail: () => {
      focusOnArrival = false;
      wx.showToast({ title: "暂时无法打开搜索", icon: "none" });
    },
    complete: () => {
      switching = false;
    },
  });
}

export function takeCatalogSearchFocus() {
  const requested = focusOnArrival;
  focusOnArrival = false;
  return requested;
}
