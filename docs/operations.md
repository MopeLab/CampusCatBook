# 学校接入与运维

## 首次部署

每所学校使用独立的 Compose 项目、域名、数据卷、密码和微信 AppID。服务器需要 Docker 和 Compose v2。以下命令在 Linux 服务器的部署包根目录执行。

1. 从 [GitHub Releases](https://github.com/MopeLab/CampusCatBook/releases) 下载同一版本的 `campuscatbook-deploy.tar.gz` 和 `SHA256SUMS`。运行 `sha256sum -c --ignore-missing SHA256SUMS`，确认部署包校验通过后解包。
2. 让域名指向服务器，开放 Caddy 使用的 TCP 80 和 443。复制 `deploy/.env.example` 为 `deploy/.env` 并设为仅自己可读。分别用 `openssl rand -hex 32` 生成 `DB_PASSWORD` 和 `POSTGRES_PASSWORD`。将 `DOMAIN` 设为目标域名，`BIND` 设为 `0.0.0.0`，`HTTP_PORT`、`HTTPS_PORT` 设为 `80`、`443`。同一主机部署多个实例时，为每个实例分配不同的 Compose 项目名、监听地址或入口端口和 `NETWORK_PREFIX`。
3. 在 `deploy/.env` 设置 `API_IMAGE=ghcr.io/mopelab/campuscatbook-api:<版本>` 和 `WEB_IMAGE=ghcr.io/mopelab/campuscatbook-web:<版本>`，两处均使用该发布的标签。若镜像需要登录，由部署账号先登录 GHCR。部署后记录两份镜像的摘要。

```sh
dc() { docker compose -p campuscat-school --env-file deploy/.env -f deploy/compose.yaml -f deploy/release.yaml "$@"; }
dc pull
dc up -d --wait
dc exec -T api dotnet Api.dll probe
dc logs api
```

> 下述 sh 指令里若提示未找到 `dc` ，请在项目根目录执行
>
> ```sh
> dc() { docker compose -p campuscat-school --env-file deploy/.env -f deploy/compose.yaml -f deploy/release.yaml "$@"; }
> ```
>
> 再重新执行目标指令。

API 启动时应用数据库迁移。数据库没有管理员账号时，API 初始化 `admin`，并在日志中输出一次 12 位随机密码。已有任何管理员账号时沿用现有账号和密码。请限制 API 日志的读取权限，并及时修改密码。

打开 `https://<目标域名>/admin/`，用管理员账号登录并修改初始密码。配置学校名称、标识、主题、校区和人员账号。建档时使用已获授权的照片，可填写出没地点。发布一只测试猫，核对 `/api/v1/config`、首页列表、档案和图片，并在服务重启后复查。同机各实例在 `dc` 中使用自己的项目名和环境文件。

## 重置管理员

在目标实例执行以下命令。命令会输出 `admin` 的新随机密码。已有同名账号时保留其 ID，启用账号、解除锁定、恢复管理员权限，并撤销旧会话。其他账号继续使用原有凭证和会话。

```sh
dc exec -T api dotnet Api.dll init-admin
```

如果 API 容器未运行，可用 `dc run --rm -T api init-admin`。登录后在「修改密码」设置新密码，长度为 8 至 256 位，须含大小写字母和数字，符号可选。

## 微信小程序与日常编辑

从 GitHub Release 下载 `campuscatbook-mini-vX.Y.Z.zip`，校验后解压，将包含 `project.config.json` 的目录导入微信开发者工具。使用其他学校的 AppID 或 API 域名时，从同版本 Git 标签检出源码，使用仓库规定的 Node.js 和 npm 运行 `npm ci --ignore-scripts`，设置学校自己的 `WX_APPID` 和 `API_BASE=https://<学校域名>/api/v1` 后运行 `npm run build:mini`，导入 `miniprogram/dist`。

在学校账号后台登记实际使用的 HTTPS 请求和下载域名。用 iOS 和 Android 手机启用域名校验，分别检查首页检索、随机猫猫、组合筛选、图片放大、弱网重试、群聊分享冷启动及已下架链接，再上传代码并提交平台审核。记录手机系统、微信和基础库版本。

发布带「随机猫猫」入口的小程序前，先部署支持 `GET /api/v1/cats/random` 的 API，确认有公开档案时返回 200，空图鉴返回 204。使用局域网 HTTP 调试入口时同步更新 LAN 代理配置。此功能无需数据库迁移。

发布使用新「今日猫猫」接口的小程序前，先部署支持 `GET /api/v1/cats/today` 的 API，并更新用于局域网调试的 LAN 代理。此功能无需数据库迁移。

编辑员先保存草稿，核对封面顺序、公开文字和校区，再确认发布。编辑已发布档案期间，访客仍读取上一公开版本。下架后旧分享链接会显示档案不可见，群聊里的旧卡片标题和缩略图可能留存。换届时先用新管理员账号完成登录和发布权限验证，再停用离任账号，交接微信主体、域名、GHCR、备份和恢复材料。已初始化的 PostgreSQL 要通过数据库角色和部署配置一起轮换密码，直接修改环境文件会使 API 和数据库凭证不一致。

## 图片存储与缓存

默认保存在本地 `photos` 卷。使用阿里云 OSS 时，在部署环境中设置 `OSS_BUCKET`、`OSS_REGION`（如 `cn-hangzhou`）、`OSS_ACCESS_KEY_ID` 和 `OSS_ACCESS_KEY_SECRET`。启用私有 Bucket，给服务端账号授予该 Bucket 对象的读取、写入和删除权限。凭据仅供 API 使用。重新创建 API 容器后，管理员可以在后台「图片存储」切换 Provider，开启或关闭公开图片缓存，或将周期设为 1 至 3600 秒。默认开启并使用 300 秒。后台预览始终使用禁止缓存的响应。

切换猫照存储时暂停图片上传和发布，从当前存储复制已处理的猫照到目标存储。保留 `<32 位无连字符的小写 UUID>/card.jpg`、`detail.jpg` 和 `share.jpg` 的相对路径。校验文件完整后，在后台保存切换，分别检查已发布档案、草稿预览和新上传。占位图内置在小程序中，后台通用占位图随 API 部署。

学校标识和关于标识始终保存在本地持久化 `photos` 卷下的 `<32 位无连字符的小写 UUID>/logo.png`，并随该卷备份。若旧版学校标识只保存在 OSS，升级前将对应 `logo.png` 原路径复制到该卷，或升级后在「学校设置」重新裁切上传。标识通过同源 PNG 地址访问，独立缓存 24 小时。

升级无照片档案的返回格式时先更新小程序，再升级 API。新小程序兼容旧 API 返回的固定封面 ID。升级后用 `coverId: null` 和空 `photoIds` 表示无照片，数据库无需迁移。

OSS 使用可由访客访问的 HTTPS 域名。默认是 Bucket 公网域名。如果区域的默认域名限制图片预览，可以在 OSS 绑定 HTTPS 自定义域名，再将裸域名填入 `OSS_CUSTOM_DOMAIN`。在微信后台配置实际图片域名为下载合法域名并验证真机。更换 Provider、关闭缓存和下架只影响后续请求。客户端已缓存的图片保留到缓存到期，已签发的链接保留到签名到期。

## 联合备份与恢复

提前公告维护窗口。停掉 Web 和 API，等待它们完全退出后再备份。以下示例同时保留档案数据库、照片卷、登录密钥和 Caddy 数据。备份目录及 `deploy/.env` 都需要受限权限，复制到其他位置前加密。Caddy 的数据可能含证书私钥。

使用 OSS 时，在同一停写窗口获取 Bucket 中媒体对象的备份，恢复时将对象按原键还原至对应 Bucket，再启用服务。

```sh
umask 077
backup="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
dc stop web api
dc exec -T db pg_dump -U cats -d cats --format=custom > "$backup/cats.dump"
dc run --rm --no-deps -T --user root --entrypoint tar api \
  -C / -czf - photos keys > "$backup/api.tar.gz"
dc run --rm --no-deps -T --user root --entrypoint tar web \
  -C / -czf - data config > "$backup/caddy.tar.gz"
dc images > "$backup/images.txt"
dc exec -T db psql -U cats -d cats -Atc \
  'SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY "MigrationId"' \
  > "$backup/migrations.txt"
(cd "$backup" && sha256sum cats.dump api.tar.gz caddy.tar.gz images.txt migrations.txt > SHA256SUMS)
dc up -d --wait
```

逐条核对命令退出状态。任一步失败就将本次备份标为失败，排查后重新备份。单独加密保存对应的环境文件、镜像摘要和部署包。备份成功后用 `dc exec -T api dotnet Api.dll probe` 检查服务，再抽查已发布档案和照片。

恢复演练应使用空白项目和新卷，先使用原发布版本及独立的网络和端口。在隔离主机恢复原域名和 Caddy 卷。若仅用本地域名测试，可以让 Caddy 创建新的证书卷。用恢复目标的 `dc` 执行以下步骤，直到成功启动前保持入口关闭。

```sh
(cd "$backup" && sha256sum -c SHA256SUMS)
dc pull
dc up -d --wait db
dc exec -T db pg_restore -U cats -d cats --exit-on-error --single-transaction < "$backup/cats.dump"
dc run --rm --no-deps -T --user root --entrypoint tar api \
  -C / -xzf - < "$backup/api.tar.gz"
dc run --rm --no-deps -T --user root --entrypoint tar web \
  -C / -xzf - < "$backup/caddy.tar.gz"
dc up -d --wait
dc exec -T api dotnet Api.dll probe
```

核对迁移版本、档案条数、照片文件数、公开图、草稿权限、旧分享 ID 和管理员登录，再恢复流量。记录恢复耗时和备份时间。生产恢复涉及备份之后的写入时，先保存故障现场副本，确认这些写入如何补录。

## 升级、回退与排障

阅读目标版本的发布说明。在隔离副本先恢复最近一次备份，再拉取目标版本镜像，执行 `dc stop web api`、`dc up -d --wait` 和就绪检查。正式升级前重新备份一次，保留旧部署包与旧镜像摘要。迁移失败时保持入口关闭，查看 `dc ps -a` 与 `dc logs --tail 100 migrate`。数据库结构仍与旧版兼容时可恢复旧镜像；否则在空白项目中恢复升级前备份，再切换流量。

图片或详情故障时先用公开 API 检查档案当前的发布状态，再查看 `dc logs --tail 100 api web` 和磁盘余量。访问后台失败时核查 DNS、HTTPS 和 Caddy 日志。小程序开发版能访问而真机失败时检查学校平台的合法域名、证书链和实际请求端口。对外分享日志前移除 Cookie、令牌、密码及个人数据。

花色归并迁移 `CoatGroups` 会更新所有档案版本的花色代码。升级前保留数据库备份。若需回到旧版并恢复原始花色，请使用升级前的备份。

`CatLifeStatusAndCustomFields` 为现有的公开版、草稿和历史档案补齐健康状态与空自定义字段。通过 Compose 原有的 `migrate` 服务执行，并同时更新 API 和管理后台。升级后检查现有档案仍可搜索和打开。回退该数据库迁移会删除新增字段，先保存已补录的档案资料。

`SchoolCards` 为既有学校初始化默认关于卡片与空注意事项。先执行数据库迁移并部署 API 和管理后台，再更新小程序。管理员和编辑员可在「展示卡片」编辑标题和正文。回退迁移前从数据库备份或导出已编辑的卡片。

`AboutLogo` 初始化关于卡片沿用现有学校标识。升级后可在「展示卡片」选择独立标识或隐藏。回退会移除关于标识的引用与显示设置，媒体文件随通常的 `photos` 卷备份保留。

`CatLocation`、`CatNeuterStatus` 和 `CatTemperament` 通过原有迁移流程执行。既有公开版、草稿和历史版本的绝育情况设为「未知」，出没地点和性格留空，新建的性格快捷选项表为空。迁移后部署 API 和管理后台，再更新小程序。回退数据库迁移前备份新录入的档案字段和快捷选项。

## 发版验收

使用独立的 Compose 项目、环境文件、网络和卷，按首次部署步骤拉取并启动候选镜像。将 `origin` 设为验收实例的 HTTPS 地址，从 Caddy 入口核对学校配置、公开列表、后台页面和会话鉴权。本地证书使用 `curl --cacert` 指定该实例的 Caddy 根证书。

```sh
curl -fsS "$origin/api/v1/config"
curl -fsS "$origin/api/v1/cats"
curl -fsS "$origin/api/v1/cats/today"
curl -fsSI "$origin/admin/"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/api/v1/admin/auth/me"
```

新实例的公开列表应为空，今日猫猫应返回当天日期和 `cat: null`，后台页面应返回 200，未登录会话应返回 401。

## 正式发布

1. 在 GitHub 仓库的「Settings → Secrets and variables → Actions → Variables」设置正式 `WX_APPID` 和 `API_BASE=https://<学校域名>/api/v1`。这两个值会写入小程序产物。
2. 在 `dev` 的 `VERSION` 中填写本次版本号，例如 `1.0.0`。用候选镜像完成上述验收，再从 `dev` 向 `main` 提 PR。通过检查后创建合并提交，保留两个长期分支的共同历史。需要特别处理的数据迁移、停机窗口和回退限制应写入发版说明。
3. GitHub Actions 给合入 `main` 的提交创建未签名的附注标签 `vX.Y.Z`，推送同标签的 API 和 Web 镜像，并发布 GitHub Release。Release 包含可直接导入微信开发者工具的 `campuscatbook-mini-vX.Y.Z.zip`、`campuscatbook-deploy.tar.gz` 和 `SHA256SUMS`。发布失败可在 Actions 重跑同一次运行。下个版本须使用新的版本号。
