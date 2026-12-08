import type { CatCard } from "./api";

export type CatPreview = CatCard & { src: string };

const routeType = "cat-cover";
const motionKey = "reduce-motion";
let registered = false;
let sequence = 0;
let opening = false;
let pending: { token: string; cat: CatPreview; hero: boolean } | undefined;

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

function enableHero() {
  if (!wx.router?.addRouteBuilder || !wx.worklet || reduceMotion())
    return false;
  if (!registered) {
    wx.router.addRouteBuilder(routeType, ({ primaryAnimation }) => {
      const primary = () => {
        "worklet";
        return { opacity: 1 };
      };
      const previous = () => {
        "worklet";
        return { opacity: 1 - primaryAnimation.value };
      };
      return {
        barrierColor: "",
        barrierDismissible: false,
        barrierLabel: "",
        canTransitionFrom: true,
        canTransitionTo: true,
        maintainState: true,
        opaque: true,
        transitionDuration: 280,
        reverseTransitionDuration: 230,
        handlePrimaryAnimation: primary,
        handlePreviousPageAnimation: previous,
      };
    });
    registered = true;
  }
  return true;
}

export function openCatDetail(
  { id, name, campusId, coatColor, coverId, src }: CatPreview,
  fromSkylineCard = false,
  onFailure?: () => void,
) {
  if (opening) return;
  const hero = fromSkylineCard && !!src && enableHero();
  const token = String(++sequence);
  // Keep thumbnail bytes and signed URLs out of route parameters.
  pending = {
    token,
    hero,
    cat: { id, name, campusId, coatColor, coverId, src },
  };
  opening = true;
  const url = "/pages/cat/detail?id=" + id + "&preview=" + token;
  wx.navigateTo({
    url,
    routeType: hero ? routeType : undefined,
    complete: () => {
      opening = false;
    },
    fail: () => {
      if (pending?.token === token) pending = undefined;
      onFailure?.();
    },
  });
}

export function takeCatPreview(id: string, token?: string) {
  if (!pending || pending.cat.id !== id || pending.token !== token) return;
  const preview = pending;
  pending = undefined;
  return preview;
}
