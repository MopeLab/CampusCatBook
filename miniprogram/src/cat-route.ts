import type { CatCard } from "./api";

export type CatPreview = CatCard & { src: string };

const routeType = "cat-cover";
const motionKey = "reduce-motion";
export const coverFlightDuration = 280;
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

export function registerCatRoute() {
  if (registered || !wx.router?.addRouteBuilder || !wx.worklet) return;
  try {
    wx.router.addRouteBuilder(routeType, () => {
      const primary = () => {
        "worklet";
        return { opacity: 1 };
      };
      return {
        barrierColor: "rgba(0, 0, 0, 0)",
        barrierDismissible: false,
        barrierLabel: "",
        canTransitionFrom: false,
        canTransitionTo: false,
        maintainState: true,
        opaque: false,
        transitionDuration: 1,
        reverseTransitionDuration: 1,
        handlePrimaryAnimation: primary,
      };
    });
    registered = true;
  } catch (error) {
    console.warn("猫咪封面转场注册失败", error);
  }
}

export function canAnimateCatRoute() {
  return registered && !reduceMotion();
}

export function openCatDetail(
  { id, name, campusId, coatColor, coverId, src }: CatPreview,
  animateCover = false,
  onFailure?: () => void,
) {
  if (opening) return;
  const hero = animateCover && canAnimateCatRoute();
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
