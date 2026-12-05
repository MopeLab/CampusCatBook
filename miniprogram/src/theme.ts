export function palette(primary = "#236552", theme = "default") {
  const accent = /^#[0-9a-f]{6}$/i.test(primary) ? primary : "#236552";
  const [r, g, b] = [1, 3, 5].map((i) => {
    const n = parseInt(accent.slice(i, i + 2), 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const ink = luminance > 0.179 ? ("#000000" as const) : ("#ffffff" as const);
  return { accent, ink, paper: theme === "warm" ? "#faf4eb" : "#f4f6f3" };
}
