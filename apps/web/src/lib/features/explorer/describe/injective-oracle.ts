// Oracle relays: bots (often through an authz MsgExec) pushing prices from Chainlink, Pyth, Stork, Coinbase, Band, price
// feeders and providers. Each reads "Relay 12 Chainlink prices" with a table of what it carried. Every oracle
// scales prices its own way: a price is shown as a plain number, scaled only where the scale is certain (the chain's
// own events, Stork's 1e18, Coinbase's 1e6, Band's 1e9, Pyth's exponent).
import { bytesToHex, decodeAbiParameters } from 'viem'
import { eventsOf, json, objects, pickList, pickStr, strings, updateParams } from './injective-common'
import { address, fmtDec, id, row, rows, shiftDec, text, value } from './parts'
import type { DescribeContext, Description, Group, MsgSpec, Part, SpecMap, Value } from './types'

const ORACLE = 'injective.oracle.v1beta1'

/** A relayed price: a readable symbol, or an id (feed hash, feed number) shown in mono. */
type Point = { name: string; id?: boolean; price?: string }

/** A price for reading: 6 significant fraction digits past the leading zeros ('0.0000032728', '1,554.709297'). */
function priceValue(p: string): Part {
	const zeros = /^-?0*\.(0*)/.exec(p.trim())?.[1].length ?? 0
	return value(fmtDec(p, Math.min(18, zeros + 6)), { title: p })
}

/** The relayed prices, several abreast: 'BTC 51,176.9'. */
function pricesGroup(points: Point[], label: string): Group[] {
	if (!points.length) return []
	const rows = points.map((p) => [[p.id ? id(p.name) : text(p.name)], p.price === undefined ? [] : [priceValue(p.price)]])
	const sections = [{ label: points.some((p) => p.price !== undefined) ? label : 'Feeds', rows }]
	return [{ table: { columns: [{ label: 'Feed' }, { label: 'Price', end: true }], sections, abreast: true } }]
}

/** 'Relay 12 Chainlink prices'; 'Relay Chainlink prices' when the count isn't known; an empty relay says so. */
function relaySentence(source: string, count: number | undefined, noun = 'price'): Part[] {
	const what = (n: number) => [source, n === 1 ? noun : `${noun}s`].filter(Boolean).join(' ')
	if (count === undefined) return [text(`Relay ${what(2)}`)]
	if (count === 0) return [text(`Relay an empty ${source ? `${source} ` : ''}update`)]
	return [text('Relay '), value(count.toLocaleString('en-US')), text(` ${what(count)}`)]
}

/** The prices the chain stored from this message (EventOraclePriceUpdate), for one oracle type. */
function storedPrices(ctx: DescribeContext, oracleType: string): Point[] {
	return eventsOf(ctx, `${ORACLE}.EventOraclePriceUpdate`)
		.filter((a) => json<string>(a.oracle_type) === oracleType)
		.map((a) => ({ id: json<string>(a.id) ?? '', price: json<{ price?: string }>(a.price_state)?.price }))
		.filter((p) => p.id)
		.map((p) => ({ name: /^\d+$/.test(p.id) ? `#${p.id}` : p.id, id: !/^\d+$/.test(p.id), price: p.price }))
}

/** Base64 (as the explorer gives bytes) as 0x hex; '' when it isn't base64. */
function b64Hex(s: string): `0x${string}` | '' {
	try {
		return bytesToHex(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))
	} catch {
		return ''
	}
}

/** A relay message: title, sentence, the relayer and the prices. */
function relay(title: string, source: string, sender: string, count: number | undefined, points: Point[], noun = 'price'): Description {
	return {
		title,
		summary: relaySentence(source, count, noun),
		rows: rows(!!sender && row('Relayer', address(sender))),
		groups: pricesGroup(points, noun === 'rate' ? 'Rates' : 'Prices'),
	}
}

/** A relay label and describer for oracles whose message carries opaque updates; the chain's events say what landed. */
const opaqueRelay = (label: string, source: string, oracleType: string): MsgSpec => ({
	label,
	describe: (v, ctx) => {
		const stored = storedPrices(ctx, oracleType)
		const updates = pickList(v, 'updates')
		// An update is a signed batch of many feeds: only the stored prices count them.
		const count = stored.length ? stored.length : updates.length === 0 ? 0 : undefined
		return relay(label, source, pickStr(v, 'sender'), count, stored)
	},
})

/** Coinbase's signed messages: abi.encode(string kind, uint64 timestamp, string symbol, uint64 price × 1e6). */
function coinbasePoints(messages: string[]): Point[] {
	return messages.flatMap((m) => {
		const hex = b64Hex(m)
		if (!hex) return []
		try {
			const [, , symbol, price] = decodeAbiParameters([{ type: 'string' }, { type: 'uint64' }, { type: 'string' }, { type: 'uint64' }], hex)
			return [{ name: symbol, price: shiftDec(price.toString(), -6) }]
		} catch {
			return []
		}
	})
}

