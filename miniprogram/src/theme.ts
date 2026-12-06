const legacyAccent = "#236552";
export const cream = {
  accent: "#D5A675",
  accentStrong: "#795438",
  accentSoft: "#F2E5D3",
  canvas: "#EDE3D5",
  paper: "#FAF6EF",
  surface: "#FFFDF9",
  ink: "#302923",
  muted: "#705E4F",
  line: "#E4D7C6",
};

export function palette(primary = cream.accent, theme = "default") {
  const configured = /^#[0-9a-f]{6}$/i.test(primary) ? primary : cream.accent;
  const accent =
    theme === "default" && configured.toLowerCase() === legacyAccent
      ? cream.accent
      : configured;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const n = parseInt(accent.slice(i, i + 2), 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const onAccent =
    luminance > 0.179 ? ("#000000" as const) : ("#ffffff" as const);
  return {
    ...cream,
    accent,
    onAccent,
    paper: theme === "warm" ? "#F6ECDE" : cream.paper,
  };
}

export function variables(colors = palette()) {
  return Object.entries(colors)
    .map(
      ([key, value]) =>
        "--" +
        key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()) +
        ":" +
        value,
    )
    .join(";");
}
