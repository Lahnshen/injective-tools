// What the portfolio's rows share (wallet tokens, sections, NFTs): size-7 ghost icon buttons, and the check on links that
// come from providers and third parties.
export const ICON_BUTTON =
	'text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06] focus-visible:ring-ring inline-flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent p-0 no-underline outline-none transition-colors focus-visible:ring-2 data-open:bg-foreground/[0.06] data-open:text-foreground'

/** An outside link the page may open: http(s) only (never javascript: or data:), else undefined. */
export const safeLink = (href: string | null | undefined) => (href && /^https?:\/\//i.test(href) ? href : undefined)
