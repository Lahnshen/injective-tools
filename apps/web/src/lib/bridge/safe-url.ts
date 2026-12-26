// Links that come from the bridge API (explorer templates, transaction pages) open from the app's page: only https ones,
// so a javascript: or data: URL from a compromised or mistaken API never becomes a link. undefined: show no link.
export function safeHttps(url?: string | null): string | undefined {
  if (!url) return
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' ? parsed.href : undefined
  } catch {
    return undefined
  }
}
