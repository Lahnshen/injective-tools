// The rarely used Cosmos base modules: vesting accounts, chain upgrades (usually inside a governance proposal), crisis,
// circuit breaker, consensus, NFT, auth, mint and evidence. Most never ran on mainnet: simple, honest sentences.
import { blockPath } from '../links'
import { fromAny } from './registry'
import { actionOf, date, dateAfter, int, joined, json, objs, paramsSpec, strs, typeLabel } from './cosmos-util'
import { address, asCoin, asCoins, coin, coins, code, fmtDec, link, row, rows, str, text, value } from './parts'
import type { Description, Part, SpecMap, Value } from './types'

/** Whole seconds as a bigint ('' and junk → undefined). */
const bigSeconds = (x: unknown): bigint | undefined => (typeof x === 'number' || (typeof x === 'string' && /^\d+$/.test(x)) ? BigInt(x) : undefined)

/** A vesting account's coins added up per denom (periodic vesting lists them period by period). */
function totals(periods: Value[]): { denom: string; amount: string }[] {
	const sum = new Map<string, bigint>()
	for (const p of periods) for (const c of asCoins(p.amount)) sum.set(c.denom, (sum.get(c.denom) ?? 0n) + BigInt(c.amount))
	return [...sum].map(([denom, amount]) => ({ denom, amount: String(amount) }))
}

/** The block an upgrade runs at, linked. */
const block = (height: string): Part => link(blockPath(height), fmtDec(height))

