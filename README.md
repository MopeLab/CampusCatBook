# 校猫志 | CampusCatBook

高校猫协可以独立部署校猫志，在 Web 后台建档、保存草稿、上传照片和发布。小程序首页展示小黄历和今日猫猫，可以直接进入分类或随机打开一份公开档案。分类页支持按名字或别名搜索、按花色和校区筛选。访客可以查看相册并分享固定 ID 的详情页。后台编辑已发布档案时，访客继续看到上一次发布的版本。下架后，API 停止公开详情及该档案独占的照片。

## 本机快速上手 | 直接构建容器

运行以下命令克隆本仓库。

```sh
git clone --depth 1 https://github.com/MopeLab/CampusCatBook.git
cd CampusCatBook
```

安装带 Compose v2 的 Docker，在仓库根复制 `deploy/.env.example` 为 `deploy/.env`，为 `DB_PASSWORD` 和 `POSTGRES_PASSWORD` 分别生成一个随机密码。已有部署请沿用原配置。默认仅监听本机。

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml up -d --build --wait
docker compose --env-file deploy/.env -f deploy/compose.yaml logs api
```

API 启动时若发现数据库没有管理员账号，会初始化 `admin` 并将 12 位随机密码写入日志。

打开本机后台登录，修改初始密码，即可开始您的编辑。

本机使用 Caddy 的本地 CA，浏览器可能提示证书未受信任。可以用下面的命令导出此实例的**公开根证书**，供本地测试客户端校验证书。

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml cp web:/data/caddy/pki/authorities/local/root.crt deploy/local-root.crt
curl --cacert deploy/local-root.crt https://localhost:8443/api/v1/config
```

PostgreSQL、私有图片、登录密钥和证书分别保存在命名卷中。`docker compose --env-file deploy/.env -f deploy/compose.yaml down` 可停机并保留卷。初始化后请妥善保存环境文件。

管理员可在「图片存储」切换本地存储或阿里云 OSS，并设置公开图片的缓存周期。配置和手动迁移步骤见[图片存储与缓存](docs/operations.md#图片存储与缓存)。

## 学校与人员

管理员在「学校设置」修改名称、上传标识、预览主题和调整校区顺序，然后保存。校区仍有公开档案时，点击「迁出」进入已发布列表，逐份更换校区、保存并确认发布，再回到设置停用原校区。重新发布会公开该份草稿的全部改动，请先核对预览。

管理员和编辑员都能在「展示卡片」编辑首页注意事项和关于卡片。选中文字后可应用粗体、斜体、下划线和删除线。清空注意事项正文即可隐藏该卡片。关于卡片可沿用学校标识，也可上传独立标识或隐藏标识。上传时拖动并缩放图片，确认圆形裁切后保存相应设置。

在「人员账号」创建编辑员或管理员。编辑员可以建档、发布和下架。管理员可以调整角色、停用账号，在「操作记录」按对象 ID 和时间查询变更。调整权限或密码后旧会话失效。遇到版本冲突时，在新窗口核对最新版本，再手动合并需要保留的内容。

新密码为 8 至 256 位，须含大小写字母和数字，符号可选。需要恢复 `admin` 时，可通过运维命令重新生成密码。[重置管理员](docs/operations.md#重置管理员)

## 小程序

### Windows 局域网 HTTP 调试

先启动本机 Compose 部署，再从仓库根运行以下 PowerShell 命令。将 IP 换成本机实际网卡地址。

```powershell
docker compose --env-file deploy/.env -f deploy/compose.yaml -f deploy/lan.yaml up -d --no-deps lan
$env:LAN_IP = "10.125.3.40" # 示例地址
$env:API_BASE = "http://${env:LAN_IP}:8090/api/v1"
npm run build:mini:dev
node scripts/lan-proxy.mjs
```

保持最后一个进程运行，导入或重新编译 `miniprogram/dist`。用同一局域网的手机浏览器打开 `http://<网卡IP>:8090/api/v1/config` 可检查连通性。代理仅转发公开图鉴请求。按 Ctrl+C 停止前台代理。发布时将 `API_BASE` 改为正式 HTTPS 地址，使用 `npm run build:mini` 恢复合法域名校验。

使用 Node.js 24.19.0 和 npm 11.17.0，在仓库根运行以下命令。

```sh
npm ci --ignore-scripts
npm run build:mini
```

微信开发者工具导入 `miniprogram/dist`。默认构建使用本机 HTTPS 地址。若开发者工具拒绝占位值 `touristappid`，请设置 `WX_APPID` 为有权限的测试号或学校 AppID，再重新构建。模拟器本地联调时可在该测试项目的详情设置中临时关闭合法域名和证书校验。可从首页打开今日猫猫，或到「分类」浏览、搜索和使用「按 ID 查看」。在编译模式中也可设置页面 `pages/cat/detail` 和参数 `id=<档案 ID>`。

真机联调前，在构建环境设置 `WX_APPID` 和 `API_BASE`（如 `https://cats.example.edu/api/v1`），重新构建。手机需能访问这个域名，微信侧需配置合法域名和可信 HTTPS 证书。本机默认地址仅用于桌面调试。

首页、分类和详情均使用 Skyline。构建会开启 Skyline 渲染调试和 Worklet 编译，供封面转场使用。`project.private.config.json` 的同名设置优先于构建生成的 `project.config.json`。

## 开发检查

- `npm run check` 检查格式、OpenAPI 与匿名样例。`npm run build:admin` 构建 Vue 后台，`npm run test:mini` 检查详情、缓存和请求失败时的表现。
- 后端使用 .NET SDK 10.0.404。设置环境变量 `DB_PASSWORD` 为独立开发库密码，然后运行 `docker compose -f deploy/dev.yaml up -d --wait`、`dotnet restore backend --locked-mode` 和 `dotnet test backend --no-restore`。集成测试在本机 55432 端口上创建并清理随机命名的 PostgreSQL 测试库。
- 浏览器端到端测试使用 Playwright。构建小程序并安装 Chromium（`npx playwright install chromium`），或设置 `BROWSER_CHANNEL=msedge` 使用已安装的 Edge。在仓库根运行 `node scripts/smoke.mjs`。测试使用同一组镜像创建两套独立实例，使用合成图片及本机端口 18088、18443、19088、19443，最终清理本次测试卷。浏览器请求通过 Playwright 转发到本机，由 Node 在测试进程内校验两套 Caddy 根证书。
- 如果默认测试网段 `172.29.88.0/24` 或 `172.29.89.0/24` 已被占用，可用 `SMOKE_NETWORK_PREFIX` 和 `SMOKE_SECOND_NETWORK_PREFIX` 分别指定空闲网段的前三段，例如 `172.29.90` 和 `172.29.91`。

[学校接入、备份恢复与升级](docs/operations.md)

[使用与接口约定](docs/contract.md) · [公开 OpenAPI](docs/openapi.json) · [虚构样例](docs/examples.json)
