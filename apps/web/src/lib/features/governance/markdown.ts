// Proposal text (Markdown) to a small token tree, which Markdown.svelte renders with Svelte elements: no proposal text
// ever reaches the page as HTML. CommonMark's everyday subset plus GFM tables and strikethrough. Proposals also use a
// few HTML tags (<p>, <br>, <ul>/<li>, <strong>, <em>, <code>, <a href>…): those read as their Markdown equivalents,
// any other tag shows as text. Like GitHub comments, a single line break inside a paragraph stays a line break:
// proposals are written that way. Links are kept only for http(s) and mailto; images are never loaded.

export type Inline =
	| { t: 'text'; text: string }
	| { t: 'strong' | 'em' | 'del' | 'u'; children: Inline[] }
	| { t: 'code'; text: string }
	/** `href` is always http(s) or mailto. `host`: where it goes, when its text names another site. */
	| { t: 'link'; href: string; host?: string; children: Inline[] }
	/** Shown as a link to the image (none when its URL isn't http(s)), never loaded. */
	| { t: 'image'; href?: string; alt: string }
	| { t: 'br' }

export type Align = 'left' | 'center' | 'right' | undefined

export type Block =
	| { t: 'heading'; level: number; children: Inline[] }
	| { t: 'paragraph'; children: Inline[] }
	| { t: 'list'; ordered: boolean; start: number; items: Block[][] }
	| { t: 'quote'; children: Block[] }
	| { t: 'code'; text: string }
	| { t: 'hr' }
	| { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }

/** Nesting limits (quotes and lists; emphasis and links), so hostile input can't blow the stack. */
const MAX_BLOCK_DEPTH = 10
const MAX_INLINE_DEPTH = 10
/** How far a link's text and target may reach, and how many tags a search for a closing tag reads: a text full of
 *  unclosed '[' or '<b>' would otherwise take time that grows with the square of its length. */
const MAX_LABEL = 1_000
const MAX_HREF = 2_048
const MAX_TAGS = 200

export function parseMarkdown(text: string): Block[] {
	return blocks(htmlBlocks(text.replace(/\r\n?/g, '\n')).split('\n'), 0)
}

// --- Lines ------------------------------------------------------------------------------------------------------------

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE = /^ *> ?/
/** A list item's marker: '-', '*', '+', '•' (proposals pasted from documents use it), '1.' or '1)'. */
const ITEM = /^( *)([-*+•]|\d{1,9}[.)])( +|$)/
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/
const TABLE_DELIM = /^ *\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/

/** Tabs to spaces (stops of 4), so indents compare in columns. */
function expand(line: string): string {
	if (!line.includes('\t')) return line
	let out = ''
	for (const ch of line) out += ch === '\t' ? ' '.repeat(4 - (out.length % 4)) : ch
	return out
}

const indentOf = (line: string) => /^ */.exec(line)![0].length
const isBlank = (line: string) => !line.trim()

type Fence = { char: string; length: number; indent: number }

function fenceOpen(line: string): Fence | undefined {
	const m = /^( *)(`{3,}|~{3,})(.*)$/.exec(line)
	// A backtick fence's info string can't hold a backtick: '```code```' on one line is inline code.
	if (!m || (m[2][0] === '`' && m[3].includes('`'))) return
	return { char: m[2][0], length: m[2].length, indent: m[1].length }
}

const fenceCloses = (line: string, fence: Fence) => {
	const m = /^ *(`{3,}|~{3,}) *$/.exec(line)
	return !!m && m[1][0] === fence.char && m[1].length >= fence.length
}

/** A list item that may interrupt a paragraph: a bullet, or a list starting at 1, with text after the marker. */
function interruptsParagraph(line: string): boolean {
	const item = ITEM.exec(line)
	const listStart = !!item && !!line.slice(item[0].length).trim() && (!/\d/.test(item[2]) || item[2].slice(0, -1) === '1')
	return listStart || HEADING.test(line) || HR.test(line) || QUOTE.test(line) || !!fenceOpen(line)
}

/** Any line that starts a block of its own (and so ends a lazy continuation). */
const startsBlock = (line: string) => ITEM.test(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line) || !!fenceOpen(line)

// --- Blocks -----------------------------------------------------------------------------------------------------------

