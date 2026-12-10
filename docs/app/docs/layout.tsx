import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { Brand } from "@/components/brand";
import { releases, repository } from "@/lib/links";
import { source } from "@/lib/source";

export default function Layout({ children }: LayoutProps<"/docs">) {
  return (
    <DocsLayout
      tree={source.getPageTree()}
      nav={{ title: <Brand />, url: "/" }}
      githubUrl={repository}
      links={[{ text: "下载 Release", url: releases, external: true }]}
    >
      {children}
    </DocsLayout>
  );
}
