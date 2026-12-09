import type { CatCard, Detail } from "./api";

export type CatPreview = CatCard & { src: string };
type CatEntry = { preview: CatPreview } | { detail: Detail };

const motionKey = "reduce-motion";
let sequence = 0;
let opening = false;
let pending: { token: string; id: string; entry: CatEntry } | undefined;

export function reduceMotion() {
  try {
    return wx.getStorageSync(motionKey) === true;
  } catch {
    return false;
  }
}

export function saveReduceMotion(value: boolean) {
  wx.setStorageSync(motionKey, value);
}

export function openCatDetail(cat: CatPreview | Detail, onFail?: () => void) {
  if (opening) return;
  const { id } = cat;
  const token = String(++sequence);
  // Keep thumbnail bytes, signed URLs and archive content out of route parameters.
  if ("photoIds" in cat) pending = { token, id, entry: { detail: cat } };
  else {
    const { name, campusId, coatColor, coverId, lifeStatus, src } = cat;
    pending = {
      token, id, entry: { preview: { id, name, campusId, coatColor, coverId, lifeStatus, src } },
    };
  }
  opening = true;
  const url = "/pages/cat/detail?id=" + id + "&entry=" + token;
  wx.navigateTo({
    url,
    complete: () => {
      opening = false;
    },
    fail: () => {
      if (pending?.token === token) pending = undefined;
      onFail?.();
    },
  });
}

export function takeCatEntry(id: string, token?: string) {
  if (!pending || pending.id !== id || pending.token !== token) return;
  const entry = pending.entry;
  pending = undefined;
  return entry;
}