function blocks(lines: string[], depth: number): Block[] {
	const out: Block[] = []
	let i = 0
	while (i < lines.length) {
		const line = expand(lines[i])
		if (isBlank(line)) {
			i++
			continue
		}

		const fence = fenceOpen(line)
		if (fence) {
			const body: string[] = []
			for (i++; i < lines.length && !fenceCloses(expand(lines[i]), fence); i++) {
				body.push(lines[i].slice(Math.min(fence.indent, indentOf(lines[i]))))
			}
			i++ // the closing fence (an unclosed fence runs to the end)
			out.push({ t: 'code', text: body.join('\n') })
			continue
		}

		const heading = HEADING.exec(line)
		if (heading) {
			out.push({ t: 'heading', level: heading[1].length, children: inline(heading[2] ?? '') })
			i++
			continue
		}

		if (HR.test(line)) {
			out.push({ t: 'hr' })
			i++
			continue
		}

		if (QUOTE.test(line) && depth < MAX_BLOCK_DEPTH) {
			const inner: string[] = []
			for (; i < lines.length; i++) {
				const l = expand(lines[i])
				if (QUOTE.test(l)) inner.push(l.replace(QUOTE, ''))
				// A paragraph line right after a quoted one continues the quote ("lazy" in CommonMark).
				else if (!isBlank(l) && !isBlank(inner.at(-1) ?? '') && !startsBlock(l)) inner.push(l)
				else break
			}
			out.push({ t: 'quote', children: blocks(inner, depth + 1) })
			continue
		}

		if (ITEM.test(line) && depth < MAX_BLOCK_DEPTH) {
			i = list(lines, i, depth, out)
			continue
		}

		if (tableStarts(lines, i)) {
			i = table(lines, i, out)
			continue
		}

		// A paragraph: up to a blank line or a block that may interrupt it; '===' or '---' under it makes it a heading.
		const para = [line]
		let level = 0
		for (i++; i < lines.length; i++) {
			const l = expand(lines[i])
			if (isBlank(l)) break
			const setext = SETEXT.exec(l)
			if (setext) {
				level = setext[1][0] === '=' ? 1 : 2
				i++
				break
			}
			if (interruptsParagraph(l) || tableStarts(lines, i)) break
			para.push(l)
		}
		const children = inline(paragraphText(para))
		out.push(level ? { t: 'heading', level, children } : { t: 'paragraph', children })
	}
	return out
}

/** A paragraph's lines as one text: each line trimmed, a trailing '\' (a hard break) dropped, joined by '\n'. */
const paragraphText = (lines: string[]) => lines.map((l) => l.trim().replace(/\\$/, '')).join('\n')

/** One list starting at line `start`: its items, each parsed as blocks. Returns the line after it. */
function list(lines: string[], start: number, depth: number, out: Block[]): number {
	const first = ITEM.exec(expand(lines[start]))!
	const ordered = /\d/.test(first[2])
	// Items of one list share their bullet, or their delimiter ('.' or ')'): another starts a new list.
	const kind = ordered ? first[2].slice(-1) : first[2]
	const items: Block[][] = []
	let i = start
	while (i < lines.length) {
		const line = expand(lines[i])
		const m = ITEM.exec(line)
		if (!m || /\d/.test(m[2]) !== ordered || (ordered ? m[2].slice(-1) : m[2]) !== kind) break
		// The item's content starts after the marker and its spaces (one when there are more than 4, or no text).
		const markerEnd = m[1].length + m[2].length
		const rest = line.slice(markerEnd)
		const spaces = m[3].length > 4 || !rest.trim() ? 1 : m[3].length
		const indent = markerEnd + spaces
		const body = [rest.slice(spaces)]
		let blank = false
		for (i++; i < lines.length; i++) {
			const l = expand(lines[i])
			if (isBlank(l)) {
				body.push('')
				blank = true
			} else if (indentOf(l) >= indent) {
				body.push(l.slice(indent))
				blank = false
			} else if (!blank && !startsBlock(l)) {
				body.push(l) // a lazy continuation of the item's paragraph
			} else break
		}
		while (body.length && isBlank(body.at(-1)!)) body.pop()
		items.push(blocks(body, depth + 1))
	}
	out.push({ t: 'list', ordered, start: ordered ? Number(first[2].slice(0, -1)) : 1, items })
	return i
}

