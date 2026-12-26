// Choice Exchange's token list (github.com/choice-exchange/token-list): the tokens Choice vouches for ('verified') and
// the ones it flags as impersonations or scams ('flagged').
//
// A release publishes mainnet.json (a ChoiceList, see the repo's src/build.ts). Until the first release exists, the list
// lives as one JSON file per token on the branch of its first pull request (token-list-v1, "in review"); we read those
// from the branch's tarball (codeload.github.com), one download: listing them through api.github.com runs into its
// 60 requests an hour per IP.
import type { Token } from '../../types'
import { isContractAddress } from '../address'
import { getJson, UpstreamError } from '../http'
import { denomFields } from './denoms'

const REPO = 'choice-exchange/token-list'
const CHOICE_RELEASE_URL = `https://github.com/${REPO}/releases/latest/download/mainnet.json`
const CHOICE_BRANCH = 'token-list-v1'
const RAW = `https://raw.githubusercontent.com/${REPO}/${CHOICE_BRANCH}`
const TARBALL_URL = `https://codeload.github.com/${REPO}/tar.gz/refs/heads/${CHOICE_BRANCH}`
/** The tarball holds the logos too (about 6.5 MB in Dec 2026); a much bigger download is refused. */
const TARBALL_MAX_BYTES = 20 * 1024 * 1024
const TARBALL_TIMEOUT_MS = 20_000

/** One token of Choice's list: a release entry (logoURI) or a source file of the branch (logo file name). */
type ChoiceEntry = {
	tier: 'verified' | 'flagged'
	symbol: string
	name?: string
	decimals?: number
	/** bank: its bank denom (a CW20's is the adapter denom); evm: its ERC20 on Injective EVM; cw20: its contract. */
	forms: { bank?: string; evm?: string; cw20?: string }
	logoURI?: string
	logo?: string
}

async function releaseEntries(): Promise<ChoiceEntry[] | undefined> {
	try {
		return (await getJson<{ tokens: ChoiceEntry[] }>(CHOICE_RELEASE_URL, {}, 20_000)).tokens
	} catch (err) {
		if (err instanceof UpstreamError && err.message.includes(' 404')) return undefined // no release yet
		throw err
	}
}

/** The branch's tokens/mainnet/*.json files, read from its tarball. A file that isn't valid JSON is left out. */
async function branchEntries(): Promise<ChoiceEntry[]> {
	const tar = Bun.gunzipSync(await download(TARBALL_URL, TARBALL_MAX_BYTES, TARBALL_TIMEOUT_MS))
	const entries: ChoiceEntry[] = []
	const decoder = new TextDecoder()
	for (const file of tarFiles(tar)) {
		// The archive's top folder is '<repo>-<branch>/'.
		if (!/^[^/]+\/tokens\/mainnet\/[^/]+\.json$/.test(file.name)) continue
		try {
			entries.push(JSON.parse(decoder.decode(file.data)) as ChoiceEntry)
		} catch {
			// a malformed file: skip it, as a failed download of one was before
		}
	}
	return entries.map((e) => (e.logo ? { ...e, logoURI: `${RAW}/logos/mainnet/${e.logo}` } : e))
}

