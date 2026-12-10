export function normalizeGitHubUsername(raw: string): string {
  const value = raw.trim().replace(/^@/, "");
  if (!/^(?:https?:\/\/)?(?:www\.)?github\.com(?:[/:?#]|$)/i.test(value)) return value;

  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!["github.com", "www.github.com"].includes(url.hostname.toLowerCase())) return value;
    const segment = url.pathname.split("/").filter(Boolean)[0];
    return segment ? decodeURIComponent(segment) : "";
  } catch {
    return value;
  }
}
