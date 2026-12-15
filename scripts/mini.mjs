import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { isIPv4 } from "node:net";
import { dirname } from "node:path";
import app from "../miniprogram/src/app.json" with { type: "json" };
const distribution = process.argv.includes("--distribution");
const dev = !distribution && process.argv.includes("--dev");
const appid =
  (distribution ? undefined : process.env.WX_APPID) || "touristappid";
const url = new URL(
  distribution
    ? "https://example.invalid/api/v1"
    : process.env.API_BASE || "https://localhost:8443/api/v1",
);
const local =
  url.hostname === "localhost" ||
  (isIPv4(url.hostname) &&
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname));
if (
  !/^(wx[0-9a-f]{16}|touristappid)$/i.test(appid) ||
  !(url.protocol === "https:" || (dev && local && url.protocol === "http:")) ||
  url.username ||
  url.password ||
  url.search ||
  url.hash ||
  !/^\/api\/v1\/?$/.test(url.pathname)
)
  throw Error(
    "请检查 WX_APPID 和 API_BASE。HTTP 仅限开发构建的本机或私有 IPv4 地址。",
  );
const dir = "miniprogram/dist/";
const source = "miniprogram/src/";
const assetFolders = ["assets/covers", "assets/status"];
const tabIcons = app.tabBar.list
  .flatMap(({ iconPath, selectedIconPath }) => [iconPath, selectedIconPath])
  .filter(Boolean);
for (const path of [
  "app.json",
  "app.wxss",
  "skeleton.wxss",
  "archive-transition.wxml",
  "school-card-body.wxml",
  "assets/coats/unknown.png",
  "assets/home/categories.png",
  "assets/home/random.png",
  "assets/home/feedback.svg",
  "assets/home/sighting.svg",
  "components/calico/head.svg",
  "components/calico/paw.svg",
  "components/calico/wave.svg",
  "components/calico/heart.svg",
  "components/calico/spark.svg",
  ...assetFolders.flatMap((folder) =>
    readdirSync(source + folder)
      .filter((name) => /\.(jpg|png)$/.test(name))
      .map((name) => folder + "/" + name),
  ),
  ...[
    ...app.pages,
    "components/cat-detail/cat-detail",
    "components/calico/calico",
  ].flatMap((page) => {
    const styles = page + ".wxss";
    return [
      page + ".json",
      page + ".wxml",
      ...(existsSync(source + styles) ? [styles] : []),
    ];
  }),
  ...tabIcons,
]) {
  const destination = dir + path;
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(source + path, destination);
}
// 微信小程序使用相对路径加载 JS，把许可证随库一同打包。
const lunarPackage = "node_modules/solarlunar/";
const license = readFileSync(lunarPackage + "LICENSE", "utf8");
const lunar = readFileSync(lunarPackage + "dist/solarlunar.cjs", "utf8");
writeFileSync(
  dir + "solarlunar.js",
  "/*!\n" + license + "\n*/\n" + lunar.replace(/\/\/# sourceMappingURL=.*/, ""),
);
function git(...args) {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}
const commit = git("rev-parse", "--short=7", "HEAD");
const build = {
  version:
    git("describe", "--tags", "--exact-match", "--match", "v[0-9]*", "HEAD") ||
    "0.0.0-dev",
  commit: commit || "未知",
  branch:
    git("branch", "--show-current") ||
    process.env.GITHUB_HEAD_REF ||
    (process.env.GITHUB_REF_TYPE === "branch" && process.env.GITHUB_REF_NAME) ||
    (commit ? "分离 HEAD" : "未知"),
};
writeFileSync(
  dir + "school.config.js",
  `// 改为本校的 HTTPS API 地址，保留 /api/v1。AppID 填在 project.config.json 的 appid 字段。\nmodule.exports = { apiBase: ${JSON.stringify(url.origin + "/api/v1")} };\n`,
);
writeFileSync(
  dir + "env.js",
  `exports.base=require("./school.config.js").apiBase.trim().replace(/\\/+$/, "");\n` +
    `exports.build=${JSON.stringify(build)};\n`,
);
writeFileSync(
  dir + "project.config.json",
  JSON.stringify(
    {
      appid,
      projectname: "CampusCatBook",
      compileType: "miniprogram",
      packOptions: {
        include: assetFolders.map((value) => ({ type: "folder", value })),
      },
      setting: {
        urlCheck: !dev,
        es6: true,
        skylineRenderEnable: true,
        compileWorklet: true,
      },
    },
    null,
    2,
  ),
);
