# 校猫志 · CampusCatBook

高校猫协可以独立部署校猫志，在 Web 后台建档、保存草稿、上传照片和发布，再从微信小程序按固定 ID 打开猫咪详情。后台编辑已发布档案时，访客继续看到上一次发布的版本。下架会同时撤销详情及该档案独占照片的公开访问。

## 本机启动

安装带 Compose v2 的 Docker，在仓库根复制 `deploy/.env.example` 为 `deploy/.env`，为 `DB_PASSWORD` 和 `POSTGRES_PASSWORD` 分别生成一个随机密码。已有部署请沿用原配置。默认仅监听本机。

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml up -d --build --wait
docker compose --env-file deploy/.env -f deploy/compose.yaml exec api dotnet Api.dll init-admin
```

按提示输入首位管理员的账号和密码。打开 [本机后台](https://localhost:8443/admin/)，新建档案，选择校区和花色，上传一张授权照片，保存草稿，再点击「预览发布」。编辑页显示的档案 ID 可直接用于小程序。

本机使用 Caddy 的本地 CA，浏览器可能提示证书未受信任。可以用下面的命令导出此实例的**公开根证书**，供本地测试客户端校验证书。

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml cp web:/data/caddy/pki/authorities/local/root.crt deploy/local-root.crt
curl --cacert deploy/local-root.crt https://localhost:8443/api/v1/config
```

PostgreSQL、私有图片、登录密钥和证书分别保存在命名卷中。`docker compose --env-file deploy/.env -f deploy/compose.yaml down` 可停机并保留卷。初始化后请妥善保存环境文件。

## 小程序

使用 Node.js 24.19.0 和 npm 11.17.0，在仓库根运行以下命令。

```sh
npm ci --ignore-scripts
npm run build:mini
```

微信开发者工具导入 `miniprogram/dist`。默认构建使用测试号占位和本机 HTTPS 地址。模拟器本地联调时可在该测试项目的详情设置中临时关闭合法域名和证书校验。将后台显示的 ID 粘贴到首页，或在编译模式中设置页面 `pages/cat/detail` 和参数 `id=<档案 ID>`。

真机联调前，在构建环境设置 `WX_APPID` 和 `API_BASE`（如 `https://cats.example.edu/api/v1`），重新构建。手机需能访问这个域名，微信侧需配置合法域名和可信 HTTPS 证书。本机默认地址仅用于桌面调试。

## 开发检查

- `npm run check` 检查格式、OpenAPI 与匿名样例。`npm run build:admin` 构建 Vue 后台，`npm run test:mini` 检查详情、缓存和请求失败时的表现。
- 后端使用 .NET SDK 10.0.404。设置环境变量 `DB_PASSWORD` 为独立开发库密码，然后运行 `docker compose -f deploy/dev.yaml up -d --wait`、`dotnet restore backend --locked-mode` 和 `dotnet test backend --no-restore`。集成测试在本机 55432 端口上创建并清理随机命名的 PostgreSQL 测试库。
- 浏览器端到端测试使用 Playwright。构建小程序并安装 Chromium（`npx playwright install chromium`），或设置 `BROWSER_CHANNEL=msedge` 使用已安装的 Edge。在仓库根运行 `node scripts/smoke.mjs`。测试使用独立实例、合成图片及本机端口 18088 和 18443，最终清理本次测试卷。

[使用与接口约定](docs/contract.md) · [公开 OpenAPI](docs/openapi.json) · [虚构样例](docs/examples.json) · [页面线框](docs/screens.svg)
