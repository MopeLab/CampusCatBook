import type { CatCard } from "./api";

export type CatPreview = CatCard & { src: string };

const motionKey = "reduce-motion";
let sequence = 0;
let opening = false;
let pending: { token: string; cat: CatPreview } | undefined;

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

export function openCatDetail(
  { id, name, campusId, coatColor, coverId, lifeStatus, src }: CatPreview,
) {
  if (opening) return;
  const token = String(++sequence);
  // Keep thumbnail bytes and signed URLs out of route parameters.
  pending = {
    token,
    cat: { id, name, campusId, coatColor, coverId, lifeStatus, src },
  };
  opening = true;
  const url = "/pages/cat/detail?id=" + id + "&preview=" + token;
  wx.navigateTo({
    url,
    complete: () => {
      opening = false;
    },
    fail: () => {
      if (pending?.token === token) pending = undefined;
    },
  });
}

export function takeCatPreview(id: string, token?: string) {
  if (!pending || pending.cat.id !== id || pending.token !== token) return;
  const preview = pending.cat;
  pending = undefined;
  return preview;
}
