// Describers for Injective's own modules other than the exchange, Peggy and wasmx: the token factory, the burn auction,
// insurance funds, token permissions, ERC-20 pairs and tx fees here; oracle relays in injective-oracle.ts and EVM
// transactions in injective-evm.ts.
import { parseAddress } from '../links'
import {
	addressRow,
	duration,
	eventsOf,
	isoDate,
	json,
	objects,
	pick,
	pickCoin,
	pickList,
	pickStr,
	strings,
	tokenName,
	transfers,
	unixDate,
	updateParams,
	uriPart,
} from './injective-common'
import { specs as evm } from './injective-evm'
import { specs as oracle } from './injective-oracle'
import { marketInfo } from './lookups'
import { address, coin, coins, fmtDec, market, obj, row, rows, str, text, value } from './parts'
import type { DescribeContext, DetailRow, MsgSpec, Part, SpecMap, Value } from './types'
import type { Coin } from '../api'

// --- Token factory ------------------------------------------------------------------------------------------------------

const TF = 'injective.tokenfactory.v1beta1'

/** Whether an address is the all-zero one (inj1qqqq…e2hm49): handing a token to it renounces its admin for good. */
const isZeroAddress = (a: string) => !a || /^0x0{40}$/i.test(parseAddress(a)?.evm ?? '')

/** The symbol a token's metadata gives it, else the one the app knows. */
async function tokenLabel(denom: string, symbol?: string): Promise<Part> {
	return symbol ? value(symbol, { title: denom }) : tokenName(denom)
}

const tokenfactory: SpecMap = {
	[`${TF}.MsgCreateDenom`]: {
		label: 'Create token',
		describe: (v, ctx) => {
			const sender = str(v, 'sender')
			const sub = str(v, 'subdenom')
			const denom = `factory/${sender}/${sub}`
			const name = str(v, 'name')
			const symbol = str(v, 'symbol')
			// Newer messages carry the token's details; older ones only the subdenom (name, symbol and decimals empty).
			const detailed = !!(name || symbol)
			const allowBurn = pick(v, 'allow_admin_burn', 'allowAdminBurn')
			// The creation fee is the message's only transfer from the creator.
			const fee = transfers(ctx).find((t) => t.sender === sender)?.coins ?? []
			return {
				title: 'Create token',
				summary: [text('Create token '), value(sub, { title: denom })],
				rows: rows(
					!!name && row('Name', value(name)),
					!!symbol && row('Symbol', value(symbol)),
					detailed && row('Decimals', value(pickStr(v, 'decimals') || '0')),
					typeof allowBurn === 'boolean' && row('Admin burn', text(allowBurn ? 'Allowed' : 'Not allowed')),
					fee.length > 0 && row('Creation fee', coins(fee)),
					row('Denom', value(denom, { mono: true })),
				),
			}
		},
	},
	[`${TF}.MsgMint`]: {
		label: 'Mint',
		describe: (v) => {
			const sender = str(v, 'sender')
			const minted = pickCoin(v, 'amount')
			// An empty receiver mints to the admin.
			const receiver = pickStr(v, 'receiver', 'mint_to_address', 'mintToAddress') || sender
			return {
				title: 'Mint',
				summary: [text('Mint '), ...(minted ? [coin(minted)] : []), text(' to '), address(receiver)],
				rows: rows(receiver !== sender && addressRow('Minter', sender)),
			}
		},
	},
	[`${TF}.MsgBurn`]: {
		label: 'Burn',
		describe: (v) => {
			const sender = str(v, 'sender')
			const burned = pickCoin(v, 'amount')
			const from = pickStr(v, 'burnFromAddress', 'burn_from_address')
			const other = !!from && from !== sender
			return {
				title: 'Burn',
				summary: [text('Burn '), ...(burned ? [coin(burned)] : [text('tokens')]), ...(other ? [text(' from '), address(from)] : [])],
				rows: rows(other && addressRow('Burner', sender)),
			}
		},
	},
	[`${TF}.MsgChangeAdmin`]: {
		label: 'Change token admin',
		describe: async (v) => {
			const denom = str(v, 'denom')
			const admin = pickStr(v, 'new_admin', 'newAdmin')
			const token = await tokenName(denom)
			return {
				title: 'Change token admin',
				summary: isZeroAddress(admin) ? [text('Renounce the admin of '), token] : [text('Hand token '), token, text(' to '), address(admin)],
				rows: rows(addressRow('Current admin', str(v, 'sender'))),
			}
		},
	},
	[`${TF}.MsgSetDenomMetadata`]: {
		label: 'Set token details',
		describe: async (v) => {
			const m = obj(v, 'metadata')
			const denom = str(m, 'base')
			const symbol = str(m, 'symbol')
			// Decimals: the field when set, else the display unit's exponent.
			const units = objects(pickList(m, 'denom_units', 'denomUnits'))
			const exponent = Math.max(0, ...units.map((u) => Number(pickStr(u, 'exponent')) || 0))
			const decimals = Number(pickStr(m, 'decimals')) || exponent
			const uri = str(m, 'uri')
			const disabled = obj(v, 'admin_burn_disabled') ?? obj(v, 'adminBurnDisabled')
			const shouldDisable = pick(disabled, 'should_disable', 'shouldDisable')
			return {
				title: 'Set token details',
				summary: [text('Set details of '), await tokenLabel(denom, symbol)],
				rows: rows(
					!!str(m, 'name') && row('Name', value(str(m, 'name'))),
					!!symbol && row('Symbol', value(symbol)),
					!!m && row('Decimals', value(String(decimals))),
					!!str(m, 'description') && row('Description', text(str(m, 'description'))),
					!!uri && row('Logo', uriPart(uri)),
					!!disabled && row('Admin burn', text(shouldDisable === true ? 'Disabled' : 'Enabled')),
					!!denom && row('Denom', value(denom, { mono: true })),
				),
			}
		},
	},
	[`${TF}.MsgUpdateParams`]: updateParams('token factory'),
}

