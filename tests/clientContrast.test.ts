import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = ["styles.css", "features/finder/FinderView.css", "features/finder/ResultCard.css"]
  .map(file => readFileSync(new URL(`../src/client/${file}`, import.meta.url), "utf8")).join("\n");

describe("Client action contrast", () => {
  it("keeps the leading Plex and request actions opaque with dark labels", () => {
    expect(styles).toMatch(/\.result-card\.pick-card\s*\{[^}]*opacity:\s*1;/s);
    for (const [action, background] of [["plex-tab", "plex"], ["request-tab", "warn"]] as const) {
      expect(styles).toContain(`.pick-lead .pick-actions .${action} {
  background: var(--${background});
  color: var(--warn-ink);`);
      expect(contrastRatio(cssToken(background), cssToken("warn-ink"))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(cssToken("warn-soft"), cssToken("warn-ink"))).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps Seerr and secondary actions legible at rest and on hover", () => {
    expect(styles).toMatch(/\.pick-lead \.pick-actions :is\(\.plex-tab, \.seerr-tab, \.request-tab\)\s*\{[^}]*background:\s*var\(--control\);[^}]*color:\s*var\(--panel\);/s);
    expect(styles).toMatch(/\.pick-card \.pick-actions :is\(\.plex-tab, \.seerr-tab, \.request-tab\)\s*\{[^}]*color:\s*var\(--ink\);[^}]*background:\s*var\(--panel\);/s);
    expect(contrastRatio(cssToken("control"), cssToken("panel"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(cssToken("ink"), cssToken("panel"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(cssToken("ink"), cssToken("panel-soft"))).toBeGreaterThanOrEqual(4.5);
  });

  it("uses an AA foreground for accent-soft active and status states", () => {
    const accentSoft = cssToken("accent-soft");
    const control = cssToken("control");

    for (const selector of [
      /\.rated-toggle\.active/,
      /\.refinement-options button:hover/,
      /\.finder-voice\[aria-pressed=true\]/,
      /\.result-card\.pick-card button\[aria-pressed="true"\]/,
      /\.admin-tag\.live/,
      /\.legend-badge\.seerr/,
      /\.field-state\.set/,
      /\.review-rating button\.active/
    ]) {
      expect(styles).toMatch(new RegExp(`${selector.source}\\s*\\{[^}]*background:\\s*var\\(--accent-soft\\);[^}]*color:\\s*var\\(--control\\);`, "s"));
    }
    expect(contrastRatio(accentSoft, control)).toBeGreaterThanOrEqual(4.5);
    expect(styles.indexOf(".finder-voice[aria-pressed=true]")).toBeGreaterThan(
      styles.indexOf(".finder-voice {")
    );
  });
});

function cssToken(name: string) {
  const value = styles.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
  if (!value) throw new Error(`Missing CSS token --${name}.`);
  return value;
}

function contrastRatio(left: string, right: string) {
  const [lighter, darker] = [relativeLuminance(left), relativeLuminance(right)].sort((a, b) => b - a);
  return (lighter! + 0.05) / (darker! + 0.05);
}

function relativeLuminance(hex: string) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}
