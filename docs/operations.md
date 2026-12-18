# 学校接入与运维

## 首次部署

由猫协负责人自行准备服务器、域名和小程序账号。每套图鉴使用独立的 Compose 项目、数据卷和密码。小规模部署使用 Release 镜像时，服务器建议最低配置为 2 vCPU、4 GB 内存、30 GB SSD，运行 Ubuntu Server 24.04 LTS（x86-64 / amd64），配公网 IPv4，并安装带 Compose v2 的 Docker。

### 下载并解包

从 [GitHub Releases](https://github.com/MopeLab/CampusCatBook/releases/latest) 下载同一个版本的 `campuscatbook-deploy-vX.Y.Z.tar.gz` 和 `campuscatbook-mini-vX.Y.Z.zip`。部署包包含 API 和管理后台的 Compose 配置，解包后可查看 `VERSION`。将命令中的 `vX.Y.Z` 替换为实际标签，并在下载目录执行。

```sh
mkdir -p campuscatbook-deploy
tar -xzf campuscatbook-deploy-vX.Y.Z.tar.gz -C campuscatbook-deploy
cd campuscatbook-deploy
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

已发布的 `v1.0.0` 使用文件名 `campuscatbook-deploy.tar.gz`。部署这个版本时，解包后在 `deploy/.env` 追加 `API_IMAGE=ghcr.io/mopelab/campuscatbook-api:v1.0.0` 和 `WEB_IMAGE=ghcr.io/mopelab/campuscatbook-web:v1.0.0`。

### 填写部署配置

编辑 `deploy/.env`。运行两次 `openssl rand -hex 32`，把生成的两个随机值分别填入 `DB_PASSWORD` 和 `POSTGRES_PASSWORD`。保留部署包预填的 `API_IMAGE` 和 `WEB_IMAGE`。使用本地图片存储时，`OSS_` 开头的变量可留空。

| 配置项       | 公网部署                           | 本机试用    |
| ------------ | ---------------------------------- | ----------- |
| `DOMAIN`     | `cats.example.com`（换成图鉴域名） | `localhost` |
| `BIND`       | `0.0.0.0`                          | `127.0.0.1` |
| `HTTP_PORT`  | `80`                               | `8088`      |
| `HTTPS_PORT` | `443`                              | `8443`      |

公网部署时，将域名解析到服务器并开放 TCP 80 和 443。Caddy 会自动申请并续期 TLS 证书。本机试用使用 Caddy 的本地 CA，可按 [README 的本地 HTTPS 步骤](../README.md#开发与贡献--直接构建容器)导出根证书。同一主机部署多个实例时，为每校分配不同的 Compose 项目名、监听地址或入口端口和 `NETWORK_PREFIX`。 [Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)

### 启动并初始化学校后台

在解包目录拉取镜像并启动。Compose 会初始化 PostgreSQL、执行数据库迁移，再启动 API 和管理后台。将 `campuscat-school` 换成这套图鉴固定的 Compose 项目名。

```sh
dc() { docker compose -p campuscat-school --env-file deploy/.env -f deploy/compose.yaml -f deploy/release.yaml "$@"; }
dc pull
dc up -d --wait
dc exec -T api dotnet Api.dll probe
dc logs api
```

本文后续命令沿用上面的 `dc` 函数。打开新终端时，先进入相同的部署目录并重新定义该函数。

数据库没有管理员账号时，API 会创建 `admin`，并在日志中输出一次 12 位随机密码。打开 `https://cats.example.com/admin/`，本机试用则打开 `https://localhost:8443/admin/`。登录后修改初始密码，并限制 API 日志的读取权限。

在「学校设置」填写学校名称、上传标识、预览小程序配色并配置校区，保存后创建人员账号。使用已获授权的照片发布一只测试猫，检查 `/api/v1/config`、`/api/v1/cats/today`、`/api/v1/cats`、档案和图片，再进入[小程序接入步骤](#微信小程序与日常编辑)。

## 重置管理员

在目标实例执行以下命令。命令会输出 `admin` 的新随机密码。已有同名账号时保留其 ID，启用账号、解除锁定、恢复管理员权限，撤销旧会话并移除该账号的微信绑定。其他账号继续使用原有凭证和会话。

```sh
dc exec -T api dotnet Api.dll init-admin
```

如果 API 容器未运行，可用 `dc run --rm -T api init-admin`。登录后在「修改密码」设置新密码，长度为 8 至 256 位，须含大小写字母和数字，符号可选。

## 微信小程序与日常编辑

1. 解压与服务器同版本的 `campuscatbook-mini-vX.Y.Z.zip`。
2. 在 `project.config.json` 中将 `appid` 改为负责人注册的小程序 AppID。在 `school.config.js` 中将 `apiBase` 改为图鉴的 HTTPS API 地址，例如 `https://cats.example.com/api/v1`。
3. 将包含这两个文件的目录导入微信开发者工具。在微信公众平台登记实际使用的 HTTPS 请求和下载域名。

若要在手机上编辑，在服务器 `.env` 设置同一小程序的 `WX_APPID` 和 `WX_SECRET`，重新创建 API 容器。仅服务端持有 AppSecret，允许出站访问 `api.weixin.qq.com`，避免记录包含密钥的请求 URL。把 API 的 HTTPS 域名同时登记为 request、uploadFile 和 downloadFile 合法域名。旧部署须先更新 Compose 配置。原生环境变量为 `WeChat__AppId` 和 `WeChat__Secret`。绑定和使用方法见[日常编辑](content/docs/maintain/editing.mdx)。

用 iOS 和 Android 手机启用域名校验，分别检查首页搜索、「随机传送」、分类组合筛选、卡片展开与返回、相册翻页与放大、弱网重试、群聊分享冷启动及已下架链接。记录手机系统、微信和基础库版本。真机测试通过后上传代码，提交审核，通过后在微信公众平台发布。

发布带「随机传送」入口的小程序前，先部署支持 `GET /api/v1/cats/random` 的 API，确认有公开档案时返回 200，空图鉴返回 204。使用局域网 HTTP 调试入口时同步更新 LAN 代理配置。此功能无需数据库迁移。

发布使用新「今日猫猫」接口的小程序前，先部署支持 `GET /api/v1/cats/today` 的 API，并更新用于局域网调试的 LAN 代理。此功能无需数据库迁移。

编辑员先保存草稿，核对封面顺序、公开文字和校区，再确认发布。编辑已发布档案期间，访客仍读取上一公开版本。下架后旧分享链接会显示档案不可见，群聊里的旧卡片标题和缩略图可能留存。换届时先用新管理员账号完成登录和发布权限验证，再停用离任账号，交接微信主体、域名、GHCR、备份和恢复材料。已初始化的 PostgreSQL 要通过数据库角色和部署配置一起轮换密码，直接修改环境文件会使 API 和数据库凭证不一致。

## 从阿里云 Serverless 迁移猫咪档案

从旧版燕园猫速查手册使用的阿里云 Serverless 数据库导出 `SCCAPKU` 集合。导入命令接受 UTF-8 的逐行 JSON 或 JSON 数组，支持 `{"_id":{"$oid":"…"}}` 和字符串形式的 ObjectId。目标 API 镜像须包含 `import-serverless` 命令，并已完成数据库升级和后台初始化。

在目标后台启用所需校区。有既有档案时，先[备份目标实例](#联合备份与恢复)。在部署目录沿用上面的 `dc` 函数。示例中的 `export.json` 和「坞城」请换成实际文件和目标校区。只有确定所有未标记校区的档案都属于同一校区时，才传 `--default-campus`。

```sh
# 预览导入并保存报告
dc exec -T api dotnet Api.dll import-serverless - --default-campus 坞城 \
  < export.json > import-preview.json

# 确认预览后写入草稿，并保留后续迁移图片所需的 ID 对照
dc exec -T api dotnet Api.dll import-serverless - --default-campus 坞城 --apply \
  < export.json > import-result.json
```

从源码运行时可在仓库根执行 `dotnet run --project backend/Api -- import-serverless /path/to/export.json`，使用目标实例的 `ConnectionStrings__Db` 和 `DB_PASSWORD`，并按需添加相同参数。命令默认使用目标实例的 `admin` 作为档案编辑者，可用 `--actor 用户名` 指定已启用的管理员或编辑员。

- 有明确校区的源档案优先按已启用的同名校区匹配。`wucheng` 和 `dongshan` 也可分别匹配「坞城」和「东山」。目标命名不同时，可多次传入 `--campus wucheng=坞城校区` 这样的映射。源校区缺失且未指定默认校区，或源校区找不到对应项时，草稿留空校区，发布前在后台补齐。
- 主名、别名、花色、状态、绝育情况、性格、出没地点、辨认特征、简介、性别、待领养和备注写入对应字段。送养或离世的源记录会忽略冲突的待领养标记。原毛色、首次目击等信息写入自定义字段。与当前状态对应的完整日期写入状态日期，已绝育档案的完整绝育日期写入绝育时间。只有年月等不完整的日期在自定义字段中保留原文。
- 按本次导出中的主名匹配关联目标。没有同名主名时再查别名，只有唯一命中才建关联。每对猫只建一条双向可见的「关联猫咪」，在后台可打开对方档案。原关联名单和关系说明保留在自定义字段，供编辑员核对具体称呼。报告的 `newRelations` 是本批写入的关系数，`unresolvedRelations` 列出重名、目标缺失、指向自身或超出关系上限的条目。
- 预览报告中的 `missingCampus` 为本批待补校区的数量，`unhandledFields` 列出各条记录里脚本未识别的字段。正式导入会在同一事务保存新增草稿及关系。目标档案的 UUID 由旧 ObjectId 固定推导，重跑保持同一个 ID，默认跳过已有档案。报告记录 `sourceId`、`sourceName` 和 `catId`，请与源导出一同保存。
- 已用旧脚本导入的实例可在预览和正式导入命令中都加上 `--backfill-relations`。两端都是从该导出导入、尚未编辑或发布的草稿时，命令补录缺失关系。已存在的关系、已编辑及已发布档案按原样保留。
- 图片、音频和旧系统的操作人及编辑时间留在原系统或源导出中。导入后在「猫咪档案」筛选「未发布」并检查资料，确认可公开的备注和地点，补填校区，再按需要添加照片并发布。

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
dc up -d --wait
```

逐条核对命令退出状态。任一步失败就将本次备份标为失败，排查后重新备份。单独加密保存对应的环境文件、镜像摘要和部署包。备份成功后用 `dc exec -T api dotnet Api.dll probe` 检查服务，再抽查已发布档案和照片。

恢复演练应使用空白项目和新卷，先使用原发布版本及独立的网络和端口。在隔离主机恢复原域名和 Caddy 卷。若仅用本地域名测试，可以让 Caddy 创建新的证书卷。用恢复目标的 `dc` 执行以下步骤，直到成功启动前保持入口关闭。

```sh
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

阅读目标版本的发布说明并解包。沿用现有 `deploy/.env` 和 Compose 项目名，从目标版本的 `deploy/.env.example` 读取新的 `API_IMAGE`、`WEB_IMAGE`，一并更新。先在隔离副本恢复最近一次备份，拉取目标镜像，执行 `dc stop web api`、`dc up -d --wait` 和就绪检查。

正式升级前重新备份一次，保留旧部署包与旧镜像摘要。迁移失败时保持入口关闭，查看 `dc ps -a` 与 `dc logs --tail 100 migrate`。数据库结构仍与旧版兼容时可恢复旧镜像。需要恢复数据库时，在空白项目中恢复升级前备份，再切换流量。

图片或详情故障时先用公开 API 检查档案当前的发布状态，再查看 `dc logs --tail 100 api web` 和磁盘余量。访问后台失败时核查 DNS、HTTPS 和 Caddy 日志。小程序开发版能访问而真机失败时检查微信公众平台的合法域名、证书链和实际请求端口。对外分享日志前移除 Cookie、令牌、密码及个人数据。

花色归并迁移 `CoatGroups` 会更新所有档案版本的花色代码。升级前保留数据库备份。若需回到旧版并恢复原始花色，请使用升级前的备份。

`CatLifeStatusAndCustomFields` 为现有的公开版、草稿和历史档案补齐健康状态与空自定义字段。通过 Compose 原有的 `migrate` 服务执行，并同时更新 API 和管理后台。升级后检查现有档案仍可搜索和打开。回退该数据库迁移会删除新增字段，先保存已补录的档案资料。

`AboutFooter` 为学校设置新增默认空字符串的关于页说明。升级时先应用迁移并更新 API，再更新后台和小程序。回退此迁移会删除说明。

`CardSections` 在 Settings 新增可空 JSONB 列。先备份数据库与 photos 卷，执行迁移，更新 API 和后台，再发布小程序。旧数据在读取时转换，首次保存自定义卡片后，旧客户端只能显示各区首张的文字，不能再提交旧格式。建议等小程序更新后再编辑。回退前导出完整卡片，降级会丢失新列中的排序、额外卡片、图片和复制标记。

`AboutLogo` 初始化关于卡片沿用现有学校标识。升级后可在「展示卡片」选择独立标识或隐藏。回退会移除关于标识的引用与显示设置，媒体文件随通常的 `photos` 卷备份保留。

`CatLocation`、`CatNeuterStatus` 和 `CatTemperament` 通过原有迁移流程执行。既有公开版、草稿和历史版本的绝育情况设为「未知」，出没地点和性格留空，新建的性格快捷选项表为空。迁移后部署 API 和管理后台，再更新小程序。回退数据库迁移前备份新录入的档案字段和快捷选项。

`CatProfileDetails` 为各档案版本增加性别、待领养、绝育时间和备注。既有档案的新字段默认留空，待领养默认未勾选。旧导入的资料继续保存在自定义字段中，可以按需在后台录入到新字段。迁移后部署配套的 API 和管理后台，再更新小程序。

`CatAdoptionEligibility` 将送养和离世档案的 `Adoptable` 统一置为 `false`，覆盖公开版、草稿和历史版本，然后添加数据库约束。降级移除约束，清除的勾选只可从升级前的备份恢复。配套 API 的今日猫猫端点只抽取健康的公开档案。

新版配色沿用 `theme` 和 `primaryColor`，配色功能本身无需数据库迁移。更新 Web 后台和小程序后，对照 `/api/v1/config` 核对实际配色。旧版小程序曾把 `default` 和 `#236552` 的组合显示为棕色，新版会显示松绿。如需棕色，可在「学校设置」选择「金桂」并保存。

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

不需要发版的 `dev` → `main` PR 可以沿用现有 `VERSION`，通过常规检查后直接合并。

新建 Release 时，工作流从 `main` 上一个正式版本标签之后的提交标题生成中文更新说明，按提交类型分组，跳过合并提交和 `version:` 提交。首次发布包含全部历史。重跑会保留已有草稿的正文，已发布的版本不会被覆盖。

1. 在 `dev` 的 `VERSION` 中填写本次版本号，例如 `1.0.0`。用候选镜像完成上述验收，再从 `dev` 向 `main` 提 PR。通过检查后创建合并提交，保留两个长期分支的共同历史。需要特别处理的数据迁移、停机窗口和回退限制应写入发版说明。
2. GitHub Actions 给合入 `main` 的提交创建未签名的附注标签 `vX.Y.Z`，推送同标签的 API 和 Web 镜像，并上传 `campuscatbook-deploy-vX.Y.Z.tar.gz` 和 `campuscatbook-mini-vX.Y.Z.zip`。部署包里的 `VERSION`、镜像配置和文件名对应同一次发布。各猫协按[首次部署](#首次部署)步骤接入。发布失败可在 Actions 重跑同一次运行。下个版本须使用新的版本号。