/** A row's cells: split on '|' (not '\|'), the outer pipes optional. */
function cells(row: string): string[] {
	let s = row.trim()
	if (s.startsWith('|')) s = s.slice(1)
	if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
	const out: string[] = []
	let cell = ''
	for (let k = 0; k < s.length; k++) {
		if (s[k] === '\\' && s[k + 1] === '|') {
			cell += '|'
			k++
		} else if (s[k] === '|') {
			out.push(cell.trim())
			cell = ''
		} else cell += s[k]
	}
	out.push(cell.trim())
	return out
}

/** A GFM table: a header row, then a delimiter row ('| --- | :-: |') with as many cells. */
function tableStarts(lines: string[], i: number): boolean {
	const header = lines[i]
	const delim = lines[i + 1]
	return !!delim && header.includes('|') && delim.includes('|') && TABLE_DELIM.test(expand(delim)) && cells(header).length === cells(delim).length
}

function table(lines: string[], start: number, out: Block[]): number {
	const head = cells(lines[start])
	const align = cells(lines[start + 1]).map((c): Align => {
		const left = c.startsWith(':')
		const right = c.endsWith(':')
		return left && right ? 'center' : right ? 'right' : left ? 'left' : undefined
	})
	const rows: Inline[][][] = []
	let i = start + 2
	for (; i < lines.length; i++) {
		const l = expand(lines[i])
		if (isBlank(l) || startsBlock(l)) break
		const row = cells(l)
		rows.push(head.map((_, c) => inline(row[c] ?? '')))
	}
	out.push({ t: 'table', align, head: head.map((c) => inline(c)), rows })
	return i
}

// --- HTML blocks ------------------------------------------------------------------------------------------------------

const BLOCK_TAG = /<(\/?)(p|div|br|ul|ol|li|h[1-6]|hr|blockquote)\b[^<>]*>/gi

/**
 * The block-level HTML proposals use, as Markdown: <p> and <br><br> split paragraphs, <br> breaks a line, <ul>/<ol>
 * with <li> become lists (nested ones indented), <h1>…<h6> headings. Not inside fenced code.
 */
function htmlBlocks(text: string): string {
	if (!/<[a-z!/]/i.test(text)) return text
	const lines = text.split('\n')
	const out: string[] = []
	let chunk: string[] = []
	let fence: Fence | undefined
	const flush = () => {
		if (chunk.length) out.push(htmlChunk(chunk.join('\n')))
		chunk = []
	}
	for (const line of lines) {
		if (fence) {
			out.push(line)
			if (fenceCloses(expand(line), fence)) fence = undefined
			continue
		}
		fence = fenceOpen(expand(line))
		if (fence) {
			flush()
			out.push(line)
		} else chunk.push(line)
	}
	flush()
	return out.join('\n')
}

function htmlChunk(text: string): string {
	const lists: string[] = []
	/** Inside an item, its content's indent: 3 columns per level covers both '- ' and '1. '. */
	const inside = () => '   '.repeat(lists.length)
	return text
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(BLOCK_TAG, (_, close: string, tag: string) => {
			const name = tag.toLowerCase()
			if (name === 'br') return '\n' + inside()
			if (name === 'hr') return '\n\n---\n\n'
			if (name === 'ul' || name === 'ol') {
				if (close) lists.pop()
				else lists.push(name)
				return lists.length > (close ? 0 : 1) ? '' : '\n\n'
			}
			if (name === 'li') return close ? '' : `\n${'   '.repeat(Math.max(0, lists.length - 1))}${lists.at(-1) === 'ol' ? '1.' : '-'} `
			if (lists.length) return close ? '' : '\n' + inside() // a <p> inside an item: a new line of the item
			if (name[0] === 'h') return close ? '\n\n' : `\n\n${'#'.repeat(Number(name[1]))} `
			return '\n\n'
		})
}

// --- Inline -----------------------------------------------------------------------------------------------------------

