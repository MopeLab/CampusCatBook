import { get, type CatCard, type CatPage } from "./api";

const dayMs = 24 * 60 * 60 * 1000;
const chinaOffset = 8 * 60 * 60 * 1000;
const weekdays = [
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六",
];
const lunarDays = [
  "初一",
  "初二",
  "初三",
  "初四",
  "初五",
  "初六",
  "初七",
  "初八",
  "初九",
  "初十",
  "十一",
  "十二",
  "十三",
  "十四",
  "十五",
  "十六",
  "十七",
  "十八",
  "十九",
  "二十",
  "廿一",
  "廿二",
  "廿三",
  "廿四",
  "廿五",
  "廿六",
  "廿七",
  "廿八",
  "廿九",
  "三十",
];
const suitable = [
  "安静观察 · 远远拍照",
  "摸头 · 挠下巴",
  "按需投喂 · 清理食盆",
  "换清水 · 轻声招呼",
  "等猫靠近 · 轻摸头",
];
const unsuitable = [
  "摸尾巴 · 强抱",
  "喂猫条 · 扰睡",
  "追赶 · 堵路",
  "喂人食 · 开闪光",
  "掀猫窝 · 强摸",
  "摸肚皮 · 拉猫出窝",
];

let lunarCalendar: Intl.DateTimeFormat | undefined;
try {
  const format = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });
  if (format.resolvedOptions().calendar === "chinese") lunarCalendar = format;
} catch {}

export function today(now = Date.now()) {
  const local = now + chinaOffset;
  const date = new Date(local);
  const dayIndex = Math.floor(local / dayMs);
  const parts = lunarCalendar?.formatToParts?.(date);
  const month = parts?.find((part) => part.type === "month")?.value;
  const lunarDay =
    lunarDays[Number(parts?.find((part) => part.type === "day")?.value) - 1];
  return {
    key: date.toISOString().slice(0, 10),
    year: date.getUTCFullYear(),
    solar: date.getUTCMonth() + 1 + "月" + date.getUTCDate() + "日",
    weekday: weekdays[date.getUTCDay()],
    lunar: month && lunarDay ? month + lunarDay : "",
    good: suitable[
      ((dayIndex % suitable.length) + suitable.length) % suitable.length
    ],
    avoid:
      unsuitable[
        ((dayIndex % unsuitable.length) + unsuitable.length) % unsuitable.length
      ],
    untilMidnight: (dayIndex + 1) * dayMs - local,
  };
}

function dailyRank(day: string, id: string) {
  let hash = 2166136261;
  for (const char of day + ":" + id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

export async function dailyCat(day: string) {
  // Rank every published candidate so both the first and later pages have a chance.
  let selected: CatCard | undefined;
  let lowest = Infinity;
  let cursor = "";
  const visited = new Set<string>();
  do {
    const suffix = cursor ? "&cursor=" + encodeURIComponent(cursor) : "";
    const response = await get<CatPage>("/cats?limit=50" + suffix);
    if (response.status !== 200 || !Array.isArray(response.data?.items))
      throw Error("无法读取公开档案");
    for (const cat of response.data.items) {
      const rank = dailyRank(day, cat.id);
      if (rank < lowest || (rank === lowest && cat.id < selected!.id)) {
        selected = cat;
        lowest = rank;
      }
    }
    cursor = response.data.nextCursor || "";
    if (visited.has(cursor)) throw Error("分页游标重复");
    visited.add(cursor);
  } while (cursor);
  return selected;
}
