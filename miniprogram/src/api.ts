import { palette, variables } from "./theme";
import type { components } from "../../generated/api";
import { base } from "./env";
export type Detail = components["schemas"]["CatDetail"];
type Config = components["schemas"]["Config"];
type Cached = { config: Config; etag: string };
const key = "school-v1:" + base;
let cache: Cached | undefined;
try {
  const saved = wx.getStorageSync(key);
  if (validConfig(saved?.config) && typeof saved.etag === "string") cache = saved;
} catch {}
function validCard(card: components["schemas"]["SchoolCard"]) {
  return typeof card?.title === "string" && Array.isArray(card.body) &&
    card.body.every(run => run && typeof run === "object" &&
      ("imageId" in run ? validId(run.imageId) :
        typeof run.text === "string" && (!run.marks || Array.isArray(run.marks))));
}
function validConfig(config?: Config): config is Config {
  return !!config &&
    typeof config.displayName === "string" &&
    typeof config.schoolName === "string" &&
    Array.isArray(config.campuses) &&
    config.campuses.every(c => typeof c?.id === "string" && typeof c.name === "string") &&
    Array.isArray(config.coatColors) &&
    config.coatColors.every(c => typeof c?.code === "string" && typeof c.label === "string") &&
    (!config.sections || [config.sections.home, config.sections.about].every(cards =>
      Array.isArray(cards) && cards.every(validCard))) &&
    [config.notice, config.about].every(card => !card || validCard(card));
}
export const school = () => cache?.config;
export function validId(id: string) { return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id); }
export type CatPage = components["schemas"]["CatPage"];
export type CatCard = CatPage["items"][number];
export type TodayCat = components["schemas"]["TodayCat"];
const todayKey = "today-cat-v1:" + base;
const legacyCoverId = "00000000-0000-4000-8000-000000000000";
const coverCoats = new Set<components["schemas"]["CoatCode"]>([
  "orange", "tabby", "calico", "black", "black-white", "white", "gray", "colorpoint", "other", "unknown",
]);
export const photoCoverId = (id: CatCard["coverId"]) => id === legacyCoverId ? null : id;
export function validDetail(cat: Detail | null | undefined): cat is Detail {
  if (!cat || !validId(cat.id) || !Array.isArray(cat.aliases) ||
    !Array.isArray(cat.photoIds)) return false;
  const coverId = photoCoverId(cat.coverId);
  return coverId === null || (validId(coverId) && cat.photoIds[0] === coverId);
}
export function validToday(value: TodayCat | undefined): value is TodayCat {
  if (
    !value ||
    typeof value.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.date)
  )
    return false;
  const cat = value.cat;
  return (
    cat === null ||
    Boolean(
      cat &&
      validId(cat.id) &&
      validId(cat.campusId) &&
      typeof cat.name === "string" &&
      typeof cat.coatColor === "string" &&
      cat.lifeStatus === "healthy" &&
      (cat.coverId === null || validId(cat.coverId)),
    )
  );
}
export function cachedToday(day: string) {
  try {
    const saved = wx.getStorageSync(todayKey);
    if (validToday(saved) && saved.date === day) return saved;
  } catch {}
}
export function saveToday({ date, cat }: TodayCat) {
  try {
    if (!cat) {
      wx.setStorageSync(todayKey, { date, cat: null });
      return;
    }
    const { coverUrl, ...card } = cat;
    wx.setStorageSync(todayKey, { date, cat: card });
  } catch {}
}
export const placeholderCover = (coat: CatCard["coatColor"]) =>
  "/assets/covers/" + (coverCoats.has(coat) ? coat : "unknown") + ".jpg";
export const lanCovers = base.startsWith("http://");
export const image = (id: string, size = "detail") =>
  base + "/media/" + id + "/" + size;
export function cardLabels(card: CatCard) {
  const config = school();
  return {
    campus: config?.campuses.find((c) => c.id === card.campusId)?.name || "",
    coat:
      config?.coatColors.find((c) => c.code === card.coatColor)?.label || "",
    showAdoptable:
      card.adoptable === true && card.lifeStatus !== "adopted" && card.lifeStatus !== "deceased",
  };
}
export function cardImage(card: CatCard) {
  const id = photoCoverId(card.coverId);
  if (!id) return placeholderCover(card.coatColor);
  return card.coverUrl || (lanCovers ? "" : image(id, "card"));
}
export function lanCover(id: string) {
  // Native HTTP requests also work where the WebView image component rejects LAN URLs.
  return new Promise<string>((resolve, reject) => {
    wx.request<ArrayBuffer>({
      url: image(id, "card"),
      responseType: "arraybuffer",
      timeout: 10000,
      success: ({ statusCode, data }) => {
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : [];
        if (statusCode !== 200 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
          reject(Error("局域网封面响应无效：" + statusCode));
          return;
        }
        resolve("data:image/jpeg;base64," + wx.arrayBufferToBase64(data));
      },
      fail: reject,
    });
  });
}
export async function imageLink(id: string, size = "detail") {
  const { status, data } = await get<{ url: string }>(
    "/media/" + id + "/" + size + "/link",
  );
  if (status !== 200 || !data?.url) throw Error();
  return data.url.startsWith("/")
    ? base.replace(/\/api\/v1$/, "") + data.url
    : data.url;
}
export function appearance() {
  const config = school();
  const colors = palette(config?.primaryColor, config?.theme);
  const name = config?.displayName || "校猫志";
  return { name, style: variables(colors) };
}
export function navigationMetrics() {
  const capsule = wx.getMenuButtonBoundingClientRect?.();
  if (!capsule?.height)
    return {
      navTop: wx.getWindowInfo?.().statusBarHeight ?? 24,
      navHeight: 44,
    };
  return {
    navTop: Math.max(0, capsule.top - Math.max(0, (44 - capsule.height) / 2)),
    navHeight: Math.max(44, capsule.height),
  };
}
export function request<T>(path: string, etag?: string) {
  let task: WechatMiniprogram.RequestTask;
  const response = new Promise<{ status: number; data: T; etag: string }>(
    (resolve, reject) => {
      task = wx.request({
        url: base + path,
        timeout: 10000,
        header: etag ? { "If-None-Match": etag } : {},
        success: (r) =>
          resolve({
            status: r.statusCode,
            data: r.data as T,
            etag: String(
              r.header?.ETag ?? r.header?.Etag ?? r.header?.etag ?? "",
            ),
          }),
        fail: reject,
      });
    },
  );
  return { response, abort: () => task?.abort?.() };
}
export function get<T>(path: string, etag?: string) {
  return request<T>(path, etag).response;
}
let pending: Promise<void> | undefined;
export function refresh() {
  if (!pending)
    pending = get<Config>("/config", cache?.etag)
      .then((r) => {
        if (r.status === 304 && cache) return;
        if (r.status !== 200 || !validConfig(r.data))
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
