// Copying text. The Clipboard API exists only in secure contexts (https, localhost): when the app is served on a local
// network address (http://192.168.…), it falls back to selecting a hidden textarea and the older copy command.
export async function copyText(text: string): Promise<void> {
	if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
	const area = document.createElement('textarea')
	area.value = text
	area.setAttribute('readonly', '')
	area.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
	document.body.append(area)
	area.select()
	try {
		if (!document.execCommand('copy')) throw new Error('The browser refused to copy.')
	} finally {
		area.remove()
	}
}
