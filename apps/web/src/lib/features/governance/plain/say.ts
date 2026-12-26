// The pieces each kind of proposal is put into words with, and how they're joined: the headline from verb phrases in
// the proposal's tense, the glossary of terms a reader may not know, what one decoder hands back (Part).
import type { Change, Env, Fact, Proposal, Topic } from './types'
import { cap, day, type Stage, stageOf } from './words'

/** A verb and what follows it: { verb: ['Opens', 'Opened'], rest: 'a market on gold' }. `verb[2]` when the participle differs. */
export type Phrase = { verb: [present: string, past: string, participle?: string]; rest: string }

/** One verb form for a phrase after the first: "changes", "changed", "changed" (after "Would have … and"). */
function form(stage: Stage, [present, past, participle]: Phrase['verb']): string {
	return stage === 'open' ? present : stage === 'passed' ? past : (participle ?? past)
}

/** What a headline ends with when it can't name everything. */
export const OTHER: Phrase = { verb: ['Makes', 'Made', 'made'], rest: 'other changes' }

/** The phrases as one sentence: "Closes the ARKB market and changes the price source of 3 markets." */
export function sentence(stage: Stage, phrases: Phrase[]): string {
	const parts = phrases.map((p, i) => {
		const v = form(stage, p.verb)
		// "Changed the price source of 2 markets and the funding limit of 3", not "…and changed the funding limit…".
		if (i > 0 && form(stage, phrases[i - 1].verb) === v) return p.rest
		const word = i === 0 ? (stage === 'rejected' || stage === 'failed' ? `Would have ${v.toLowerCase()}` : v) : v.toLowerCase()
		return `${word} ${p.rest}`.trim()
	})
	const joined = parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
	return `${cap(joined)}.`
}

/** A sentence in the proposal's tense: [while open, once passed, when it didn't pass]. */
export function tensed(stage: Stage, open: string, passed: string, notPassed: string): string {
	return stage === 'open' ? open : stage === 'passed' ? passed : notPassed
}

/** "Nothing changes for holders.", in the proposal's tense: what a proposal leaves alone. */
export const unchanged = (stage: Stage, what: string): string => tensed(stage, `Nothing changes ${what}.`, `Nothing changed ${what}.`, `Nothing would have changed ${what}.`)

// --- Glossary --------------------------------------------------------------------------------------------------------------