/** A plan's info: JSON (binaries per platform) as code, a URL as a link, other text as is. */
function infoPart(info: string, name: string): Part | undefined {
	if (!info || info === name) return
	if (/^https?:\/\//.test(info)) return link(info, info)
	try {
		return json(JSON.parse(info))
	} catch {
		return code(info)
	}
}

/** Circuit breaker permission levels. */
const LEVELS: Record<string, string> = {
	LEVEL_NONE_UNSPECIFIED: 'None',
	LEVEL_SOME_MSGS: 'Some messages',
	LEVEL_ALL_MSGS: 'All messages',
	LEVEL_SUPER_ADMIN: 'Super admin',
}

/** 'Pause send', 'Pause 3 message types', 'Pause all messages'. */
const circuitSummary = (verb: string, urls: string[]): Part[] =>
	urls.length === 1 ? [text(`${verb} `), value(actionOf(urls[0]))] : [text(urls.length ? `${verb} ${urls.length} message types` : `${verb} all messages`)]

const messageList = (urls: string[]): Part[] => joined(urls.map((u) => [value(typeLabel(u), { title: u })]), ', ')

export const otherSpecs: SpecMap = {
	// --- Vesting ---------------------------------------------------------------------------------------------------
	'cosmos.vesting.v1beta1.MsgCreateVestingAccount': {
		label: 'Create vesting account',
		describe: (v) => ({
			title: 'Create vesting account',
			summary: [text('Vest '), ...coins(asCoins(v.amount)), text(' for '), address(str(v, 'to_address'))],
			rows: rows(
				row('From', address(str(v, 'from_address'))),
				row('Fully vested', date(int(v, 'end_time'))),
				row('Unlocks', value(v.delayed === true ? 'All at the end' : 'Gradually until the end')),
			),
		}),
	},
	'cosmos.vesting.v1beta1.MsgCreatePermanentLockedAccount': {
		label: 'Create locked account',
		describe: (v) => ({
			title: 'Create locked account',
			summary: [text('Lock '), ...coins(asCoins(v.amount)), text(' for good in '), address(str(v, 'to_address'))],
			rows: rows(row('From', address(str(v, 'from_address')))),
		}),
	},
	'cosmos.vesting.v1beta1.MsgCreatePeriodicVestingAccount': {
		label: 'Create vesting account',
		describe: (v) => {
			const periods = objs(v, 'vesting_periods')
			const start = bigSeconds(v.start_time)
			// Each period's length counts from the end of the one before.
			let elapsed = 0n
			const items: Description[] = periods.map((p) => {
				elapsed += bigSeconds(p.length) ?? 0n
				const when = start !== undefined ? dateAfter(start, elapsed) : undefined
				return { title: 'Unlock', summary: [text('Unlock '), ...coins(asCoins(p.amount)), ...(when ? [text(' on '), when] : [])] }
			})
			return {
				title: 'Create vesting account',
				summary: [text('Vest '), ...coins(totals(periods)), text(' for '), address(str(v, 'to_address')), text(` in ${periods.length} period${periods.length === 1 ? '' : 's'}`)],
				rows: rows(row('From', address(str(v, 'from_address'))), row('Starts', start !== undefined && date(String(start)))),
				groups: items.length ? [{ label: 'Periods', items }] : undefined,
			}
		},
	},

	// --- Upgrade (run by governance) ----------------------------------------------------------------------------------
	'cosmos.upgrade.v1beta1.MsgSoftwareUpgrade': {
		label: 'Upgrade chain',
		describe: (v) => {
			const plan = v.plan && typeof v.plan === 'object' ? (v.plan as Value) : {}
			const name = str(plan, 'name')
			const height = int(plan, 'height')
			const at = height && height !== '0' ? [text(' at block '), block(height)] : date(plan.time) ? [text(' on '), date(plan.time)!] : []
			return {
				title: 'Upgrade chain',
				summary: [text('Upgrade the chain'), ...(name ? [text(' to '), value(name)] : []), ...at],
				rows: rows(row('Authority', address(str(v, 'authority'))), row('Info', infoPart(str(plan, 'info'), name))),
			}
		},
	},
	'cosmos.upgrade.v1beta1.MsgCancelUpgrade': {
		label: 'Cancel upgrade',
		describe: (v) => ({ title: 'Cancel upgrade', summary: [text('Cancel the planned chain upgrade')], rows: rows(row('Authority', address(str(v, 'authority')))) }),
	},

	// --- Crisis ---------------------------------------------------------------------------------------------------------
	'cosmos.crisis.v1beta1.MsgVerifyInvariant': {
		label: 'Verify invariant',
		describe: (v) => ({
			title: 'Verify invariant',
			summary: [text('Check the '), value(`${str(v, 'invariant_module_name')}/${str(v, 'invariant_route')}`, { mono: true }), text(' invariant')],
			rows: rows(row('By', address(str(v, 'sender')))),
		}),
	},
	'cosmos.crisis.v1beta1.MsgUpdateParams': {
		label: 'Update crisis params',
		describe: (v) => {
			const fee = asCoin(v.constant_fee)
			return {
				title: 'Update crisis params',
				summary: fee ? [text('Set the invariant check fee to '), coin(fee)] : [],
				rows: rows(row('Authority', address(str(v, 'authority')))),
			}
		},
	},

	// --- Circuit breaker ------------------------------------------------------------------------------------------------
	'cosmos.circuit.v1.MsgAuthorizeCircuitBreaker': {
		label: 'Authorize circuit breaker',
		describe: (v) => {
			const permissions = v.permissions && typeof v.permissions === 'object' ? (v.permissions as Value) : {}
			const level = String(permissions.level ?? '')
			return {
				title: 'Authorize circuit breaker',
				summary: [text('Let '), address(str(v, 'grantee')), text(' pause messages')],
				rows: rows(
					row('Granter', address(str(v, 'granter'))),
					row('Level', !!level && value(LEVELS[level] ?? level)),
					row('Messages', messageList(strs(permissions, 'limit_type_urls'))),
				),
			}
		},
	},
	'cosmos.circuit.v1.MsgTripCircuitBreaker': {
		label: 'Pause messages',
		describe: (v) => {
			const urls = strs(v, 'msg_type_urls')
			return { title: 'Pause messages', summary: circuitSummary('Pause', urls), rows: rows(row('By', address(str(v, 'authority'))), urls.length > 1 && row('Messages', messageList(urls))) }
		},
	},
	'cosmos.circuit.v1.MsgResetCircuitBreaker': {
		label: 'Resume messages',
		describe: (v) => {
			const urls = strs(v, 'msg_type_urls')
			return { title: 'Resume messages', summary: circuitSummary('Resume', urls), rows: rows(row('By', address(str(v, 'authority'))), urls.length > 1 && row('Messages', messageList(urls))) }
		},
	},

	// --- NFT ---------------------------------------------------------------------------------------------------------------
	'cosmos.nft.v1beta1.MsgSend': {
		label: 'Send NFT',
		describe: (v) => ({
			title: 'Send NFT',
			summary: [text('Send NFT '), value(str(v, 'id'), { mono: true }), text(' of '), value(str(v, 'class_id'), { mono: true }), text(' to '), address(str(v, 'receiver'))],
			rows: rows(row('From', address(str(v, 'sender')))),
		}),
	},

	// --- Evidence --------------------------------------------------------------------------------------------------------
	'cosmos.evidence.v1beta1.MsgSubmitEvidence': {
		label: 'Submit evidence',
		describe: (v) => {
			const evidence = fromAny(v.evidence)
			// Equivocation is the one evidence type: a validator signed two blocks at one height.
			const equivocation = evidence?.type.endsWith('.Equivocation') ? evidence.value : undefined
			const height = int(equivocation, 'height')
			return {
				title: 'Submit evidence',
				summary: equivocation
					? [text('Report double signing by '), value(str(equivocation, 'consensus_address'), { mono: true }), ...(height ? [text(' at block '), block(height)] : [])]
					: [text('Report validator misbehavior')],
				rows: rows(
					row('Submitter', address(str(v, 'submitter'))),
					row('Time', equivocation && date(equivocation.time)),
					row('Evidence', !equivocation && evidence && json(evidence.value)),
				),
			}
		},
	},

	// --- Module params (governance) ----------------------------------------------------------------------------------------
	'cosmos.auth.v1beta1.MsgUpdateParams': paramsSpec('auth'),
	'cosmos.mint.v1beta1.MsgUpdateParams': paramsSpec('mint'),
	'cosmos.consensus.v1.MsgUpdateParams': paramsSpec('consensus'),
}