// --- Burn auction --------------------------------------------------------------------------------------------------------

const AUCTION = 'injective.auction.v1beta1'

/** MsgClaimVoucher (auction, insurance, permissions): funds a module couldn't send (a blocked transfer) claimed back. */
const claimVoucher: MsgSpec = {
	label: 'Claim voucher',
	describe: async (v) => ({
		title: 'Claim voucher',
		summary: [text('Claim the '), await tokenName(str(v, 'denom')), text(' voucher')],
		rows: rows(addressRow('Claimer', str(v, 'sender'))),
	}),
}

const auction: SpecMap = {
	[`${AUCTION}.MsgBid`]: {
		label: 'Bid in burn auction',
		describe: (v, ctx) => {
			const bidder = str(v, 'sender')
			const bid = pickCoin(v, 'bid_amount', 'bidAmount')
			const round = pickStr(v, 'round')
			// A higher bid refunds the previous highest bidder: the auction module's transfer to them.
			const refunds = transfers(ctx).filter((t) => t.sender !== bidder && t.recipient !== bidder)
			return {
				title: 'Bid in burn auction',
				summary: [text('Bid '), ...(bid ? [coin(bid)] : []), text(' in burn auction'), ...(round ? [text(' round '), value(round)] : [])],
				rows: rows(
					addressRow('Bidder', bidder),
					...refunds.map((r) => row('Previous bid refunded', coins(r.coins), text(' to '), address(r.recipient))),
				),
			}
		},
	},
	[`${AUCTION}.MsgClaimVoucher`]: claimVoucher,
	[`${AUCTION}.MsgUpdateParams`]: updateParams('burn auction'),
}

// --- Insurance -----------------------------------------------------------------------------------------------------------

const INS = 'injective.insurance.v1beta1'

type FundEvent = { market_ticker?: string; insurance_pool_token_denom?: string }

/** The fund the chain updated (EventInsuranceFundUpdate): its market's ticker, even before the market exists. */
const fundOf = (ctx: DescribeContext): FundEvent | undefined => json<FundEvent>(eventsOf(ctx, `${INS}.EventInsuranceFundUpdate`)[0]?.fund)

/** An insurance fund's market: its ticker when the exchange knows the market, else the one the fund was created with. */
async function fundMarket(id: string, ctx: DescribeContext): Promise<Part> {
	const ticker = fundOf(ctx)?.market_ticker
	if (!ticker || (await marketInfo(id).catch(() => undefined))) return market(id)
	return value(ticker, { title: id })
}