/** Pyth attestations: price × 10^expo, keyed by the feed's price id. */
function pythPoints(attestations: Value[]): Point[] {
	return attestations.map((a) => {
		const id = pickStr(a, 'price_id', 'priceId')
		const price = pickStr(a, 'price')
		const expo = Number(pickStr(a, 'expo'))
		return { name: id.startsWith('0x') || !id ? id : `0x${id}`, id: true, price: price && Number.isInteger(expo) ? shiftDec(price, expo) : undefined }
	})
}

export const specs: SpecMap = {
	[`${ORACLE}.MsgRelayChainlinkPrices`]: {
		label: 'Relay Chainlink prices',
		describe: (v, ctx) => {
			const reports = objects(pickList(v, 'reports'))
			// The reports are signed blobs whose scale depends on the feed's schema: the chain's events give the prices.
			const stored = storedPrices(ctx, 'ChainlinkDataStreams')
			const feeds = stored.length ? stored : reports.map((r) => ({ name: b64Hex(pickStr(r, 'feed_id', 'feedId')), id: true })).filter((p) => p.name)
			return relay('Relay Chainlink prices', 'Chainlink', pickStr(v, 'sender'), reports.length, feeds)
		},
	},
	[`${ORACLE}.MsgRelayPythPrices`]: {
		label: 'Relay Pyth prices',
		describe: (v) => {
			const points = pythPoints(objects(pickList(v, 'price_attestations', 'priceAttestations')))
			return relay('Relay Pyth prices', 'Pyth', pickStr(v, 'sender'), points.length, points)
		},
	},
	[`${ORACLE}.MsgRelayPythProPrices`]: opaqueRelay('Relay Pyth Pro prices', 'Pyth Pro', 'PythPro'),
	[`${ORACLE}.MsgRelaySedaFastPrices`]: opaqueRelay('Relay SEDA prices', 'SEDA', 'SedaFast'),
	[`${ORACLE}.MsgRelayStorkPrices`]: {
		label: 'Relay Stork prices',
		describe: (v) => {
			// Each asset comes signed by several publishers with the same price (× 1e18): the first stands for them.
			const pairs = objects(pickList(v, 'asset_pairs', 'assetPairs'))
			const points = pairs.map((p) => {
				const first = objects(pickList(p, 'signed_prices', 'signedPrices'))[0]
				const price = pickStr(first, 'price')
				return { name: pickStr(p, 'asset_id', 'assetId'), price: price ? shiftDec(price, -18) : undefined }
			})
			return relay('Relay Stork prices', 'Stork', pickStr(v, 'sender'), pairs.length, points)
		},
	},
	[`${ORACLE}.MsgRelayCoinbaseMessages`]: {
		label: 'Relay Coinbase prices',
		describe: (v) => {
			const messages = strings(pickList(v, 'messages'))
			return relay('Relay Coinbase prices', 'Coinbase', pickStr(v, 'sender'), messages.length, coinbasePoints(messages))
		},
	},
	[`${ORACLE}.MsgRelayProviderPrices`]: {
		label: 'Relay provider prices',
		describe: (v) => {
			const symbols = strings(pickList(v, 'symbols'))
			const prices = strings(pickList(v, 'prices'))
			const points = symbols.map((s, i) => ({ name: s, price: prices[i] || undefined }))
			// 'Relay 6 InjectiveLabs prices': the provider is a name the relayer registered.
			return relay('Relay provider prices', pickStr(v, 'provider') || 'provider', pickStr(v, 'sender'), points.length, points)
		},
	},
	[`${ORACLE}.MsgRelayPriceFeedPrice`]: {
		label: 'Relay price feed',
		describe: (v) => {
			const bases = strings(pickList(v, 'base'))
			const quotes = strings(pickList(v, 'quote'))
			const prices = strings(pickList(v, 'price'))
			const points = bases.map((b, i) => ({ name: quotes[i] ? `${b}/${quotes[i]}` : b, price: prices[i] || undefined }))
			return relay('Relay price feed', '', pickStr(v, 'sender'), points.length, points)
		},
	},
	[`${ORACLE}.MsgRelayBandRates`]: {
		label: 'Relay Band rates',
		describe: (v) => {
			// Band rates are integers × 1e9 (the oracle module's Band multiplier).
			const symbols = strings(pickList(v, 'symbols'))
			const rates = strings(pickList(v, 'rates'))
			const points = symbols.map((s, i) => ({ name: s, price: rates[i] ? shiftDec(rates[i], -9) : undefined }))
			return relay('Relay Band rates', 'Band', pickStr(v, 'relayer'), points.length, points, 'rate')
		},
	},
	[`${ORACLE}.MsgRequestBandIBCRates`]: {
		label: 'Request Band rates',
		describe: (v) => {
			const id = pickStr(v, 'request_id', 'requestId')
			return {
				title: 'Request Band rates',
				summary: [text('Request Band rates over IBC'), ...(id ? [text(' for request '), value(id)] : [])],
				rows: rows(!!pickStr(v, 'sender') && row('Requester', address(pickStr(v, 'sender')))),
			}
		},
	},
	[`${ORACLE}.MsgUpdateParams`]: updateParams('oracle'),
}
