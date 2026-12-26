// The colours of a chart's series and parts, as CSS. A legend beside a chart takes its squares from here too.

/** The i-th series' colour: --chart-1…7 in order, then the muted grey, paler each time (pages pass at most 7 plus "Other"). */
export function seriesColor(i: number): string {
	if (i < 7) return `var(--chart-${i + 1})`
	const strength = Math.max(25, 80 - (i - 7) * 15)
	return `color-mix(in oklab, var(--muted-foreground) ${strength}%, transparent)`
}

/** The colour for a change: --long when it ended up (or flat), --short when down. */
export const toneColor = (change: number | undefined) => (change !== undefined && change < 0 ? 'var(--short)' : 'var(--long)')
