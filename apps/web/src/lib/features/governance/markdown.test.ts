// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { cpuMs } from '../../cpu-ms'
import { parseMarkdown } from './markdown'

/** Every link and image target in the tree. */
function hrefs(node: unknown, out: string[] = []): string[] {
	if (Array.isArray(node)) node.forEach((n) => hrefs(n, out))
	else if (node && typeof node === 'object') {
		const n = node as Record<string, unknown>
		if (typeof n.href === 'string') out.push(n.href)
		Object.values(n).forEach((v) => hrefs(v, out))
	}
	return out
}

const paragraph = (text: string) => parseMarkdown(text)[0]?.children

describe('links written by strangers', () => {
	test('only http(s) and mailto targets survive', () => {
		const text = [
			'[a](javascript:alert(1))',
			'[b](JaVaScRiPt:alert(1))',
			'<a href="javascript:alert(1)">c</a>',
			'[d](&#106;avascript:alert(1))',
			'[e](data:text/html,x)',
			'<javascript:alert(1)>',
			'![f](javascript:x)',
			'<img src="javascript:x" onerror="alert(1)">',
			'[ok](https://injective.com) <mailto:a@b.c> https://x.org/a.',
		].join('\n')
		expect(hrefs(parseMarkdown(text))).toEqual(['https://injective.com', 'mailto:a@b.c', 'https://x.org/a'])
	})

	test('a link whose text names another site says where it goes', () => {
		const host = (text: string) => paragraph(text)[0].host
		expect(host('[injective.com](https://evil.example/x)')).toBe('evil.example')
		expect(host('[https://injective.com/vote](https://injective.com.evil.example)')).toBe('injective.com.evil.example')
		expect(host('<a href="https://evil.example">see <b>www.injective.com</b></a>')).toBe('evil.example')
		expect(host('[help@injective.com](mailto:a@evil.example)')).toBe('evil.example')
		for (const text of ['[injective.com](https://www.injective.com/x)', 'https://injective.com/a', '<https://injective.com>', '[the docs](https://docs.injective.com)', '<mailto:a@injective.com>'])
			expect(host(text)).toBeUndefined()
	})

	test('HTML it does not know stays text', () => {
		expect(paragraph('<script>alert(1)</script>')).toEqual([{ t: 'text', text: '<script>alert(1)</script>' }])
	})

	test("a URL cut short by '<' doesn't throw", () => {
		expect(() => parseMarkdown('see https://<x and <https://<https://')).not.toThrow()
	})
})

describe('the everyday subset', () => {
	test('emphasis, code, links', () => {
		expect(paragraph('**bold** _em_ `code` [x](https://a.b "t")')).toEqual([
			{ t: 'strong', children: [{ t: 'text', text: 'bold' }] },
			{ t: 'text', text: ' ' },
			{ t: 'em', children: [{ t: 'text', text: 'em' }] },
			{ t: 'text', text: ' ' },
			{ t: 'code', text: 'code' },
			{ t: 'text', text: ' ' },
			{ t: 'link', href: 'https://a.b', children: [{ t: 'text', text: 'x' }] },
		])
	})

	test('a link whose target has parentheses', () => {
		expect(hrefs(parseMarkdown('[w](https://en.wikipedia.org/wiki/A_(b))'))).toEqual(['https://en.wikipedia.org/wiki/A_(b)'])
	})

	test('nested HTML lists and tables', () => {
		const [list] = parseMarkdown('<ul><li>a<ul><li>b</li></ul></li></ul>')
		expect(list.t).toBe('list')
		expect(list.items[0][1].t).toBe('list')
		const [table] = parseMarkdown('| a | b |\n|---|:-:|\n| 1 | 2 |')
		expect(table).toMatchObject({ t: 'table', align: [undefined, 'center'] })
	})

	test('entities decode to text', () => {
		expect(paragraph('&lt;b&gt; &amp; &#x41;')).toEqual([{ t: 'text', text: '<b> & A' }])
	})
})

describe('hostile sizes stay fast', () => {
	const cases: [string, string][] = [
		['unclosed emphasis', ' *a'.repeat(33_000)],
		['unclosed strong', ' **a'.repeat(25_000)],
		['unclosed underscores', ' _a'.repeat(33_000)],
		['unclosed strikethrough', ' ~~a'.repeat(25_000)],
		['unclosed code', '``a`'.repeat(25_000)],
		['open brackets', '['.repeat(100_000)],
		['open images', '!['.repeat(50_000)],
		['unclosed link targets', '[a]('.repeat(25_000)],
		['unclosed tags', '<strong>'.repeat(12_000)],
		['unclosed code tags', '<code>'.repeat(16_000)],
		['a 100 KB line', 'word '.repeat(20_000)],
		['deep quotes', '>'.repeat(5_000) + ' x'],
	]
	for (const [name, text] of cases) {
		test(name, () => {
			expect(cpuMs(() => parseMarkdown(text))).toBeLessThan(1_500)
		})
	}
})
