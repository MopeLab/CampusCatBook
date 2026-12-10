# 校猫志文档站

这是校猫志的独立 Fumadocs 应用。教程在 `content/docs/`，各级 `meta.json` 控制导航。已有的 `contract.md`、`operations.md`、`visual-language.md`、`examples.json` 和 `openapi.json` 保留在原路径。修改 `openapi.json` 后重新构建，接口栏目与公开的 `/openapi.json` 会一起更新。

## 本地开发

在 `docs/` 中使用 Node.js 24 LTS。

```sh
npm ci
npm run dev
```

在浏览器打开 `http://localhost:3000/`。用 `npm run check` 进行类型检查，用 `npm run build` 生成静态站点到 `out/`。要模拟静态托管，可运行 `python -m http.server 8080 --directory out`，再打开 `http://localhost:8080/`。

## 腾讯云 EdgeOne Pages

导入包含文档站源码的 GitHub 分支，将项目根目录设成 `docs`。将框架设为 **Next.js 静态导出**。目录内的 `edgeone.json` 提供以下设置。

| 设置     | 值              |
| -------- | --------------- |
| Node.js  | `24.11.0`       |
| 安装命令 | `npm ci`        |
| 构建命令 | `npm run build` |
| 输出目录 | `out`           |

也可以本地构建后直接上传 `docs/out/`。站点无需环境变量。部署后应能刷新 `/docs/deploy/prepare/`、访问 `/openapi.json`，并通过站内搜索找到「提交审核」。[腾讯云静态框架指南](https://edgeone.cloud.tencent.com/pages/document/162936698973245440) · [项目构建配置](https://cloud.tencent.com/document/product/1552/127389)

首页校园猫咪为 ImageGen 生成的示意图，源资产用于本站视觉展示。文件位于 `public/campus-cat.webp`。
