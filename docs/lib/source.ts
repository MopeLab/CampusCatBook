import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";
import type { Document } from "fumadocs-openapi";
import { createOpenAPI } from "fumadocs-openapi/server";
import spec from "@/openapi.json";

const guides = defineDocs({ dir: "content/docs" });
// Resolve relative server URLs for the displayed examples against the school instance.
const exampleSpec = {
  ...spec,
  servers: spec.servers.map((server) => ({
    ...server,
    url: new URL(server.url, "https://cats.example.com").href,
  })),
  paths: Object.fromEntries(
    Object.entries(spec.paths).map(([path, item]) => [
      path,
      path.startsWith("/health/") && "servers" in item
        ? {
            ...item,
            servers: item.servers.map((server) => ({
              ...server,
              url: new URL(server.url, "http://127.0.0.1:8080").href,
            })),
          }
        : item,
    ]),
  ),
} as Document;
const openapi = createOpenAPI({
  input: { campuscatbook: exampleSpec },
});

export const source = loader(
  {
    guides: guides.toFumadocsSource(),
    openapi: await openapi.staticSource({
      baseDir: "reference/api",
      per: "operation",
      name(entry) {
        if (entry.type === "webhook") return entry.item.name;
        const path = entry.item.path.replace(/^\/(admin|health)\//, "/");
        return `${entry.item.method}${path.replace(/[{}]/g, "").replaceAll("/", "-")}`;
      },
      groupBy(entry) {
        if (entry.type !== "operation") return "public";
        if (entry.item.path.startsWith("/health/")) return "health";
        if (entry.item.path.startsWith("/admin/")) return "admin";
        return "public";
      },
    }),
  },
  { baseUrl: "/docs", plugins: [openapi.loaderPlugin()] },
);
