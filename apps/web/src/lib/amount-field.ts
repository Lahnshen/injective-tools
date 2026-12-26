// Typing in an amount field: digits with one point, no more decimals than fit. Anything else is undone.

/**
 * What an amount field holds after this input event, `before` being what it held: its new text, or `before` again when
 * the edit doesn't make an amount. A typed comma is a decimal point. In something pasted, commas between groups of three
 * are thousands ("1,234.5", "1,000"), and decimals that don't fit are cut off.
 */
export function typedAmount(event: Event & { currentTarget: HTMLInputElement }, decimals: number, before: string): string {
	const field = event.currentTarget
	let text = field.value
	if (/^insertFrom(Paste|Drop)/.test((event as Event & { inputType?: string }).inputType ?? '')) {
		text = text.trim().replace(/^\$/, '')
		if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(text)) text = text.replace(/,/g, '')
		text = text.replace(new RegExp(`([.,]\\d{${decimals}})\\d+$`), decimals ? '$1' : '')
	}
	text = text.replace(',', '.')
	if (!/^\d*\.?\d*$/.test(text) || (text.split('.')[1]?.length ?? 0) > decimals) text = before
	if (field.value !== text) field.value = text
	return text
}
