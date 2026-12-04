# 校猫志 · CampusCatBook

面向高校猫协的校园猫咪图鉴，每所学校独立部署。当前交付范围是首版页面设计、接口契约和本地检查。ASP.NET Core、PostgreSQL、微信小程序和 Web 后台尚未实现，没有可启动的业务服务。

## 本地预览与检查

直接用浏览器打开[页面线框](docs/screens.svg)。对照[使用与接口约定](docs/contract.md)、[公开 OpenAPI](docs/openapi.json) 和[虚构样例](docs/examples.json)阅读。无需数据库、微信账号或真实照片。

安装 Node.js 24.19.0 和 npm 11.17.0，在仓库根运行以下命令。使用 fnm 时可先运行 `fnm install` 和 `fnm use`，版本取自 `.node-version`。

```sh
node --version
npm --version
npm ci --ignore-scripts
npm run check
```

检查包括 Prettier 格式、样例与反例的 JSON Schema 校验、字段关联和字面搜索示例。随后从 OpenAPI 在临时目录生成类型，严格编译小程序详情和后台预览的消费示例。只查格式用 `npm run format:check`。这些检查不连接实际服务。

## 版本与本地资料

后端 SDK 固定为 .NET 10.0.404，安装后在根目录运行 `dotnet --version` 核对。当前没有 NuGet 项目。新增项目时首次还原生成并提交各自的 `packages.lock.json`，后续使用 `dotnet restore --locked-mode`。Node 检查工具使用精确版本并提交 `package-lock.json`。升级时同步修改版本文件、更新锁文件并重跑检查。

真实配置放在被忽略的 `.env`，仅提交无凭证的 `.env.example`。本地照片放在根目录或 deploy 下的 media 目录，备份放在 backups 目录。容器构建以仓库根为上下文。
