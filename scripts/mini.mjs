import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import app from "../miniprogram/src/app.json" with { type: "json" };
import { isIPv4 } from "node:net";
const dev = process.argv.includes("--dev");
const appid = process.env.WX_APPID || "touristappid";
const url = new URL(process.env.API_BASE || "https://localhost:8443/api/v1");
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
const tabIcons = app.tabBar.list
  .flatMap(({ iconPath, selectedIconPath }) => [iconPath, selectedIconPath])
  .filter(Boolean);
for (const path of [
  "app.json",
  "app.wxss",
  ...app.pages.flatMap((page) => [page + ".json", page + ".wxml"]),
  ...tabIcons,
]) {
  const destination = dir + path;
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync("miniprogram/src/" + path, destination);
}
writeFileSync(
  dir + "env.js",
  "exports.base=" + JSON.stringify(url.origin + "/api/v1") + ";\n",
);
writeFileSync(
  dir + "project.config.json",
  JSON.stringify(
    {
      appid,
      projectname: "CampusCatBook",
      compileType: "miniprogram",
      setting: { urlCheck: !dev, es6: true, skylineRenderEnable: true },
    },
    null,
    2,
  ),
);
