const HEX6 = /^#[0-9a-fA-F]{6}$/;
const HEX3 = /^#[0-9a-fA-F]{3}$/;

function parseHex(hex: string): [number, number, number] {
  let s = hex.trim().toLowerCase();
  if (!HEX6.test(s)) {
    if (HEX3.test(s)) {
      s = "#" + s.slice(1).split("").map((c) => c + c).join("");
    } else {
      throw new Error(`invalid hex colour: ${hex}`);
    }
  }
  return [
    parseInt(s.slice(1, 3), 16),
    parseInt(s.slice(3, 5), 16),
    parseInt(s.slice(5, 7), 16),
  ];
}

function linearise(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearise(r) + 0.7152 * linearise(g) + 0.0722 * linearise(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export function contrastText(background: string): "#000000" | "#ffffff" {
  return contrastRatio("#ffffff", background) >= contrastRatio("#000000", background)
    ? "#ffffff"
    : "#000000";
}

// Mirrors CSS color-mix(in srgb, base, other <otherPercent>%) for 6-digit hex colours.
export function mixHex(base: string, other: string, otherPercent: number): string {
  const a = parseHex(base);
  const b = parseHex(other);
  const t = otherPercent / 100;
  return (
    "#" +
    a
      .map((channel, i) => Math.round(channel * (1 - t) + b[i] * t).toString(16).padStart(2, "0"))
      .join("")
  );
}
