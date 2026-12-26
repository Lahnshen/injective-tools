// What the wallet holds, as the rows of the move's second step: what can be moved (tokens, NFTs) with how it moves, and
// what can't (staked INJ, loans, positions…) with why and where to deal with it.
import { getAddress } from 'viem'
import { whyNotSendable } from '$lib/features/nfts/transfer'
import type { OwnedNft } from '$lib/features/nfts/types'
import { cw20OfToken } from '$lib/features/portfolio/actions'
import { erc20OfDenom } from '$lib/features/portfolio/erc20'
import { INJ_DENOM } from '$lib/injective/config'
import { copycat } from '$lib/tokens/copycat'
import type { Balance, Token } from '$lib/tokens/types'
import type { Coin, Cw20, Nft, Selection } from './plan'

export type Movable = {
	key: string
	group: 'tokens' | 'nfts'
	label: string
	sub?: string
	denom?: string
	amount: bigint
	image?: string
	move: { kind: 'coin'; coin: Coin } | { kind: 'cw20'; cw20: Cw20 } | { kind: 'erc20'; coin: Coin } | { kind: 'nft'; nft: Nft }
	/** Why it can't go from this wallet; such a row is shown greyed, never chosen. */
	blocked?: string
	/** Chosen to begin with: everything but unlisted tokens (probably airdropped). */
	on: boolean
}

/** Sources that mean someone listed the token on purpose (a launchpad counts: people buy those). */
const LISTED_SOURCES = new Set(['injective-lists', 'choice', 'sprout', 'runup'])

/** Not on any list, or named like a listed token: likely an airdrop nobody asked for. */
export const unlisted = (t: Token) => copycat(t) || (!t.verified && !t.sources.some((s) => LISTED_SOURCES.has(s)))

/** The wallet's tokens as rows. `evm`: the connected wallet can send EVM transactions (plain ERC-20s need it). */
export function tokenRows(bank: Balance[], cw20: Balance[], evmTokens: Balance[], tokenOf: (denom: string) => Token, evm: boolean): Movable[] {
	const row = (b: Balance, move: Movable['move'], blocked?: string): Movable => {
		const t = tokenOf(b.denom)
		return { key: `t:${b.denom}`, group: 'tokens', label: t.symbol, sub: t.name !== t.symbol && t.name !== b.denom ? t.name : undefined, denom: b.denom, amount: BigInt(b.amount), move, blocked, on: !blocked && (b.denom === INJ_DENOM || !unlisted(t)) }
	}
	const positive = (b: Balance) => /^\d+$/.test(b.amount) && BigInt(b.amount) > 0n
	return [
		...bank.filter(positive).map((b) => row(b, { kind: 'coin', coin: { denom: b.denom, amount: BigInt(b.amount) } })),
		...cw20.filter(positive).map((b) => row(b, { kind: 'cw20', cw20: { denom: b.denom, contract: cw20OfToken(b.denom)!, amount: BigInt(b.amount) } })),
		...evmTokens
			.filter((b) => positive(b) && erc20OfDenom(b.denom))
			.map((b) => row(b, { kind: 'erc20', coin: { denom: b.denom, amount: BigInt(b.amount) } }, evm ? undefined : 'Needs an EVM wallet')),
	].sort((a, b) => Number(b.denom === INJ_DENOM) - Number(a.denom === INJ_DENOM))
}

export function nftRows(owned: OwnedNft[], evm: boolean): Movable[] {
	return owned.map((n) => {
		const blocked = whyNotSendable(n, evm)
		const collection = n.standard === 'cw721' ? n.collection : getAddress(n.collection)
		return {
			key: `n:${n.collection}:${n.tokenId}`,
			group: 'nfts',
			label: n.name,
			sub: n.collectionName,
			amount: BigInt(n.amount),
			image: n.image,
			move: { kind: 'nft', nft: { standard: n.standard, collection, collectionName: n.collectionName, tokenId: n.tokenId, name: n.name, amount: BigInt(n.amount) } },
			blocked,
			on: !blocked,
		}
	})
}

/** What the chosen rows move. INJ is apart: plan.ts decides its amount from the fee. */
export function selectionOf(rows: Movable[], chosen: Set<string>): Selection {
	const sel: Selection = { coins: [], cw20: [], cw721: [], erc20: [], evmNfts: [], inj: false }
	for (const r of rows) {
		if (r.blocked || !chosen.has(r.key)) continue
		const m = r.move
		if (m.kind === 'coin') {
			if (m.coin.denom === INJ_DENOM) sel.inj = true
			else sel.coins.push(m.coin)
		} else if (m.kind === 'cw20') sel.cw20.push(m.cw20)
		else if (m.kind === 'erc20') sel.erc20.push(m.coin)
		else if (m.nft.standard === 'cw721') sel.cw721.push(m.nft)
		else sel.evmNfts.push(m.nft)
	}
	return sel
}
