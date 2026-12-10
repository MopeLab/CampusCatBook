import type { Metadata } from "next";
import { RootProvider } from "fumadocs-ui/provider/next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "校猫志 · 使用手册", template: "%s · 校猫志" },
  description: "高校猫协从下载校猫志到部署、建档和上线微信小程序的完整指南。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <RootProvider
          theme={{ defaultTheme: "light", disableTransitionOnChange: true }}
          search={{
            preload: false,
            options: { type: "static", api: "/search-index.json" },
            links: [
              ["准备服务器、域名与安装包", "/docs/deploy/prepare/"],
              ["提交审核与正式发布", "/docs/wechat/publish/"],
              ["OpenAPI 接口", "/docs/reference/api/"],
            ],
          }}
          i18n={{
            locale: "zh-CN",
            translations: {
              "Close Search(search dialog)(aria-label)": "关闭搜索",
              "Close Sidebar(sidebar)(aria-label)": "关闭目录",
              "Collapse Sidebar(sidebar)(aria-label)": "折叠目录",
              "Copied Text(code block)(aria-label)": "已复制",
              "Copy Text(code block)(aria-label)": "复制",
              "Dark(theme switcher)(aria-label)": "深色模式",
              "Light(theme switcher)(aria-label)": "浅色模式",
              "Next Page(pagination)": "下一篇",
              "No Headings(table of contents)": "此页无小节",
              "No results found(search dialog)": "没有找到匹配的文档",
              "On this page(table of contents)": "本页内容",
              "Open Search(search trigger)(aria-label)": "搜索文档",
              "Open Sidebar(sidebar)(aria-label)": "打开目录",
              "Previous Page(pagination)": "上一篇",
              "Search failed(search dialog)": "搜索暂不可用",
              "Search(search dialog)": "搜索文档…",
              "Search(search trigger)": "搜索文档",
              "Skip to Content(skip link)": "跳至正文",
              "System(theme switcher)(aria-label)": "跟随系统",
              "Table of Contents(inline table of contents)": "本页内容",
              "Authorization(operation page)": "身份验证",
              "Cookie Parameters(operation page)": "Cookie 参数",
              "Empty(operation page)": "无响应体",
              "Example Request(operation page)": "请求示例",
              "Example Response(operation page)": "响应示例",
              "Header Parameters(operation page)": "请求头",
              "Media type(operation page)": "媒体类型",
              "Path Parameters(operation page)": "路径参数",
              "Query Parameters(operation page)": "查询参数",
              "Request Body(operation page)": "请求体",
              "Response Body(operation page)": "响应体",
              "Response status(operation page)": "响应状态",
              "Schema(operation page)": "结构",
              "Security scheme(operation page)": "认证方式",
            },
          }}
        >
          {children}
        </RootProvider>
      </body>
    </html>
  );
}
