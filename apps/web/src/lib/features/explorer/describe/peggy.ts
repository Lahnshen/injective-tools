// Describers for Peggy, Injective's Ethereum bridge: users bridge tokens out (MsgSendToEth) and cancel; orchestrators
// (each validator's bridge signer) request and sign withdrawal batches and validator sets, and attest what happened on
// Ethereum (deposits, executed batches, ERC-20 deployments, validator set updates) with claims; governance sets rate
// limits, blacklists and params. Ethereum addresses and blocks link to Etherscan.
import { getAddress } from 'viem'
import { short } from '$lib/format'
import { lcd } from '$lib/injective/rpc'
import type { ExplorerEvent } from '../api'
import { parseAddress } from '../links'
import { tokenInfo } from './lookups'
import { address, amount, asCoin, code, coin, fmtDec, link, list, obj, row, rows, str, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, Part, SpecMap, Value } from './types'

// --- Ethereum side -----------------------------------------------------------------------------------------------------

const ETHERSCAN = 'https://etherscan.io'

/** An address on Ethereum (not an explorer address): short, linked to Etherscan. */
const ethAddress = (a: string): Part => link(`${ETHERSCAN}/address/${a}`, short(a))
const ethBlock = (n: string): Part => link(`${ETHERSCAN}/block/${n}`, fmtDec(n))

/** An address on Injective, or (when it isn't one, as a bad claim may carry) the text as written. */
const injAddress = (a: string): Part => (parseAddress(a) ? address(a) : value(a, { mono: true }))

/** A signature or other long hex, short, the whole value on hover. */
const hex = (s: string): Part => value(short(s, 10, 8), { mono: true, title: s })

/** A part made from a field only when the field has a value: rows with no value are left out. */
const ifSet = (s: string | undefined, make: (s: string) => Part): Part | undefined => (s ? make(s) : undefined)

// INJ itself (Ethereum's INJ maps to the native denom), answered without a request.
const INJ_ON_ETHEREUM = '0xe28b3B32B6c345A34Ff64674606124Dd5Aceca30'.toLowerCase()
const erc20Denoms = new Map<string, Promise<string>>()

/**
 * The Injective denom of an ERC-20 the bridge carries: Peggy's own map, which knows the tokens that started on
 * Injective (INJ → 'inj', a factory token's ERC-20 → 'factory/…'); every other token is 'peggy' + its checksummed
 * contract. A failed lookup falls back to that form and is asked again next time.
 */
function erc20Denom(contract: string): Promise<string> {
	const key = contract.toLowerCase()
	if (key === INJ_ON_ETHEREUM) return Promise.resolve('inj')
	let p = erc20Denoms.get(key)
	if (!p) {
		p = lcd<{ denom?: string }>(`/peggy/v1/cosmos_originated/erc20_to_denom?erc20=${encodeURIComponent(contract)}`).then((b) => {
			if (!b.denom) throw new Error('No denom')
			return b.denom
		})
		erc20Denoms.set(key, p)
		p.catch(() => erc20Denoms.delete(key))
	}
	return p.catch(() => {
		try {
			return `peggy${getAddress(contract)}`
		} catch {
			return `peggy${contract}`
		}
	})
}

/** A token by denom, as its symbol (for sentences without an amount: "Request a withdrawal batch for USDT"). */
async function tokenName(denom: string): Promise<Part> {
	const token = await tokenInfo(denom).catch(() => undefined)
	return value(token?.symbol || denom, { title: denom })
}

const tokenOfContract = async (contract: string) => tokenName(await erc20Denom(contract))

// --- Events ------------------------------------------------------------------------------------------------------------

/** A Peggy typed event's attributes (their values are JSON: '"33320"', '["1","2"]'), parsed; undefined when absent. */
function peggyEvent(events: ExplorerEvent[], name: string): Record<string, unknown> | undefined {
	const ev = events.find((e) => e.type === `injective.peggy.v1.${name}`)
	if (!ev) return
	return Object.fromEntries(
		(ev.attributes ?? []).map((a) => {
			try {
				return [a.key, JSON.parse(a.value) as unknown]
			} catch {
				return [a.key, a.value]
			}
		}),
	)
}

