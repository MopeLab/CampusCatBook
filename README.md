# 校猫志 | CampusCatBook

校猫志是由 MopeLab 开发、供高校猫协自行部署的通用、易配置、快部署的校园猫猫图鉴小程序及其后端。

高校猫协可以独立部署校猫志，在 Web 后台建档、保存草稿、上传照片和发布。小程序首页将小黄历和今日猫猫放在同一张日签里，可通过「分类找猫」或「随机传送」查看档案。分类页支持按名字或别名搜索、按花色、校区和状态筛选。访客可以查看相册并分享固定 ID 的详情页。后台编辑已发布档案时，访客继续看到上一次发布的版本。下架后，API 停止公开详情及该档案独占的照片。

[前往阅读文档](https://ccb.mopelab.com/)

## 本机快速部署 | 下载 Release 构建

> [!IMPORTANT]
> 请阅读[完整部署文档](https://ccb.mopelab.com/docs/deploy/prepare/)以获得最佳体验。下述内容仅面向有经验开发者。

### 下载构建产物

打开 [Latest GitHub Release](https://github.com/MopeLab/CampusCatBook/releases/latest) ，下载 `campuscatbook-deploy-vx.x.x.tar.gz` 和 `campuscatbook-mini-vx.x.x.zip` 。

其中 `campuscatbook-deploy-vx.x.x.tar.gz` 包含了 ASP.NET 后端以及管理面板的 Docker Compose 文件。

> 请将 `vx.x.x` 替换为您看到的实际 Release 版本号，下同。
> `v1.0.0` 的部署包使用文件名 `campuscatbook-deploy.tar.gz`，解包时请使用该文件名。

### 解包并准备配置文件

在构建产物下载目标目录内执行

```sh
mkdir -p campuscatbook-deploy
tar -xzf campuscatbook-deploy-vx.x.x.tar.gz -C campuscatbook-deploy
cd campuscatbook-deploy
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

编辑 deploy/.env。用 `openssl rand -hex 32` 分别生成 DB_PASSWORD 和 POSTGRES_PASSWORD。将 DOMAIN 填为目标域名 (例如 `cats.example.com` )，如在本地调试则使用 `localhost` 。

下面提供了一个示例。

```env
DB_PASSWORD=b656c087e61b201d03527ea7fbfdcf330fc47336145157d35a2b4de4335fc1d4
POSTGRES_PASSWORD=0b4579ad9bf8c114a597b0b0f53a270ef3b2e5c9ab291aa42dc7797314d803d2
DOMAIN=localhost
BIND=127.0.0.1
HTTP_PORT=8088
HTTPS_PORT=8443
NETWORK_PREFIX=172.29.87
API_IMAGE=ghcr.io/mopelab/campuscatbook-api:v1.0.0
WEB_IMAGE=ghcr.io/mopelab/campuscatbook-web:v1.0.0
OSS_BUCKET=
OSS_REGION=
OSS_CUSTOM_DOMAIN=
OSS_ACCESS_KEY_ID=
OSS_ACCESS_KEY_SECRET=
```

若暂无意向使用阿里云 OSS 作为图片存储方式，可将 `OSS_` 开头的环境变量留空。

### 启动 Compose

确保您的本机已安装带 Compose v2 的 Docker 。

在解包目录拉取镜像并启动。Compose 会初始化 PostgreSQL、执行数据库迁移，再启动 API 和管理后台：

```sh
dc() { docker compose -p campuscat-school --env-file deploy/.env -f deploy/compose.yaml -f deploy/release.yaml "$@"; }
dc pull
dc up -d --wait
dc exec -T api dotnet Api.dll probe
dc logs api
```

首次启动时，从 `dc logs api` 读取 `admin` 的一次性初始密码。打开 https://localhost:8443/admin/ ，登录后请立即修改密码。

### 配置并发布小程序

解压 `campuscatbook-mini-vx.x.x.zip` 。

打开 `project.config.json` ，将 `appid` 改为测试 AppId 或您正式申请的 AppId。

再打开 `school.config.js` , 将 `apiBase` 改为您后端 API 所在的 Endponint 。例如 `https://cats.example.com/api/v1` 。

## 开发与贡献 | 直接构建容器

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

已有燕园猫速查手册数据的学校，可将 Serverless 导出的猫咪资料批量导入为草稿。[从阿里云 Serverless 迁移猫咪档案](docs/operations.md#从阿里云-serverless-迁移猫咪档案)

## 学校与人员

管理员在「学校设置」修改名称、上传标识、调整校区顺序。小程序提供[六套配色](docs/visual-language.md#学校配色)，也可自选底色和主色。预览后点击「保存设置」。

校区仍有公开档案时，点击「迁出」进入已发布列表，逐份更换校区、保存并确认发布，再回到设置停用原校区。重新发布会公开该份草稿的全部改动，请先核对预览。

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

微信开发者工具导入 `miniprogram/dist`。默认构建使用本机 HTTPS 地址。若开发者工具拒绝占位值 `touristappid`，请设置 `WX_APPID` 为有权限的测试号或正式注册的小程序 AppID，再重新构建。模拟器本地联调时可在该测试项目的详情设置中临时关闭合法域名和证书校验。可从首页打开今日猫猫，或到「分类」浏览、搜索和使用「按 ID 查看」。在编译模式中也可设置页面 `pages/cat/detail` 和参数 `id=<档案 ID>`。

真机联调前，在构建环境设置 `WX_APPID` 和 `API_BASE`（如 `https://cats.example.com/api/v1`），重新构建。手机需能访问这个域名，微信侧需配置合法域名和可信 HTTPS 证书。本机默认地址仅用于桌面调试。

首页、分类、关于和独立详情页都使用 Skyline。构建会开启 Skyline 渲染调试和 Worklet 编译，供封面转场使用。`project.private.config.json` 的同名设置优先于构建生成的 `project.config.json`。

## 开发检查

- 推送到 `dev` 或向 `dev` 发起 PR 会构建 API、管理后台和小程序，并运行标记为 `Category=Core` 的 PostgreSQL 集成测试。
- `dev` 向 `main` 的 PR 合并时，只有修改 `VERSION` 才触发正式发布。GitHub Actions 发布同版本的 GHCR 镜像、通用小程序 ZIP 与部署包。各猫协下载小程序包后可自行配置 AppID 和 API 地址。[正式发布](docs/operations.md#正式发布)
- `npm run check` 检查格式、OpenAPI 与匿名样例。`npm run build:admin` 构建 Vue 后台，`npm run test:mini` 检查详情、缓存和请求失败时的表现。
- 后端使用 .NET SDK 10.0.404。设置环境变量 `DB_PASSWORD` 为独立开发库密码，然后运行 `docker compose -f deploy/dev.yaml up -d --wait`、`dotnet restore backend --locked-mode` 和 `dotnet test backend --no-restore`。集成测试在本机 55432 端口上创建并清理随机命名的 PostgreSQL 测试库。
- 发版前运行独立 Compose 环境的 HTTPS 验收。[发版验收](docs/operations.md#发版验收)

[学校接入、备份恢复与升级](docs/operations.md)

[文档站源码与部署](docs/README.md) · [使用与接口约定](docs/contract.md) · [OpenAPI](docs/openapi.json) · [虚构样例](docs/examples.json)