export const GLOSSARY = {
	perpetual: ['Perpetual market', 'A market to bet on a price going up or down without owning the asset, and without an end date.'],
	futures: ['Futures market', 'A market to bet on a price going up or down until a set day, when every position is settled.'],
	spot: ['Spot market', 'A market where tokens change hands at once, like an exchange counter.'],
	binary: ['Binary options', 'Bets that pay a fixed amount when something happens by a set time, and nothing when it doesn’t.'],
	leverage: ['Leverage', 'Trading with more than you put in: with 10x, $100 holds a $1,000 position, and losses grow just as fast.'],
	makerTaker: ['Maker and taker', 'A maker’s order waits in the order book; a taker’s order trades at once against it. A negative fee is a rebate.'],
	settlement: ['Settlement', 'Closing every open position at one price and paying each trader what they’re owed.'],
	priceStep: ['Price step', 'The smallest amount a price can move by: with a step of 0.01, 1.23 is a valid price but 1.234 isn’t.'],
	funding: ['Funding', 'A payment between buyers and sellers of a perpetual every hour, which keeps its price close to the real one.'],
	oracle: ['Oracle', 'A service that brings outside prices onto the chain, so markets know what an asset is worth.'],
	liquidation: ['Liquidation', 'Closing a position by force when the money backing it runs too low, before losses exceed it.'],
	margin: ['Margin', 'The money a trader puts up to back a position.'],
	minNotional: ['Smallest order value', 'The least an order must be worth, so the order book isn’t flooded with tiny orders.'],
	communityPool: ['Community pool', 'INJ set aside from fees and new supply that only a governance vote can spend.'],
	validator: ['Validator', 'An operator whose computers make the chain’s blocks; stakers lend them INJ and share their rewards.'],
	block: ['Block', 'A batch of transactions the chain adds about every half second; the height counts them.'],
	contractCode: ['Contract code', 'A program stored on the chain; contracts are made from it, and each one then runs it.'],
	sudo: ['Sudo', 'A contract call only governance can make, to change what the contract’s owner normally can’t.'],
	ibc: ['IBC', 'How Cosmos chains send each other tokens and messages; each side follows the other with a light client.'],
	lightClient: ['Light client', 'What Injective uses to follow another chain; if it isn’t updated in time it expires and transfers stop.'],
	erc20: ['ERC-20', 'The token standard of Ethereum-style apps, which Injective’s EVM uses.'],
	evm: ['EVM', 'The part of Injective that runs Ethereum-style apps and contracts.'],
	inflation: ['Inflation', 'New INJ created each year and paid to stakers; the rate moves between a floor and a ceiling.'],
	staking: ['Staking', 'Lending INJ to a validator to help secure the chain, for a share of the rewards.'],
	burnAuction: ['Burn auction', 'A regular auction of fees collected by apps; the INJ the winner pays is burned.'],
	rewardPoints: ['Reward points', 'Points an account earns with the trading fees it pays; each round’s rewards are shared out by points.'],
	upgrade: ['Software upgrade', 'At a set block the chain stops, and validators restart it on the new version.'],
	gas: ['Gas', 'The measure of the work a transaction makes the chain do; its fee is the gas times a price.'],
	whiteKnight: ['White-knight liquidator', 'An account allowed to take over a position that’s being liquidated, rather than close it on the market.'],
	relayer: ['Relayer', 'An account that posts prices or messages to the chain on a service’s behalf.'],
	metadata: ['Token metadata', 'The name, symbol and decimals that wallets and apps show for a token.'],
	decimals: ['Decimals', 'How many places a token’s amounts are divided into: with 6, one token is 1,000,000 of its smallest unit.'],
	feeTier: ['Fee tier', 'A discount on trading fees for accounts that stake enough INJ and trade enough over the last 30 days.'],
	bridge: ['Peggy bridge', 'Injective’s bridge to Ethereum, run by the validators.'],
	textProposal: ['Text proposal', 'A proposal that only asks a question: passing it runs nothing on the chain.'],
	expedited: ['Expedited', 'A proposal with a shorter vote that needs more Yes votes to pass.'],
	marketAdmin: ['Market admin', 'An account allowed to change some of a market’s settings without a vote.'],
	pin: ['Pinned code', 'Contract code kept loaded in the validators’ memory, so running it costs less gas.'],
} satisfies Record<string, [string, string]>

export type Word = keyof typeof GLOSSARY

// --- What one decoder hands back ------------------------------------------------------------------------------------------

export type Part = {
	topic: Topic
	/** The headline's phrases; `headline` instead when it isn't built from phrases (text proposals). */
	phrases: Phrase[]
	/** Shorter ways to say the same, tried in order when the headline runs too long. */
	phrasings?: Phrase[][]
	headline?: string
	meaning: string[]
	changes: Change[]
	facts: Fact[]
	careful?: string
	words: Word[]
	complete: boolean
	/** What happens if it passes, when that isn't "takes effect as soon as it passes" (a planned upgrade, payments). */
	ifPasses?: string
	/** What stays as it is if it fails: ['the markets keep their settings', 'the markets kept their settings']. */
	stays: [open: string, past: string]
}

export const emptyPart = (topic: Topic, stays: Part['stays']): Part => ({
	topic,
	phrases: [],
	meaning: [],
	changes: [],
	facts: [],
	words: [],
	complete: true,
	stays,
})

/** What every decoder gets: the proposal, the world outside, the tense. */
export type Ctx = { proposal: Proposal; env: Env; stage: Stage }

export const ctxOf = (proposal: Proposal, env: Env): Ctx => ({ proposal, env, stage: stageOf(proposal.status) })

/** A message as decoders see it: its type name ('MsgStoreCode', 'SpotMarketLaunchProposal'), full type and fields. */
export type Msg = { name: string; type: string; value: Record<string, unknown> }

/** A fact whose value is an account or a contract, by name or cut short: the page links it to the explorer. */
export const accountFact = (label: string, value: string, address: string): Fact => ({
	label,
	value,
	...(/^(inj1[02-9ac-hj-np-z]{38,58}|0x[0-9a-fA-F]{40})$/.test(address) ? { account: { of: 'value' as const, address } } : {}),
})

/** The day voting ended, for "Took effect on Dec 22". */
export const endDay = (ctx: Ctx) => (ctx.proposal.votingEndTime ? day(Date.parse(ctx.proposal.votingEndTime), ctx.env.now()) : '')
