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
  // 日常互动
  '适量投喂', '喂水', '摸摸', '陪伴',
  '玩耍', '拍照', '探望', '偶遇',
  // 日常照料
  '添粮', '换水', '清洁食盆', '整理猫窝',
  '搭建猫窝',
  // 互动
  '观察猫猫', '记录猫猫', '与猫对视',
  '欣赏猫猫', '夸夸猫猫', '寻找猫猫',
  '给猫画像', '分享猫片', '静静陪伴',
  '远远观望', '收获猫缘', '随缘遇猫',
];

const unsuitable = [
  // 不当互动
  '追逐猫猫', '惊吓猫猫', '强行抚摸',
  '强行抱猫', '拉拽尾巴', '闪光拍照',
  // 不当投喂
  '过度投喂', '投喂剩饭', '过量喂零食',
  '随意投喂', '投喂猫条', '投喂人食',
  // 趣味提醒
  '叫醒猫猫', '打扰猫梦', '打扰进食',
  '打扰哺乳', '围观猫猫', '强行贴贴',
  '打扰午睡', '强求猫缘', '打扰梳毛',
  '强行合照', '擅闯猫窝', '打扰独处',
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

function dailyPair(entries: readonly string[], day: string, group: string) {
  const first = dailyRank(day, group + ":first") % entries.length;
  const slot = dailyRank(day, group + ":second") % (entries.length - 1);
  const second = slot < first ? slot : slot + 1;
  return entries[first] + " · " + entries[second];
}

export function today(now = Date.now()) {
  const local = now + chinaOffset;
  const date = new Date(local);
  const dayIndex = Math.floor(local / dayMs);
  const parts = lunarCalendar?.formatToParts?.(date);
  const month = parts?.find((part) => part.type === "month")?.value;
  const lunarDay =
    lunarDays[Number(parts?.find((part) => part.type === "day")?.value) - 1];
  const key = date.toISOString().slice(0, 10);
  return {
    key,
    year: date.getUTCFullYear(),
    solar: date.getUTCMonth() + 1 + "月" + date.getUTCDate() + "日",
    weekday: weekdays[date.getUTCDay()],
    lunar: month && lunarDay ? month + lunarDay : "",
    good: dailyPair(suitable, key, "suitable"),
    avoid: dailyPair(unsuitable, key, "unsuitable"),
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
