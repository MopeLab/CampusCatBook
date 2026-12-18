import type { components } from "../../generated/api";
import { base } from "./env";
import { muted } from "./theme";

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

type Run = Card["body"][number];
type Config = components["schemas"]["Config"];

export function area(
  config: Config | undefined,
  key: "home" | "about",
): Card[] {
  if (config?.sections) return config.sections[key];
  if (key === "home") return config?.notice ? [config.notice] : [];
  const cards = [config?.about ?? defaultAbout];
  const contact = config?.contact;
  if (contact) {
    const body: Run[] = [];
    if (contact.text) body.push({ text: contact.text });
    if (contact.imageId) body.push({ imageId: contact.imageId });
    if (contact.copyText) {
      if (body.length) body.push({ text: "\n" });
      body.push({ text: contact.copyText, marks: ["copy"] });
    }
    if (body.length) cards.push({ title: "联系我们", body });
  }
  return cards;
}

export const interactive = (card: Card) =>
  card.body.some((run) => "imageId" in run || run.marks?.includes("copy"));

// rich-text swallows child events. Keep one clipboard value across
// typography changes without repeating it in every native inline.
function inlines(card: Card) {
  const copies: string[] = [];
  let copying = false;
  type Part =
    | { src: string }
    | { text: string; style: string; copy: number; double: boolean };
  const lines: { parts: Part[]; double: boolean; mixed?: boolean }[] = [
    { parts: [], double: false },
  ];
  let line = lines[0];
  for (const run of card.body) {
    if ("imageId" in run) {
      copying = false;
      line.mixed = true;
      line.parts.push({ src: base + "/media/" + run.imageId + "/contact" });
      continue;
    }
    const { text, marks = [] } = run;
    const copy = marks.includes("copy");
    if (copy) {
      if (!copying) copies.push("");
      copies[copies.length - 1] += text;
    }
    copying = copy;
    const strike = marks.includes("strike");
    const underline = marks.includes("underline");
    const style = [
      marks.includes("bold") && "font-weight:700",
      marks.includes("italic") && "font-style:italic",
      strike
        ? "text-decoration:line-through"
        : underline && "text-decoration:underline",
    ]
      .filter(Boolean)
      .join(";");
    for (const [i, part] of text.split("\n").entries()) {
      if (i) {
        line = { parts: [], double: false };
        lines.push(line);
      }
      if (!part) continue;
      line.parts.push({
        text: part,
        style,
        copy: copy ? copies.length - 1 : -1,
        double: underline && strike,
      });
      if (underline && strike) line.double = true;
    }
  }
  return { title: card.title, lines, copies, nodes: [], underlines: [] };
}

export const cardActions = {
  cardTap(
    this: { data: { cards: ReturnType<typeof renderSchoolCard>[] } },
    e: WechatMiniprogram.TouchEvent,
  ) {
    const { src, copy, index } = e.currentTarget.dataset;
    if (src) wx.previewImage({ urls: [src] });
    else if (copy >= 0) {
      const card = this.data.cards[index];
      const data = card && "copies" in card && card.copies[copy];
      if (data) wx.setClipboardData({ data });
    }
  },
};

export function renderSchoolCard(card: Card) {
  if (interactive(card)) return inlines(card);
  const body = card.body as Extract<Run, { text: string }>[];
  if (!body.length) return { title: card.title, nodes: [], underlines: [] };
  const lines: InlineNode[][] = [[]];
  const needsUnderlines = body.some(
    ({ marks }) => marks?.includes("underline") && marks.includes("strike"),
  );
  const underlineLines: InlineNode[][] = needsUnderlines ? [[]] : [];
  for (const { text, marks = [] } of body) {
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
            ? `text-decoration:underline solid ${muted}`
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
