import { palette } from "./theme";
import type { components } from "../../generated/api";
import { base } from "./env";
export type Detail = components["schemas"]["CatDetail"];
type Config = components["schemas"]["Config"];
type Cached = { config: Config; etag: string };
const key = "school-v1:" + base;
let cache: Cached | undefined;
try {
  cache = wx.getStorageSync(key) || undefined;
} catch {}
export const school = () => cache?.config;
export const validId = (id: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
export type CatPage = components["schemas"]["CatPage"];
export const image = (id: string, size = "detail") =>
  base + "/media/" + id + "/" + size;
export function appearance() {
  const config = school();
  const {
    accent,
    accentStrong,
    accentSoft,
    canvas,
    ink,
    muted,
    paper,
    surface,
    line,
  } = palette(config?.primaryColor, config?.theme);
  const name = config?.displayName || "校猫志";
  wx.setNavigationBarTitle?.({ title: name });
  wx.setNavigationBarColor?.({
    backgroundColor: accent,
    frontColor: ink === "#FFFCF7" ? "#ffffff" : "#000000",
  });
  return {
    name,
    style:
      "--accent:" +
      accent +
      ";--accent-strong:" +
      accentStrong +
      ";--accent-soft:" +
      accentSoft +
      ";--canvas:" +
      canvas +
      ";--ink:" +
      ink +
      ";--muted:" +
      muted +
      ";--paper:" +
      paper +
      ";--surface:" +
      surface +
      ";--line:" +
      line +
      ";background:" +
      paper,
  };
}

export function get<T>(path: string, etag?: string) {
  return new Promise<{ status: number; data: T; etag: string }>(
    (resolve, reject) =>
      wx.request({
        url: base + path,
        timeout: 10000,
        header: etag ? { "If-None-Match": etag } : {},
        success: (r) =>
          resolve({
            status: r.statusCode,
            data: r.data as T,
            etag: String(r.header.ETag ?? r.header.Etag ?? r.header.etag ?? ""),
          }),
        fail: reject,
      }),
  );
}
let pending: Promise<void> | undefined;
export function refresh() {
  if (!pending)
    pending = get<Config>("/config", cache?.etag)
      .then((r) => {
        if (r.status === 304 && cache) return;
        if (
          r.status !== 200 ||
          !Array.isArray(r.data?.campuses) ||
          !Array.isArray(r.data?.coatColors)
        )
          throw Error();
        cache = { config: r.data, etag: r.etag };
        try {
          wx.setStorageSync(key, cache);
        } catch {}
      })
      .finally(() => {
        pending = undefined;
      });
  return pending;
}
