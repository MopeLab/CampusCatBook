import type { components } from "../../generated/api";

export type CatStatusGroup = components["schemas"]["CatStatusGroup"];
type CatLifeStatus = components["schemas"]["CatLifeStatus"];

export const genders = { male: "公", female: "母", unknown: "未知" } satisfies Record<
  components["schemas"]["CatGender"], string
>;

export const neuterStatuses = {
  neutered: "已绝育",
  unneutered: "未绝育",
  unknown: "未知",
} satisfies Record<components["schemas"]["CatNeuterStatus"], string>;

export const lifeStatuses: Record<
  CatLifeStatus,
  { label: string; icon: string; date?: string; note?: string }
> = {
  healthy: { label: "健康", icon: "/assets/status/healthy.png" },
  hospitalized: {
    label: "送医",
    icon: "/assets/status/hospitalized.png",
    date: "送医日期",
    note: "送医原因",
  },
  missing: {
    label: "失踪",
    icon: "/assets/status/missing.png",
    date: "失踪日期",
    note: "失踪说明",
  },
  adopted: {
    label: "送养",
    icon: "/assets/status/adopted.png",
    date: "送养日期",
    note: "送养说明",
  },
  deceased: {
    label: "离世",
    icon: "/assets/status/deceased.png",
    date: "离世日期",
    note: "离世原因",
  },
};
