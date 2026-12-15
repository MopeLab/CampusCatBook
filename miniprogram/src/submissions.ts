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
const groups = [
  {
    heading: "设备与网络",
    fields: {
      brand: "设备品牌",
      model: "设备型号",
      system: "操作系统",
      platform: "运行平台",
      networkType: "网络类型",
    },
  },
  {
    heading: "微信与小程序",
    fields: {
      wechat: "微信版本",
      sdk: "基础库版本",
      version: "小程序版本",
      renderer: "关于页渲染器",
      fontSizeSetting: "微信字号",
      fontSizeScaleFactor: "字体缩放比例",
    },
  },
  {
    heading: "屏幕与反馈页窗口",
    fields: {
      screenWidth: "屏幕宽度",
      screenHeight: "屏幕高度",
      pixelRatio: "设备像素比",
      windowWidth: "可用窗口宽度",
      windowHeight: "可用窗口高度",
      screenTop: "窗口顶部 Y 坐标",
      statusBarHeight: "状态栏高度",
    },
  },
  {
    heading: "安全区域（竖屏正方向）",
    fields: {
      safeAreaWidth: "安全区域宽度",
      safeAreaHeight: "安全区域高度",
      safeAreaLeft: "左边界 X 坐标",
      safeAreaTop: "上边界 Y 坐标",
      safeAreaRight: "右边界 X 坐标",
      safeAreaBottom: "下边界 Y 坐标",
    },
  },
] satisfies {
  heading: string;
  fields: Partial<Record<keyof Diagnostics, string>>;
}[];

function displayValue(key: keyof Diagnostics, value: string) {
  if (key === "networkType") {
    const types: Record<string, string> = {
      wifi: "Wi-Fi",
      none: "无网络",
      unknown: "未知",
    };
    return Object.prototype.hasOwnProperty.call(types, value)
      ? types[value]
      : value.toUpperCase();
  }
  if (key === "pixelRatio" || key === "fontSizeScaleFactor") return value + "×";
  if (
    key.startsWith("safeArea") ||
    key.startsWith("screen") ||
    key.startsWith("window") ||
    key === "statusBarHeight" ||
    key === "fontSizeSetting"
  )
    return value + " px";
  return value;
}

export function diagnosticGroups(info?: Diagnostics | null) {
  return groups
    .map(({ heading, fields }) => ({
      heading,
      rows: (Object.keys(fields) as (keyof Diagnostics)[]).flatMap((key) => {
        const value = info?.[key];
        return value
          ? [
              {
                key,
                label: fields[key],
                value,
                display: displayValue(key, value),
              },
            ]
          : [];
      }),
    }))
    .filter((group) => group.rows.length);
}

export function diagnosticText(info?: Diagnostics | null) {
  return diagnosticGroups(info)
    .map(
      ({ heading, rows }) =>
        heading +
        "\n" +
        rows.map(({ label, display }) => label + " · " + display).join("\n"),
    )
    .join("\n\n");
}