/** The shares minted to an underwriter: the transfer of the fund's share token to them. */
function sharesTo(ctx: DescribeContext, who: string): Coin[] {
	const shareDenom = fundOf(ctx)?.insurance_pool_token_denom
	return transfers(ctx)
		.filter((t) => t.recipient === who)
		.flatMap((t) => t.coins)
		.filter((c) => (shareDenom ? c.denom === shareDenom : /^share\d+$/.test(c.denom)))
}

const insurance: SpecMap = {
	[`${INS}.MsgCreateInsuranceFund`]: {
		label: 'Create insurance fund',
		describe: (v, ctx) => {
			const sender = str(v, 'sender')
			const ticker = str(v, 'ticker')
			const deposit = pickCoin(v, 'initial_deposit', 'initialDeposit')
			const oracleType = pickStr(v, 'oracle_type', 'oracleType')
			const base = pickStr(v, 'oracle_base', 'oracleBase')
			const quote = pickStr(v, 'oracle_quote', 'oracleQuote')
			const expiry = pickStr(v, 'expiry')
			const shares = sharesTo(ctx, sender)
			return {
				title: 'Create insurance fund',
				summary: [text('Create insurance fund for '), value(ticker), ...(deposit ? [text(' with '), coin(deposit)] : [])],
				rows: rows(
					shares.length > 0 && row('Shares received', coins(shares)),
					!!oracleType && row('Oracle', value(oracleType), text(` · ${[base, quote].filter(Boolean).join(' / ')}`)),
					!!expiry && expiry !== '-1' && row('Expiry', unixDate(expiry)),
				),
			}
		},
	},
	[`${INS}.MsgUnderwrite`]: {
		label: 'Underwrite insurance',
		describe: async (v, ctx) => {
			const sender = str(v, 'sender')
			const deposit = pickCoin(v, 'deposit')
			const shares = json<Coin>(eventsOf(ctx, `${INS}.EventUnderwrite`)[0]?.shares)
			return {
				title: 'Underwrite insurance',
				summary: [
					text('Underwrite '),
					...(deposit ? [coin(deposit)] : []),
					text(' in the '),
					await fundMarket(pickStr(v, 'market_id', 'marketId'), ctx),
					text(' insurance fund'),
				],
				rows: rows(!!shares?.denom && row('Shares received', coin(shares)), addressRow('Underwriter', sender)),
			}
		},
	},
	[`${INS}.MsgRequestRedemption`]: {
		label: 'Redeem insurance',
		describe: async (v, ctx) => {
			const shares = pickCoin(v, 'amount')
			type Schedule = { id?: string; claimable_redemption_time?: string }
			const requested = json<Schedule>(eventsOf(ctx, `${INS}.EventRequestRedemption`)[0]?.schedule)
			// The redemption is paid out after the fund's notice period; a payout in this message is said when it is there.
			const paid = eventsOf(ctx, `${INS}.EventWithdrawRedemption`)
				.filter((a) => !requested?.id || json<Schedule>(a.schedule)?.id === requested.id)
				.map((a) => json<Coin>(a.redeem_coin))
				.filter((c): c is Coin => !!c?.denom)
			return {
				title: 'Redeem insurance',
				summary: [
					text('Redeem '),
					...(shares ? [coin(shares)] : [text('shares')]),
					text(' from the '),
					await fundMarket(pickStr(v, 'market_id', 'marketId'), ctx),
					text(' insurance fund'),
				],
				rows: rows(
					paid.length > 0 && row('Paid out', coins(paid)),
					!paid.length && !!requested?.claimable_redemption_time && row('Claimable from', isoDate(requested.claimable_redemption_time)),
					addressRow('Redeemer', str(v, 'sender')),
				),
			}
		},
	},
	[`${INS}.MsgCreateConsolidatedInsurancePool`]: {
		label: 'Create insurance pool',
		describe: async (v) => {
			const notice = pickStr(v, 'redemption_notice_period_seconds', 'redemptionNoticePeriodSeconds')
			const maxDraw = pickStr(v, 'max_draw_per_market', 'maxDrawPerMarket')
			return {
				title: 'Create insurance pool',
				summary: [text('Create the consolidated '), await tokenName(pickStr(v, 'deposit_denom', 'depositDenom')), text(' insurance pool')],
				rows: rows(
					!!maxDraw && row('Max draw per market', value(fmtDec(maxDraw), { title: maxDraw })),
					!!notice && row('Redemption notice', value(duration(notice))),
					addressRow('Authority', str(v, 'authority')),
				),
			}
		},
	},
	[`${INS}.MsgSetConsolidatedInsurancePoolPause`]: {
		label: (v) => (pick(v, 'paused') === true ? 'Pause insurance pool' : 'Resume insurance pool'),
		describe: async (v) => {
			const paused = pick(v, 'paused') === true
			return {
				title: paused ? 'Pause insurance pool' : 'Resume insurance pool',
				summary: [text(paused ? 'Pause the consolidated ' : 'Resume the consolidated '), await tokenName(pickStr(v, 'deposit_denom', 'depositDenom')), text(' insurance pool')],
				rows: rows(addressRow('Authority', str(v, 'authority'))),
			}
		},
	},
	[`${INS}.MsgUpdateConsolidatedInsurancePolicy`]: {
		label: 'Update insurance policy',
		describe: (v) => {
			const maxDraw = pickStr(v, 'max_draw', 'maxDraw')
			return {
				title: 'Update insurance policy',
				summary: [text('Set the insurance max draw of '), market(pickStr(v, 'market_id', 'marketId')), text(' to '), value(fmtDec(maxDraw), { title: maxDraw })],
				rows: rows(addressRow('Authority', str(v, 'authority'))),
			}
		},
	},
	[`${INS}.MsgUnderwriteConsolidatedInsurancePool`]: {
		label: 'Underwrite insurance pool',
		describe: (v) => {
			const deposit = pickCoin(v, 'deposit')
			const minShares = pickStr(v, 'min_shares_out', 'minSharesOut')
			return {
				title: 'Underwrite insurance pool',
				summary: [text('Underwrite '), ...(deposit ? [coin(deposit)] : []), text(' in the consolidated insurance pool')],
				rows: rows(!!minShares && row('Minimum shares', value(fmtDec(minShares), { title: minShares })), addressRow('Underwriter', str(v, 'sender'))),
			}
		},
	},
	[`${INS}.MsgRequestConsolidatedRedemption`]: {
		label: 'Redeem from insurance pool',
		describe: (v) => {
			const shares = pickCoin(v, 'shares')
			return {
				title: 'Redeem from insurance pool',
				summary: [text('Redeem '), ...(shares ? [coin(shares)] : [text('shares')]), text(' from the consolidated insurance pool')],
				rows: rows(addressRow('Redeemer', str(v, 'sender'))),
			}
		},
	},
	[`${INS}.MsgClaimVoucher`]: claimVoucher,
	[`${INS}.MsgUpdateParams`]: updateParams('insurance'),
}