const asText = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')

/** The validator whose orchestrator voted on a claim (from its attestation vote). */
const voterRow = (ctx: DescribeContext) => row('Validator', ifSet(asText(peggyEvent(ctx.events, 'EventAttestationVote')?.voter), address))

/** Rows every claim ends with: where on Ethereum it happened, its event nonce, who claimed it and for which validator. */
const claimRows = (v: Value, ctx: DescribeContext): DetailRow[] =>
	rows(
		row('Ethereum block', ifSet(str(v, 'block_height'), ethBlock)),
		row('Event nonce', ifSet(str(v, 'event_nonce'), value)),
		row('Orchestrator', ifSet(str(v, 'orchestrator'), address)),
		voterRow(ctx),
	)

// --- Users -------------------------------------------------------------------------------------------------------------

function sendToEth(v: Value, ctx: DescribeContext): Description {
	const sent = asCoin(v.amount)
	const fee = asCoin(v.bridge_fee)
	const event = peggyEvent(ctx.events, 'EventSendToEth')
	return {
		title: 'Bridge to Ethereum',
		summary: [text('Bridge '), ...(sent ? [coin(sent)] : []), text(' to Ethereum '), ethAddress(str(v, 'eth_dest'))],
		rows: rows(
			row('From', address(str(v, 'sender'))),
			row('Bridge fee', fee && fee.amount !== '0' && coin(fee)),
			row('Transfer id', ifSet(asText(event?.outgoing_tx_id), value)),
		),
	}
}

async function requestBatch(v: Value, ctx: DescribeContext): Promise<Description> {
	const batch = peggyEvent(ctx.events, 'EventOutgoingBatch')
	const ids = Array.isArray(batch?.batch_tx_ids) ? batch.batch_tx_ids.map(asText).filter(Boolean) : []
	const expires = asText(batch?.batch_timeout)
	return {
		title: 'Request withdrawal batch',
		summary: [text('Request a withdrawal batch for '), await tokenName(str(v, 'denom'))],
		rows: rows(
			row('Batch', ifSet(asText(batch?.batch_nonce), value)),
			row('Transfers', ids.length > 0 && value(ids.join(', '))),
			row('Expires', expires ? [text('Ethereum block '), ethBlock(expires)] : undefined),
			row('Orchestrator', address(str(v, 'orchestrator'))),
		),
	}
}

// --- Orchestrators: signatures and claims --------------------------------------------------------------------------------

async function confirmBatch(v: Value): Promise<Description> {
	return {
		title: 'Sign withdrawal batch',
		summary: [text('Sign withdrawal batch '), value(str(v, 'nonce')), text(' of '), await tokenOfContract(str(v, 'token_contract'))],
		rows: rows(
			row('Orchestrator', address(str(v, 'orchestrator'))),
			row('Ethereum signer', ifSet(str(v, 'eth_signer'), ethAddress)),
			row('Signature', ifSet(str(v, 'signature'), hex)),
		),
	}
}

async function depositClaim(v: Value, ctx: DescribeContext): Promise<Description> {
	const denom = await erc20Denom(str(v, 'token_contract'))
	return {
		title: 'Attest deposit',
		summary: [
			text('Deposit '),
			amount(denom, str(v, 'amount') || '0'),
			text(' from Ethereum '),
			ethAddress(str(v, 'ethereum_sender')),
			text(' to '),
			injAddress(str(v, 'cosmos_receiver')),
		],
		rows: rows(row('Token contract', ethAddress(str(v, 'token_contract'))), ...claimRows(v, ctx), row('Data', ifSet(str(v, 'data'), code))),
	}
}

async function withdrawClaim(v: Value, ctx: DescribeContext): Promise<Description> {
	return {
		title: 'Attest withdrawal',
		summary: [text('Attest withdrawal batch '), value(str(v, 'batch_nonce')), text(' of '), await tokenOfContract(str(v, 'token_contract')), text(' sent on Ethereum')],
		rows: claimRows(v, ctx),
	}
}