/** GET a binary body, refusing one over `maxBytes`. Errors read like getJson's (UpstreamError naming the host). */
async function download(url: string, maxBytes: number, timeoutMs: number): Promise<Uint8Array<ArrayBuffer>> {
	const host = new URL(url).host
	const signal = AbortSignal.timeout(timeoutMs)
	const why = (err: unknown) => (err instanceof Error && err.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000} s` : 'could not be reached')
	let res: Response
	try {
		res = await fetch(url, { signal })
	} catch (err) {
		throw new UpstreamError(`${host} ${why(err)}`, 504)
	}
	if (!res.ok || !res.body) throw new UpstreamError(`${host} answered ${res.status}`)
	const tooBig = () => new UpstreamError(`${host} sent more than ${maxBytes / 1024 / 1024} MB`)
	if (Number(res.headers.get('content-length')) > maxBytes) throw tooBig()
	const chunks: Uint8Array[] = []
	let size = 0
	const reader = res.body.getReader()
	try {
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			size += value.byteLength
			if (size > maxBytes) {
				void reader.cancel()
				throw tooBig()
			}
			chunks.push(value)
		}
	} catch (err) {
		if (err instanceof UpstreamError) throw err
		throw new UpstreamError(`${host} ${why(signal.reason ?? err)}`, 504)
	}
	const out = new Uint8Array(size)
	let at = 0
	for (const c of chunks) {
		out.set(c, at)
		at += c.byteLength
	}
	return out
}

/**
 * The regular files of an uncompressed tar (ustar, as git archive writes it): 512-byte headers, each followed by the
 * file's data padded to 512 bytes. Long names use the ustar prefix, or a pax 'x' header's path.
 */
function* tarFiles(tar: Uint8Array): Generator<{ name: string; data: Uint8Array }> {
	const decoder = new TextDecoder()
	const text = (start: number, end: number) => decoder.decode(tar.subarray(start, end)).replace(/\0.*$/s, '')
	let paxPath: string | undefined
	for (let at = 0; at + 512 <= tar.length; ) {
		const header = at
		if (tar[header] === 0) break // two zero blocks end the archive
		const size = parseInt(text(header + 124, header + 136).trim() || '0', 8)
		if (!Number.isFinite(size) || size < 0) throw new Error('Not a tar archive (bad size field)')
		const type = String.fromCharCode(tar[header + 156] ?? 0)
		const data = tar.subarray(header + 512, header + 512 + size)
		at = header + 512 + Math.ceil(size / 512) * 512
		if (type === 'x') {
			// pax records: "<length> <key>=<value>\n"
			paxPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(decoder.decode(data))?.[1]
			continue
		}
		if (type !== '0' && type !== '\0') {
			paxPath = undefined // directories, the pax global header ('g'), links…
			continue
		}
		const prefix = text(header + 345, header + 500)
		const name = paxPath ?? (prefix ? `${prefix}/${text(header, header + 100)}` : text(header, header + 100))
		paxPath = undefined
		yield { name, data }
	}
}

/** A token from Choice's list; a flagged one may come without decimals (it then only marks a token we know otherwise). */
export type ChoiceToken = Omit<Token, 'decimals'> & { decimals?: number }

/**
 * Choice's tokens, one per form the chain names it by (bank denom, and 'cw20:<addr>' for a CW20). `verified` is true
 * for Choice's 'verified' tier; flagged tokens are verified false with source 'choice-flagged' (and no logo).
 */
export async function choiceListTokens(): Promise<ChoiceToken[]> {
	const entries = (await releaseEntries()) ?? (await branchEntries())
	const out: ChoiceToken[] = []
	for (const e of entries) {
		const flagged = e.tier === 'flagged'
		const denoms = [e.forms.bank, e.forms.cw20 && isContractAddress(e.forms.cw20) ? `cw20:${e.forms.cw20}` : undefined]
		if (!e.forms.bank && !e.forms.cw20 && e.forms.evm) denoms.push(`erc20:${e.forms.evm}`)
		for (const denom of denoms) {
			if (!denom) continue
			const token: ChoiceToken = {
				...denomFields(denom),
				symbol: e.symbol,
				name: e.name || e.symbol,
				decimals: e.decimals,
				verified: !flagged,
				sources: [flagged ? 'choice-flagged' : 'choice'],
			}
			if (e.forms.evm && /^0x[0-9a-fA-F]{40}$/.test(e.forms.evm)) token.erc20 = e.forms.evm as `0x${string}`
			if (e.forms.cw20) token.cw20 = e.forms.cw20
			if (e.logoURI && !flagged) token.logo = e.logoURI
			out.push(token)
		}
	}
	return out
}