/** HTML tags that format text, as their tokens. */
const FORMAT_TAGS: Record<string, 'strong' | 'em' | 'u' | 'del'> = { strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', s: 'del', del: 'del', strike: 'del' }
/** Tags that only wrap text: dropped, their text kept. */
const WRAPPER_TAGS = new Set(['span', 'font', 'small', 'big', 'sup', 'sub', 'mark', 'center', 'section', 'article', 'header', 'footer', 'main'])
const PUNCT = /[!-/:-@[-`{-~]/
const WORD = /[\p{L}\p{N}]/u

const ENTITIES: Record<string, string> = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘',
	rdquo: '”', ldquo: '“', bull: '•', middot: '·', times: '×', rarr: '→', larr: '←', copy: '©', reg: '®', trade: '™',
}

/** HTML entities to their characters (the text is rendered as text, so this can't inject anything). */
const decode = (s: string) =>
	s.includes('&')
		? s.replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});/g, (m, e: string) => {
				if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m
				const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
				return cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : m
			})
		: s

/** A link target the page may open: http(s) or mailto, else undefined. */
function safeUrl(raw: string | undefined): string | undefined {
	const url = decode(raw ?? '').trim()
	return /^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(url) ? url : undefined
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, '')

/** A link node; one whose text reads like the address of another site ("[injective.com](https://evil.example)") says where it goes. */
function linkTo(href: string, children: Inline[]): Inline {
	const plain = (nodes: Inline[]): string => nodes.map((n) => ('text' in n ? n.text : 'children' in n ? plain(n.children) : ' ')).join('')
	const named = /(?:^|[\s(/@])((?:[\w-]+\.)+[a-z]{2,})(?=$|[\s)/:?#,])/i.exec(plain(children))?.[1]
	if (!named || !URL.canParse(href)) return { t: 'link', href, children }
	const { protocol, hostname, pathname } = new URL(href)
	const host = protocol === 'mailto:' ? (pathname.split('@').at(-1) ?? '') : hostname
	return bareHost(host) === bareHost(named) ? { t: 'link', href, children } : { t: 'link', href, host, children }
}

/**
 * Searches for a closer that found none, by what they looked for ('`2', '*1'…): the index each started at. A search from
 * there or later finds none either, so it is skipped: without this, a text of unclosed openers ('*a *a *a…') takes
 * quadratic time. Kept for one text at a time (inline() recurses into parts of it).
 */
let misses = { text: '', from: new Map<string, number>() }

function missed(s: string, key: string, i: number): boolean {
	if (misses.text !== s) misses = { text: s, from: new Map() }
	const from = misses.from.get(key)
	return from !== undefined && i >= from
}

function miss(s: string, key: string, i: number) {
	if (misses.text !== s) misses = { text: s, from: new Map() }
	misses.from.set(key, Math.min(misses.from.get(key) ?? Infinity, i))
}

const runLength = (s: string, i: number, ch: string) => {
	let k = i
	while (s[k] === ch) k++
	return k - i
}

/** Where a code span opened by `run` backticks closes (a run of exactly as many), or -1. */
function codeClose(s: string, from: number, run: number): number {
	if (missed(s, `\`${run}`, from)) return -1
	for (let k = from; k < s.length; ) {
		if (s[k] !== '`') {
			k++
			continue
		}
		const r = runLength(s, k, '`')
		if (r === run) return k
		k += r
	}
	miss(s, `\`${run}`, from)
	return -1
}

/** The index after a code span starting at `i` (a backtick run), or after the run when it never closes. */
function skipCode(s: string, i: number): number {
	const run = runLength(s, i, '`')
	const close = codeClose(s, i + run, run)
	return close < 0 ? i + run : close + run
}

/** A bare URL starting at `i`, without the punctuation that ends a sentence or an unbalanced ')'. */
function bareUrl(s: string, i: number): string {
	let url = /^https?:\/\/[^\s<>"]+/i.exec(s.slice(i))![0]
	for (;;) {
		if (/[.,:;!?'"*_~]$/.test(url)) url = url.slice(0, -1)
		else if (url.endsWith(')') && url.split('(').length < url.split(')').length) url = url.slice(0, -1)
		else return url
	}
}

/** `[label](href "title")` starting at `i` (the '['), or undefined. */
function link(s: string, i: number): { label: string; href: string; end: number } | undefined {
	let k = i
	const labelEnd = Math.min(s.length, i + MAX_LABEL)
	for (let depth = 0; k < labelEnd; k++) {
		if (s[k] === '\\') k++
		else if (s[k] === '`') k = skipCode(s, k) - 1
		else if (s[k] === '[') depth++
		else if (s[k] === ']' && --depth === 0) break
	}
	if (k >= labelEnd || s[k + 1] !== '(') return
	let j = k + 2
	while (s[j] === ' ' || s[j] === '\n') j++
	let href: string
	if (s[j] === '<') {
		const close = s.indexOf('>', j)
		if (close < 0) return
		href = s.slice(j + 1, close)
		j = close + 1
	} else {
		const from = j
		const hrefEnd = Math.min(s.length, j + MAX_HREF)
		for (let parens = 0; j < hrefEnd; j++) {
			if (s[j] === '\\') j++
			else if (s.charCodeAt(j) <= 32) break // whitespace ends the target
			else if (s[j] === '(') parens++
			else if (s[j] === ')' && parens-- === 0) break
		}
		if (j >= hrefEnd) return
		href = s.slice(from, j)
	}
	while (s[j] === ' ' || s[j] === '\n') j++
	if (s[j] === '"' || s[j] === "'") {
		const close = s.indexOf(s[j], j + 1)
		if (close < 0) return
		j = close + 1
		while (s[j] === ' ') j++
	}
	if (s[j] !== ')') return
	return { label: s.slice(i + 1, k), href: href.replace(/\\(.)/g, '$1'), end: j + 1 }
}

/** An attribute's value in a tag's attribute text. */
const attr = (attrs: string, name: string) => {
	const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)
	return m ? (m[1] ?? m[2] ?? m[3]) : undefined
}

/** The matching closing tag of `name` after `from` (same-name tags nest), or undefined. */
function closingTag(s: string, from: number, name: string): { start: number; end: number } | undefined {
	const re = new RegExp(`<(/?)${name}\\b[^<>]*>`, 'gi')
	re.lastIndex = from
	let depth = 1
	for (let m, n = 0; n < MAX_TAGS && (m = re.exec(s)); n++) {
		if (m[1]) {
			if (--depth === 0) return { start: m.index, end: m.index + m[0].length }
		} else if (!m[0].endsWith('/>')) depth++
	}
}

type Parsed = { nodes: Inline[]; end: number }

/** An inline HTML tag at `i` (the '<'): its tokens, or undefined to show it as text. */
function htmlInline(s: string, i: number, inLink: boolean, depth: number): Parsed | undefined {
	const auto = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(s.slice(i))
	if (auto) {
		const href = safeUrl(auto[1])
		const label: Inline = { t: 'text', text: decode(auto[1]) }
		return { nodes: href && !inLink ? [linkTo(href, [label])] : [label], end: i + auto[0].length }
	}
	const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^<>]*)>/.exec(s.slice(i, i + 1000))
	if (!m) return
	const [whole, closing, tag, attrs] = m
	const name = tag.toLowerCase()
	const end = i + whole.length
	if (name === 'br') return { nodes: [{ t: 'br' }], end }
	if (WRAPPER_TAGS.has(name)) return { nodes: [], end }
	if (name === 'img') return { nodes: [{ t: 'image', href: safeUrl(attr(attrs, 'src')), alt: decode(attr(attrs, 'alt') ?? '') }], end }
	const known = name in FORMAT_TAGS || name === 'code' || name === 'a'
	if (!known) return
	if (closing) return { nodes: [], end } // a stray closing tag
	const close = closingTag(s, end, name)
	if (!close) return { nodes: [], end } // never closed: the tag is dropped
	const inner = s.slice(end, close.start)
	if (name === 'code') return { nodes: [{ t: 'code', text: decode(inner.replace(/<[^<>]*>/g, '')) }], end: close.end }
	const children = inline(inner, inLink || name === 'a', depth + 1)
	if (name === 'a') {
		const href = inLink ? undefined : safeUrl(attr(attrs, 'href'))
		return { nodes: href ? [linkTo(href, children)] : children, end: close.end }
	}
	return { nodes: [{ t: FORMAT_TAGS[name], children }], end: close.end }
}

/** Emphasis opened at `i` ('*', '_' or '~~'): the node and where it ends, or undefined when nothing closes it. */
function emphasis(s: string, i: number, inLink: boolean, depth: number): { node: Inline; end: number } | undefined {
	const ch = s[i]
	const run = runLength(s, i, ch)
	if (ch === '~' ? run !== 2 : run > 3) return
	const after = s[i + run]
	// An opener comes before text; '_' inside a word (snake_case) is not one.
	if (!after || /\s/.test(after) || (ch === '_' && i > 0 && WORD.test(s[i - 1]))) return
	const key = ch + run
	if (missed(s, key, i)) return
	for (let k = i + run; k < s.length; ) {
		if (s[k] === '\\') k += 2
		else if (s[k] === '`') k = skipCode(s, k)
		else if (s[k] === ch) {
			const r = runLength(s, k, ch)
			if (r === run && !/\s/.test(s[k - 1]) && !(ch === '_' && WORD.test(s[k + r] ?? ''))) {
				const children = inline(s.slice(i + run, k), inLink, depth + 1)
				const node: Inline =
					ch === '~'
						? { t: 'del', children }
						: run === 1
							? { t: 'em', children }
							: run === 2
								? { t: 'strong', children }
								: { t: 'strong', children: [{ t: 'em', children }] }
				return { node, end: k + r }
			}
			k += r
		} else k++
	}
	miss(s, key, i)
}

/** Inline Markdown (and the formatting HTML tags) to tokens. `inLink`: inside a link's text, nothing links again. */
function inline(s: string, inLink = false, depth = 0): Inline[] {
	const out: Inline[] = []
	let text = ''
	const push = (...nodes: Inline[]) => {
		if (text) out.push({ t: 'text', text: decode(text) })
		text = ''
		out.push(...nodes)
	}
	const nested = depth < MAX_INLINE_DEPTH
	for (let i = 0; i < s.length; ) {
		const ch = s[i]
		if (ch === '\\' && PUNCT.test(s[i + 1] ?? '')) {
			text += s[i + 1]
			i += 2
			continue
		}
		if (ch === '\n') {
			push({ t: 'br' })
			i++
			continue
		}
		if (ch === '`') {
			const run = runLength(s, i, '`')
			const close = codeClose(s, i + run, run)
			if (close >= 0) {
				const code = s.slice(i + run, close).replace(/\n/g, ' ')
				// One space on both sides is padding (so a span can start with a backtick).
				push({ t: 'code', text: /^ [^]*[^ ][^]* $/.test(code) ? code.slice(1, -1) : code })
				i = close + run
			} else {
				text += s.slice(i, i + run)
				i += run
			}
			continue
		}
		if (ch === '!' && s[i + 1] === '[') {
			const l = link(s, i + 1)
			if (l) {
				push({ t: 'image', href: safeUrl(l.href), alt: decode(l.label.replace(/\\(.)/g, '$1')) })
				i = l.end
				continue
			}
		}
		if (ch === '[' && nested) {
			const l = link(s, i)
			if (l) {
				const children = inline(l.label, true, depth + 1)
				const href = inLink ? undefined : safeUrl(l.href)
				push(...(href ? [linkTo(href, children)] : children))
				i = l.end
				continue
			}
		}
		if (ch === '<' && nested) {
			const tag = htmlInline(s, i, inLink, depth)
			if (tag) {
				push(...tag.nodes)
				i = tag.end
				continue
			}
		}
		if ((ch === '*' || ch === '_' || ch === '~') && nested) {
			const em = emphasis(s, i, inLink, depth)
			if (em) {
				push(em.node)
				i = em.end
				continue
			}
			const run = runLength(s, i, ch)
			text += s.slice(i, i + run)
			i += run
			continue
		}
		if (!inLink && (ch === 'h' || ch === 'H') && /^https?:\/\/[^\s<>"]/i.test(s.slice(i, i + 9)) && (i === 0 || !/[\w/]/.test(s[i - 1]))) {
			const url = bareUrl(s, i)
			const href = safeUrl(url)
			if (href) {
				push(linkTo(href, [{ t: 'text', text: decode(url) }]))
				i += url.length
				continue
			}
		}
		text += ch
		i++
	}
	push()
	return out
}
