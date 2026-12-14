import type { CatCard, Detail } from "./api";

export type CatPreview = CatCard & { src: string; coat?: string };

export function catPreview(card: CatPreview): CatPreview {
  const { id, name, campusId, coatColor, coverId, lifeStatus, src } = card;
  return {
    id, name, campusId, coatColor, coverId, lifeStatus, src,
    adoptable: card.adoptable === true,
    coat: card.coat || "",
  };
}
type CatEntry = { preview: CatPreview } | { detail: Detail };

let sequence = 0;
let opening = false;
let pending: { token: string; id: string; entry: CatEntry } | undefined;

export function openCatDetail(cat: CatPreview | Detail, onFail?: () => void) {
  if (opening) return;
  const { id } = cat;
  const token = String(++sequence);
  // Keep thumbnail bytes, signed URLs and archive content out of route parameters.
  if ("photoIds" in cat) pending = { token, id, entry: { detail: cat } };
  else pending = { token, id, entry: { preview: catPreview(cat) } };
  navigateToCat("/pages/cat/detail?id=" + id + "&entry=" + token, () => {
    if (pending?.token === token) pending = undefined;
    onFail?.();
  });
}

export function openRelatedCat(id: string, onFail: () => void) {
  if (opening) return;
  const url = "/pages/cat/detail?id=" + id;
  const pages = getCurrentPages();
  const previous = pages.findIndex((page, index) =>
    index < pages.length - 1 && page.route === "pages/cat/detail" && page.data.catId === id);
  if (previous >= 0) {
    opening = true;
    wx.navigateBack({
      delta: pages.length - 1 - previous,
      fail: onFail,
      complete: () => { opening = false; },
    });
  } else {
    navigateToCat(url, onFail);
  }
}

function navigateToCat(url: string, fail: () => void) {
  opening = true;
  wx.navigateTo({
    url, fail,
    complete: () => {
      opening = false;
    },
  });
}

export function takeCatEntry(id: string, token?: string) {
  if (!pending || pending.id !== id || pending.token !== token) return;
  const entry = pending.entry;
  pending = undefined;
  return entry;
}
