import type { components } from "../../generated/api";

type Card = components["schemas"]["SchoolCard"];
type TextNode = { type: "text"; text: string };
type Node =
  | TextNode
  | { name: "span"; attrs: { style: string }; children: TextNode[] }
  | { name: "br" };

export const defaultAbout: Card = {
  title: "关于校猫志",
  body: [
    {
      text: "校猫志是由校园猫协维护的猫咪图鉴。你可以搜索、查看和分享校园猫咪的档案。",
    },
  ],
};

export function renderSchoolCard(card: Card) {
  const nodes: Node[] = [];
  for (const { text, marks = [] } of card.body) {
    const decoration = [
      marks.includes("underline") ? "underline" : "",
      marks.includes("strike") ? "line-through" : "",
    ].filter(Boolean);
    const style = [
      marks.includes("bold") ? "font-weight:700" : "",
      marks.includes("italic") ? "font-style:italic" : "",
      decoration.length ? "text-decoration:" + decoration.join(" ") : "",
    ]
      .filter(Boolean)
      .join(";");
    for (const [index, line] of text.split("\n").entries()) {
      if (index) nodes.push({ name: "br" });
      if (!line) continue;
      const node: TextNode = {
        type: "text",
        text: line
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;"),
      };
      nodes.push(
        style ? { name: "span", attrs: { style }, children: [node] } : node,
      );
    }
  }
  return { title: card.title, nodes };
}
