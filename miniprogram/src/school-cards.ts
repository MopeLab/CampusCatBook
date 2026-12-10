import type { components } from "../../generated/api";
import { cream } from "./theme";

type Card = components["schemas"]["SchoolCard"];
type TextNode = { type: "text"; text: string };
type InlineNode =
  TextNode | { name: "span"; attrs: { style: string }; children: TextNode[] };

export const defaultAbout: Card = {
  title: "关于校猫志",
  body: [
    {
      text: "校猫志是由校园猫协维护的猫咪图鉴。你可以搜索、查看和分享校园猫咪的档案。",
    },
  ],
};

function inline(text: string, font: string[], decoration = ""): InlineNode {
  const node: TextNode = { type: "text", text };
  const style = [...font, decoration].filter(Boolean).join(";");
  return style ? { name: "span", attrs: { style }, children: [node] } : node;
}

function paragraphs(lines: InlineNode[][]) {
  // Skyline lays out siblings inline inside a span. The div keeps explicit
  // line breaks in both renderers, including lines with no text.
  return lines.map((children) => ({
    name: "div",
    children: [
      {
        name: "span",
        children: children.length ? children : [inline("&nbsp;", [])],
      },
    ],
  }));
}

export function renderSchoolCard(card: Card) {
  if (!card.body.length)
    return { title: card.title, nodes: [], underlines: [] };
  const lines: InlineNode[][] = [[]];
  const needsUnderlines = card.body.some(
    ({ marks }) => marks?.includes("underline") && marks.includes("strike"),
  );
  const underlineLines: InlineNode[][] = needsUnderlines ? [[]] : [];
  for (const { text, marks = [] } of card.body) {
    const underline = marks.includes("underline");
    const strike = marks.includes("strike");
    const font = [
      marks.includes("bold") ? "font-weight:700" : "",
      marks.includes("italic") ? "font-style:italic" : "",
    ];
    const decoration = strike
      ? "text-decoration:line-through"
      : underline
        ? "text-decoration:underline"
        : "";
    for (const [index, part] of text.split("\n").entries()) {
      if (index) {
        lines.push([]);
        if (needsUnderlines) underlineLines.push([]);
      }
      if (!part) continue;
      const escaped = part
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      lines[lines.length - 1].push(inline(escaped, font, decoration));
      if (needsUnderlines) {
        // Skyline draws one decoration per run. Reuse the same text and font
        // metrics so the extra underline follows any automatic wrapping.
        const extra =
          underline && strike
            ? `text-decoration:underline solid ${cream.muted}`
            : decoration && "text-decoration:none";
        underlineLines[underlineLines.length - 1].push(
          inline(escaped, font, extra),
        );
      }
    }
  }
  return {
    title: card.title,
    nodes: paragraphs(lines),
    underlines: paragraphs(underlineLines),
  };
}
