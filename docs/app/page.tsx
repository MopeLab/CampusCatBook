import Image from "next/image";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Github,
  MessageCircle,
  Server,
  ShieldCheck,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { SearchTrigger } from "@/components/search-trigger";
import { apiGuide, firstGuide, releases, repository } from "@/lib/links";

const paths = [
  {
    href: firstGuide,
    icon: Server,
    title: "部署到服务器",
    description:
      "从准备域名和服务器开始，用 Release 包启动图鉴，发布第一只猫。",
  },
  {
    href: "/docs/wechat/account/",
    icon: MessageCircle,
    title: "上线微信小程序",
    description: "注册账号、接通学校图鉴，在手机上试用，再提交审核和发布。",
  },
  {
    href: "/docs/maintain/editing/",
    icon: ShieldCheck,
    title: "日常维护",
    description: "管理档案和编辑员，备份照片与数据库，交接给下一届。",
  },
];

export default function Home() {
  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-container nav-row">
          <Link href="/" className="brand-link" aria-label="校猫志首页">
            <Brand />
          </Link>
          <nav className="landing-nav" aria-label="主导航">
            <Link href="/docs/">使用手册</Link>
            <Link href={apiGuide}>API 参考</Link>
          </nav>
          <div className="nav-tools">
            <SearchTrigger />
            <a className="repo-link" href={repository} aria-label="GitHub 源码">
              <Github aria-hidden="true" size={20} />
            </a>
          </div>
        </div>
      </header>

      <main className="landing-container">
        <section className="landing-hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="hero-kicker">
              <BookOpen aria-hidden="true" size={15} /> 校猫志使用手册
            </p>
            <h1 id="hero-title">
              从一只猫开始，
              <br className="hero-break" />
              建一本校园图鉴
            </h1>
            <p className="hero-description">
              给每一所高校猫协的部署与使用指南。从下载校猫志、发布第一份档案，到让同学在微信里找到校园里的猫。
            </p>
            <div className="hero-actions">
              <Link className="primary-action" href={firstGuide}>
                开始部署 <ArrowRight aria-hidden="true" size={17} />
              </Link>
              <a className="secondary-action" href={releases}>
                <ArrowDownToLine aria-hidden="true" size={17} /> 下载 Release
              </a>
            </div>
          </div>
          <figure className="hero-figure">
            <Image
              src="/campus-cat.webp"
              alt="一只橘白猫坐在树荫旁的校园石阶上"
              width={1440}
              height={960}
              sizes="(max-width: 750px) 94vw, (max-width: 1200px) 48vw, 590px"
              preload
            />
            <figcaption>校园猫咪示意图</figcaption>
          </figure>
        </section>

        <section className="guide-section" aria-labelledby="guide-title">
          <div className="guide-heading">
            <h2 id="guide-title">从哪里开始</h2>
            <Link href="/docs/">
              查看使用手册 <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
          <div className="guide-grid">
            {paths.map(({ href, icon: Icon, title, description }) => (
              <Link className="guide-card" key={href} href={href}>
                <div className="guide-card-top">
                  <span className="guide-icon">
                    <Icon aria-hidden="true" size={21} strokeWidth={1.75} />
                  </span>
                  <ArrowUpRight
                    className="guide-arrow"
                    aria-hidden="true"
                    size={19}
                  />
                </div>
                <h3>{title}</h3>
                <p>{description}</p>
              </Link>
            ))}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container footer-row">
          <span>校猫志 CampusCatBook</span>
          <nav aria-label="页脚导航">
            <Link href={apiGuide}>OpenAPI</Link>
            <a href={repository + "/issues"}>提交反馈</a>
            <a href={repository + "/blob/HEAD/LICENSE"}>MIT 许可</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