async function valsetUpdatedClaim(v: Value, ctx: DescribeContext): Promise<Description> {
	const members = list(v, 'members').length
	const reward = str(v, 'reward_amount')
	const rewardToken = str(v, 'reward_token')
	const rewardDenom = /^\d+$/.test(reward) && reward !== '0' && rewardToken ? await erc20Denom(rewardToken) : undefined
	return {
		title: 'Attest validator set',
		summary: [text('Attest validator set '), value(str(v, 'valset_nonce')), text(' updated on Ethereum')],
		rows: rows(
			row('Members', value(`${members} validator${members === 1 ? '' : 's'}`)),
			row('Reward', rewardDenom ? amount(rewardDenom, reward) : undefined),
			...claimRows(v, ctx),
		),
	}
}

function erc20DeployedClaim(v: Value, ctx: DescribeContext): Description {
	const decimals = str(v, 'decimals')
	return {
		title: 'Attest ERC-20 deployment',
		summary: [text('Attest the ERC-20 of '), value(str(v, 'symbol') || str(v, 'cosmos_denom')), text(' deployed at '), ethAddress(str(v, 'token_contract'))],
		rows: rows(
			row('Denom', ifSet(str(v, 'cosmos_denom'), (d) => value(d, { mono: true }))),
			row('Name', ifSet(str(v, 'name'), value)),
			row('Decimals', ifSet(decimals, value)),
			...claimRows(v, ctx),
		),
	}
}

// --- Governance ----------------------------------------------------------------------------------------------------------

const authority = (v: Value) => row('Authority', ifSet(str(v, 'authority') || str(v, 'signer'), address))
const usd = (s: string) => value(`$${fmtDec(s, 2)}`, { title: s })
const blocks = (s: string) => value(`${fmtDec(s)} blocks`)

function blacklist(add: boolean) {
	return (v: Value): Description => {
		const addresses = list(v, 'blacklist_addresses').filter((a): a is string => typeof a === 'string')
		const n = `${addresses.length} Ethereum address${addresses.length === 1 ? '' : 'es'}`
		return {
			title: add ? 'Blacklist Ethereum addresses' : 'Lift Ethereum blacklist',
			summary: add ? [text('Blacklist '), value(n)] : [text('Remove '), value(n), text(' from the blacklist')],
			rows: rows(row('Addresses', addresses.flatMap((a, i) => (i ? [text(', '), ethAddress(a)] : [ethAddress(a)]))), authority(v)),
		}
	}
}

// --- Specs -----------------------------------------------------------------------------------------------------------------

