import type { components } from "../../generated/api";

export type CatStatusGroup = components["schemas"]["CatStatusGroup"];
type CatLifeStatus = components["schemas"]["CatLifeStatus"];

export const lifeStatuses: Record<CatLifeStatus, { label: string; date?: string; note?: string }> = {
  healthy: { label: "健康" },
  hospitalized: { label: "送医", date: "送医日期", note: "送医原因" },
  missing: { label: "失踪", date: "失踪日期", note: "失踪说明" },
  adopted: { label: "送养", date: "送养日期", note: "送养说明" },
  deceased: { label: "离世", date: "离世日期", note: "离世原因" },
};
