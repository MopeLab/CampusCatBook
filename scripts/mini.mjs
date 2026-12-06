import { copyFileSync, writeFileSync } from "node:fs";
import app from "../miniprogram/src/app.json" with { type: "json" };
const appid = process.env.WX_APPID || "touristappid";
const url = new URL(process.env.API_BASE || "https://localhost:8443/api/v1");
if (
  !/^(wx[0-9a-f]{16}|touristappid)$/i.test(appid) ||
  url.protocol !== "https:" ||
  url.username ||
  url.password ||
  url.search ||
  url.hash ||
  !/^\/api\/v1\/?$/.test(url.pathname)
)
  throw Error("请检查 WX_APPID 和 HTTPS API_BASE");
const dir = "miniprogram/dist/";
for (const path of [
  "app.json",
  "app.wxss",
  ...app.pages.flatMap((page) => [page + ".json", page + ".wxml"]),
])
  copyFileSync("miniprogram/src/" + path, dir + path);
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
      setting: { urlCheck: true, es6: true, skylineRenderEnable: true },
    },
    null,
    2,
  ),
);
