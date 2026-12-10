import Link from "next/link";

export default function NotFound() {
  return (
    <main className="missing-page">
      <h1>找不到这篇文档</h1>
      <p>页面地址可能已变更，可从使用手册重新查找。</p>
      <Link href="/docs/">返回使用手册</Link>
    </main>
  );
}
