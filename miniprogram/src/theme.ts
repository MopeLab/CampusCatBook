export const presets = [
  { name: "香樟", theme: "default", color: "#236552" },
  { name: "金桂", theme: "warm", color: "#D5A675" },
  { name: "蓝楹", theme: "default", color: "#5057AA" },
  { name: "山茶", theme: "warm", color: "#AE3F57" },
  { name: "湖畔", theme: "default", color: "#126D89" },
  { name: "柚子", theme: "warm", color: "#FFB940" },
] as const;

export const ink = "#192E2B";
export const muted = "#4C5F58";
const surface = "#FFFFFF";

function channels(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function mix(base: string, tint: string, amount: number) {
  const rgb = channels(tint);
  return (
    "#" +
    channels(base)
      .map((n, i) =>
        Math.round(n + (rgb[i] - n) * amount)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
      .toUpperCase()
  );
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const n = value / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

export function palette(primary: string = presets[0].color, theme = "default") {
  const accent = /^#[0-9a-f]{6}$/i.test(primary)
    ? primary.toUpperCase()
    : presets[0].color;
  const paper = theme === "warm" ? "#FFF6EA" : "#F6F7F2";
  const accentSoft = mix(paper, accent, 0.12);
  // Small labels must also work on the tinted controls.
  let accentStrong = accent;
  for (let step = 1; contrast(accentStrong, accentSoft) < 4.5; step++)
    accentStrong = mix(accent, ink, step / 10);
  const onAccent =
    contrast(accent, surface) >= 4.5
      ? surface
      : contrast(accent, ink) >= 4.5
        ? ink
        : "#000000";
  return {
    accent,
    accentStrong,
    accentSoft,
    onAccent,
    paper,
    surface,
    ink,
    muted,
    canvas: mix(paper, accent, 0.07),
    line: mix(paper, accentStrong, 0.21),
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