// --- Permissions ---------------------------------------------------------------------------------------------------------

const PERM = 'injective.permissions.v1beta1'

/** The permissions module's actions: a role's permissions are a bit mask of them. */
const ACTIONS: [bit: number, enumName: string, words: string][] = [
	[1, 'MINT', 'mint'],
	[2, 'RECEIVE', 'receive'],
	[4, 'BURN', 'burn'],
	[8, 'SEND', 'send'],
	[16, 'SUPER_BURN', 'burn anyone’s'],
	[134217728, 'MODIFY_POLICY_MANAGERS', 'manage policies'],
	[268435456, 'MODIFY_CONTRACT_HOOK', 'set hooks'],
	[536870912, 'MODIFY_ROLE_PERMISSIONS', 'set role permissions'],
	[1073741824, 'MODIFY_ROLE_MANAGERS', 'set role managers'],
]

/** A permission mask in words: 'receive, send'; 'none' for 0. */
function permissionWords(mask: number): string {
	const words = ACTIONS.filter(([bit]) => (mask & bit) !== 0).map(([, , w]) => w)
	return words.length ? words.join(', ') : 'none'
}

/** One action (by enum name or number) in words: 'Mint', 'Burn'. */
function actionWords(a: unknown): string {
	const found = ACTIONS.find(([bit, name]) => a === name || Number(a) === bit)?.[2] ?? String(a).toLowerCase()
	return found.charAt(0).toUpperCase() + found.slice(1)
}