export const specs: SpecMap = {
	'injective.peggy.v1.MsgSendToEth': { label: 'Bridge to Ethereum', describe: sendToEth },
	'injective.peggy.v1.MsgCancelSendToEth': {
		label: 'Cancel bridge transfer',
		describe: (v) => ({
			title: 'Cancel bridge transfer',
			summary: [text('Cancel bridge transfer '), value(str(v, 'transaction_id'))],
			rows: rows(row('From', address(str(v, 'sender')))),
		}),
	},
	'injective.peggy.v1.MsgRequestBatch': { label: 'Request withdrawal batch', describe: requestBatch },
	'injective.peggy.v1.MsgConfirmBatch': { label: 'Sign withdrawal batch', describe: confirmBatch },
	'injective.peggy.v1.MsgValsetConfirm': {
		label: 'Sign validator set',
		describe: (v) => ({
			title: 'Sign validator set',
			summary: [text('Sign bridge validator set '), value(str(v, 'nonce'))],
			rows: rows(
				row('Orchestrator', address(str(v, 'orchestrator'))),
				row('Ethereum signer', ifSet(str(v, 'eth_address'), ethAddress)),
				row('Signature', ifSet(str(v, 'signature'), hex)),
			),
		}),
	},
	'injective.peggy.v1.MsgSetOrchestratorAddresses': {
		label: 'Set orchestrator',
		describe: (v, ctx) => {
			const validator = asText(peggyEvent(ctx.events, 'EventSetOrchestratorAddresses')?.validator_address)
			return {
				title: 'Set orchestrator',
				summary: [text('Set orchestrator '), address(str(v, 'orchestrator')), text(' and Ethereum signer '), ethAddress(str(v, 'eth_address'))],
				rows: rows(row('Validator', address(validator || str(v, 'sender')))),
			}
		},
	},
	'injective.peggy.v1.MsgDepositClaim': { label: 'Attest deposit', describe: depositClaim },
	'injective.peggy.v1.MsgWithdrawClaim': { label: 'Attest withdrawal', describe: withdrawClaim },
	'injective.peggy.v1.MsgValsetUpdatedClaim': { label: 'Attest validator set', describe: valsetUpdatedClaim },
	'injective.peggy.v1.MsgERC20DeployedClaim': { label: 'Attest ERC-20 deployment', describe: erc20DeployedClaim },
	'injective.peggy.v1.MsgSubmitBadSignatureEvidence': {
		label: 'Report bad signature',
		describe: (v) => {
			const subject = obj(v, 'subject')
			const kind = str(subject, '@type').split('.').at(-1) ?? ''
			return {
				title: 'Report bad signature',
				summary: [text('Report a bad signature'), ...(kind ? [text(' on '), value(kind === 'Valset' ? 'a validator set' : kind === 'OutgoingTxBatch' ? 'a withdrawal batch' : kind)] : [])],
				rows: rows(
					row('Reporter', address(str(v, 'sender'))),
					row('Signature', ifSet(str(v, 'signature'), hex)),
					row('Subject', subject && code(JSON.stringify(subject, null, 2))),
				),
			}
		},
	},
	'injective.peggy.v1.MsgCreateRateLimit': {
		label: 'Create bridge rate limit',
		describe: async (v) => ({
			title: 'Create bridge rate limit',
			summary: [
				text('Limit withdrawals of '),
				await tokenOfContract(str(v, 'token_address')),
				text(' to '),
				usd(str(v, 'rate_limit_usd')),
				text(' per '),
				blocks(str(v, 'rate_limit_window')),
			],
			rows: rows(
				row('Token contract', ethAddress(str(v, 'token_address'))),
				row('Price feed', ifSet(str(v, 'token_price_id'), hex)),
				authority(v),
			),
		}),
	},
	'injective.peggy.v1.MsgUpdateRateLimit': {
		label: 'Update bridge rate limit',
		describe: async (v) => ({
			title: 'Update bridge rate limit',
			summary: [
				text('Limit withdrawals of '),
				await tokenOfContract(str(v, 'token_address')),
				text(' to '),
				usd(str(v, 'new_rate_limit_usd')),
				text(' per '),
				blocks(str(v, 'new_rate_limit_window')),
			],
			rows: rows(
				row('Token contract', ethAddress(str(v, 'token_address'))),
				row('Price feed', ifSet(str(v, 'new_token_price_id'), hex)),
				authority(v),
			),
		}),
	},
	'injective.peggy.v1.MsgRemoveRateLimit': {
		label: 'Remove bridge rate limit',
		describe: async (v) => ({
			title: 'Remove bridge rate limit',
			summary: [text('Lift the withdrawal limit of '), await tokenOfContract(str(v, 'token_address'))],
			rows: rows(row('Token contract', ethAddress(str(v, 'token_address'))), authority(v)),
		}),
	},
	'injective.peggy.v1.MsgBlacklistEthereumAddresses': { label: 'Blacklist Ethereum addresses', describe: blacklist(true) },
	'injective.peggy.v1.MsgRevokeEthereumBlacklist': { label: 'Lift Ethereum blacklist', describe: blacklist(false) },
	'injective.peggy.v1.MsgUpdateParams': {
		label: 'Update Peggy params',
		describe: (v) => ({ title: 'Update Peggy params', summary: [], rows: rows(authority(v), row('Params', v.params ? code(JSON.stringify(v.params, null, 2)) : undefined)) }),
	},
}
