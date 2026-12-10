export function detectBrowserLocation(timeZone: string, locale: string): string {
  if (/^en-IN$/i.test(locale) || timeZone === "Asia/Kolkata") return "India";
  if (
    /^en-CA$/i.test(locale) ||
    /^America\/(?:Toronto|Vancouver|Montreal|Winnipeg)/.test(timeZone)
  ) {
    return "Canada";
  }
  if (/^en-AU$/i.test(locale) || timeZone.startsWith("Australia/")) return "Australia";
  if (/^en-GB$/i.test(locale) || timeZone.startsWith("Europe/London")) return "United Kingdom";
  if (/^en-US$/i.test(locale)) return "United States";
  if (timeZone.startsWith("America/")) return "United States";
  return "";
}