/** Items joined for a row, at most `max`, then 'and n more'. */
function joined(items: Part[][], max = 10): Part[] {
	const out: Part[] = []
	items.slice(0, max).forEach((p, i) => out.push(...(i ? [text(' · ')] : []), ...p))
	if (items.length > max) out.push(text(` and ${items.length - max} more`))
	return out
}

/** Roles and their permissions: 'EVERYONE (receive, send) · admin (mint, manage policies)'. */
const rolesRow = (roles: Value[]): DetailRow | undefined =>
	roles.length ? row('Roles', joined(roles.map((r) => [value(str(r, 'name')), text(` (${permissionWords(Number(pickStr(r, 'permissions')) || 0)})`)]))) : undefined

/** Addresses with the roles they get (or manage): 'inj1… (blacklist, minter)'. */
const holdersRow = (label: string, list: Value[], who: string): DetailRow | undefined =>
	list.length ? row(label, joined(list.map((h) => [address(str(h, who)), text(` (${strings(pickList(h, 'roles')).join(', ')})`)]))) : undefined

/** Policies switched off or sealed for good: 'Mint disabled · Burn sealed'. */
const policiesRow = (list: Value[]): DetailRow | undefined =>
	list.length
		? row(
				'Policies',
				joined(
					list.map((p) => {
						const state = [pick(p, 'is_disabled', 'isDisabled') === true ? 'disabled' : 'enabled', pick(p, 'is_sealed', 'isSealed') === true && 'sealed']
						return [text(`${actionWords(pick(p, 'action'))} ${state.filter(Boolean).join(', ')}`)]
					}),
				),
			)
		: undefined

/** Who may switch policies: 'inj1… (mint: disable, seal)'. */
const policyManagersRow = (list: Value[]): DetailRow | undefined =>
	list.length
		? row(
				'Policy managers',
				joined(
					list.map((c) => {
						const can = [pick(c, 'can_disable', 'canDisable') === true && 'disable', pick(c, 'can_seal', 'canSeal') === true && 'seal'].filter(Boolean)
						return [address(str(c, 'manager')), text(` (${actionWords(pick(c, 'action')).toLowerCase()}: ${can.join(', ') || 'nothing'})`)]
					}),
				),
			)
		: undefined

/** A contract hook: a plain address in a namespace, { new_value } in an update ('' clears it). */
function hookRow(label: string, hook: unknown): DetailRow | undefined {
	const a = typeof hook === 'string' ? hook : hook && typeof hook === 'object' ? pickStr(hook as Value, 'new_value', 'newValue') : undefined
	if (a === undefined) return
	if (!a) return typeof hook === 'object' ? row(label, text('Removed')) : undefined
	return row(label, address(a))
}

/** What a namespace (or its update) sets, as rows. */
function namespaceRows(n: Value | undefined): DetailRow[] {
	return rows(
		rolesRow(objects(pickList(n, 'role_permissions', 'rolePermissions'))),
		holdersRow('Role holders', objects(pickList(n, 'actor_roles', 'actorRoles')), 'actor'),
		holdersRow('Role managers', objects(pickList(n, 'role_managers', 'roleManagers')), 'manager'),
		policiesRow(objects(pickList(n, 'policy_statuses', 'policyStatuses'))),
		policyManagersRow(objects(pickList(n, 'policy_manager_capabilities', 'policyManagerCapabilities'))),
		hookRow('EVM hook', pick(n, 'evm_hook', 'evmHook')),
		hookRow('EVM post hook', pick(n, 'evm_post_hook', 'evmPostHook')),
		hookRow('Wasm hook', pick(n, 'wasm_hook', 'wasmHook')),
	)
}

