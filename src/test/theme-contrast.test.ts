import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

function tokensFor(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} block must exist`).toBeGreaterThan(-1);
  const end = css.indexOf("}", start);
  const block = css.slice(start, end);
  const tokens: Record<string, string> = {};
  for (const line of block.split("\n")) {
    const match = line.match(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/);
    if (match) tokens[match[1]] = match[2];
  }
  return tokens;
}

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const MIN_TEXT = 4.5;

const light = tokensFor(":root");
const dark = tokensFor(".dark");

const pairs: Array<[string, Record<string, string>, string, string]> = [
  ["light body text", light, "foreground", "card"],
  ["light helper text", light, "muted-foreground", "card"],
  ["light accent text", light, "primary-strong", "card"],
  ["light AI Green text", light, "coral-strong", "coral-soft"],
  ["light AI Green icon", light, "coral-strong", "card"],
  ["light warning text", light, "warning-foreground", "card"],
  ["light error text", light, "destructive", "card"],
  ["light button label", light, "primary-foreground", "primary"],
  ["light page text", light, "foreground", "page"],
  ["dark body text", dark, "foreground", "card"],
  ["dark helper text", dark, "muted-foreground", "card"],
  ["dark accent text", dark, "primary", "card"],
  ["dark AI Green text", dark, "coral", "coral-soft"],
  ["dark error text", dark, "destructive", "card"],
  ["dark button label", dark, "primary-foreground", "primary"],
];

describe("theme contrast", () => {
  for (const [label, tokens, textToken, backgroundToken] of pairs) {
    it(`${label} is readable (${textToken} on ${backgroundToken})`, () => {
      const text = tokens[textToken];
      const background = tokens[backgroundToken];
      expect(text, `${textToken} must be a hex colour`).toBeDefined();
      expect(background, `${backgroundToken} must be a hex colour`).toBeDefined();
      expect(contrast(text, background)).toBeGreaterThanOrEqual(MIN_TEXT);
    });
  }
});
