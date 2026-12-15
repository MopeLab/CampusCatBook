import type { components } from "../../generated/api";

export type Submission = components["schemas"]["Submission"];
export type SubmissionPage = components["schemas"]["SubmissionPage"];
export type Diagnostics = components["schemas"]["Diagnostics"];

export const kinds = {
  work: "工作意见反馈",
  app: "小程序反馈",
  other: "其他",
  known: "已收编猫猫照片投稿",
  unknown: "我不知道这是谁",
};
const fields = {
  brand: "设备品牌",
  model: "设备型号",
  system: "操作系统",
  platform: "运行平台",
  wechat: "微信版本",
  sdk: "基础库版本",
  version: "小程序版本",
  renderer: "关于页渲染器",
};
export function diagnosticRows(info?: Diagnostics | null) {
  return (Object.keys(fields) as (keyof Diagnostics)[])
    .filter((key) => info?.[key])
    .map((key) => ({ key, label: fields[key], value: info![key]! }));
}

export function diagnosticText(info?: Diagnostics | null) {
  return diagnosticRows(info)
    .map(({ label, value }) => label + " · " + value)
    .join("\n");
}