const permissions: SpecMap = {
	[`${PERM}.MsgCreateNamespace`]: {
		label: 'Create token permissions',
		describe: async (v) => {
			const n = obj(v, 'namespace')
			return {
				title: 'Create token permissions',
				summary: [text('Set up permissions for '), await tokenName(str(n, 'denom'))],
				rows: [...namespaceRows(n), ...rows(addressRow('Creator', str(v, 'sender')))],
			}
		},
	},
	[`${PERM}.MsgUpdateNamespace`]: {
		label: 'Update token permissions',
		describe: async (v) => ({
			title: 'Update token permissions',
			summary: [text('Update the permissions of '), await tokenName(str(v, 'denom'))],
			rows: [...namespaceRows(v), ...rows(addressRow('Updated by', str(v, 'sender')))],
		}),
	},
	[`${PERM}.MsgUpdateActorRoles`]: {
		label: 'Update token roles',
		describe: async (v) => {
			const token = await tokenName(str(v, 'denom'))
			const add = objects(pickList(v, 'role_actors_to_add', 'roleActorsToAdd'))
			const revoke = objects(pickList(v, 'role_actors_to_revoke', 'roleActorsToRevoke'))
			const actors = (r: Value) => strings(pickList(r, 'actors')).filter(Boolean)
			const roleRows = (list: Value[], verb: string) =>
				list.flatMap((r) => (actors(r).length ? [row(`${verb} ${str(r, 'role')}`, joined(actors(r).map((a) => [address(a)])))] : []))
			// One address given (or stripped of) one role reads as a sentence; anything else as rows.
			const single = add.length + revoke.length === 1 && actors((add[0] ?? revoke[0])!).length === 1
			let summary: Part[] = [text('Update the roles of '), token]
			if (single && add.length) summary = [text('Give '), address(actors(add[0])[0]), text(' the '), value(str(add[0], 'role')), text(' role of '), token]
			if (single && revoke.length) summary = [text('Remove '), address(actors(revoke[0])[0]), text(' from the '), value(str(revoke[0], 'role')), text(' role of '), token]
			return {
				title: 'Update token roles',
				summary,
				rows: [...(single ? [] : [...roleRows(add, 'Add to'), ...roleRows(revoke, 'Remove from')]), ...rows(addressRow('Updated by', str(v, 'sender')))],
			}
		},
	},
	[`${PERM}.MsgClaimVoucher`]: claimVoucher,
	[`${PERM}.MsgUpdateParams`]: updateParams('permissions'),
}

// --- ERC-20 pairs ---------------------------------------------------------------------------------------------------------

const ERC20 = 'injective.erc20.v1beta1'

const erc20: SpecMap = {
	[`${ERC20}.MsgCreateTokenPair`]: {
		label: 'Link ERC-20',
		describe: async (v, ctx) => {
			const pair = obj(v, 'token_pair') ?? obj(v, 'tokenPair')
			// An empty ERC-20 address deploys a new ERC-20 for the bank denom: the event says where.
			const created = json<string>(eventsOf(ctx, `${ERC20}.EventCreateTokenPair`)[0]?.erc20_address)
			const erc = pickStr(pair, 'erc20_address', 'erc20Address') || created || ''
			const denom = pickStr(pair, 'bank_denom', 'bankDenom') || (erc ? `erc20:${erc}` : '')
			return {
				title: 'Link ERC-20',
				summary: [text('Link '), await tokenName(denom), ...(erc ? [text(' to ERC-20 '), address(erc)] : [text(' to a new ERC-20')])],
				rows: rows(!!denom && row('Denom', value(denom, { mono: true })), addressRow('Linked by', str(v, 'sender'))),
			}
		},
	},
	[`${ERC20}.MsgDeleteTokenPair`]: {
		label: 'Unlink ERC-20',
		describe: async (v) => ({
			title: 'Unlink ERC-20',
			summary: [text('Unlink '), await tokenName(pickStr(v, 'bank_denom', 'bankDenom')), text(' from its ERC-20')],
			rows: rows(addressRow('Authority', str(v, 'sender'))),
		}),
	},
	[`${ERC20}.MsgUpdateParams`]: updateParams('ERC-20'),
}

// --- Tx fees ----------------------------------------------------------------------------------------------------------------

const txfees: SpecMap = {
	'injective.txfees.v1beta1.MsgUpdateParams': updateParams('tx fee'),
}

export const specs: SpecMap = { ...tokenfactory, ...auction, ...insurance, ...permissions, ...erc20, ...txfees, ...oracle, ...evm }
