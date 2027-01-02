/** Charcoal or white, whichever reads better on a restaurant's own colour. */
export function textOn(hex: string): string {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex);
  if (!m) return "#1f2933";
  const [r, g, b] = m.slice(1).map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Contrast with white against contrast with #1f2933, whose luminance is 0.022.
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.072 ? "#ffffff" : "#1f2933";
}
