// Files in and out: the list a user uploads or drops, and the CSVs the page saves (template, report).

const MAX_FILE_BYTES = 2 * 1024 * 1024

/** A CSV or text file's text. Throws a readable reason when it can't be used. */
export async function readListFile(file: File): Promise<string> {
	if (file.size > MAX_FILE_BYTES) throw new Error('Files over 2 MB aren’t supported.')
	if (!/\.(csv|tsv|txt)$/i.test(file.name) && !/^text\//.test(file.type)) throw new Error('Use a CSV or text file.')
	try {
		const bytes = new Uint8Array(await file.arrayBuffer())
		// Excel's "Unicode text" is UTF-16, marked by its first two bytes. The decoder drops the mark (UTF-8's too).
		const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
		return new TextDecoder(encoding).decode(bytes)
	} catch {
		throw new Error('Couldn’t read that file.')
	}
}

/** Saves `text` as a file named `name` (the template, the report). */
export function download(name: string, text: string, type = 'text/csv;charset=utf-8') {
	const url = URL.createObjectURL(new Blob([text], { type }))
	const a = Object.assign(document.createElement('a'), { href: url, download: name })
	a.click()
	// Some browsers start the download after click() returns.
	setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
