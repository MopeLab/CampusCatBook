import { image, validId } from "./api";
import { base } from "./env";

type CachedLogo = { id: string; src: string; expires: number };
const key = "school-logo-v1:" + base;
const maxAge = 24 * 60 * 60 * 1000;
const pending = new Map<string, Promise<string>>();
let cache: CachedLogo[] = [];
try {
  const stored = wx.getStorageSync(key);
  if (Array.isArray(stored)) cache = stored.slice(0, 2).filter(
    entry => validId(entry?.id) && typeof entry.src === "string" &&
      entry.src.startsWith("data:image/png;base64,iVBORw") && Number.isFinite(entry.expires),
  );
} catch {}

export function cachedLogo(id: string | null | undefined) {
  return cache.find((entry) => entry.id === id)?.src ?? "";
}

export async function loadLogo(id: string): Promise<string> {
  if (!validId(id)) return "";
  const entry = cache.find((item) => item.id === id);
  if (entry && entry.expires > Date.now()) return entry.src;
  const existing = pending.get(id);
  if (existing) return existing;

  const loading = new Promise<string>((resolve, reject) => {
    wx.request<ArrayBuffer>({
      url: image(id, "logo"),
      responseType: "arraybuffer",
      timeout: 10000,
      success: ({ statusCode, data }) => {
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : [];
        if (
          statusCode !== 200 ||
          bytes[0] !== 0x89 ||
          bytes[1] !== 0x50 ||
          bytes[2] !== 0x4e ||
          bytes[3] !== 0x47
        ) {
          reject(Error("无法读取学校标识"));
          return;
        }
        resolve("data:image/png;base64," + wx.arrayBufferToBase64(data));
      },
      fail: reject,
    });
  })
    .then((src) => {
      cache = [
        { id, src, expires: Date.now() + maxAge },
        ...cache.filter((item) => item.id !== id),
      ].slice(0, 2);
      try {
        wx.setStorageSync(key, cache);
      } catch {}
      return src;
    })
    .finally(() => pending.delete(id));
  pending.set(id, loading);
  return loading;
}
