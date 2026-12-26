// CosmWasm (cosmwasm.wasm.v1) and Injective's wasmx (injective.wasmx.v1) messages in words. Contract calls, the most
// varied messages on the chain, are read in wasm-exec.ts; this file covers the code and contract lifecycle (upload,
// instantiate, migrate, admins), governance's wasm messages and wasmx's per-block contract registry.
import type { ExplorerEvent } from '../api'
import { address, asCoins, code, coins, fmtDec, list, obj, row, rows, str, text, value } from './parts'
import type { DetailRow, MsgSpec, Part, SpecMap, Value } from './types'
import { attr, fromBase64, humanizeKey, isStr, ownEvents, parseJson, prettyJson, wasmEvents } from './wasm-call'
import { callLabel, describeCall } from './wasm-exec'

const W = 'cosmwasm.wasm.v1.'
const X = 'injective.wasmx.v1.'

/** A code id as people write it: '#2089'. */
const codeId = (id: unknown): Part => value(`#${String(id)}`)

/** An init/migrate/sudo message (an object, or JSON text from an event) as a code row; left out when empty. */
function messageRow(label: string, msg: unknown): DetailRow | false {
	const parsed = typeof msg === 'string' ? (parseJson(msg) ?? msg) : msg
	if (parsed == null || (typeof parsed === 'object' && Object.keys(parsed).length === 0) || parsed === '') return false
	return row(label, code(typeof parsed === 'string' ? parsed : prettyJson(parsed)))
}

/** Addresses joined for a row: 'inj1…, inj1…'. */
const addressList = (list_: unknown[]): Part[] =>
	list_.filter(isStr).flatMap((a, i) => (i > 0 ? [text(', '), address(a)] : [address(a)]))

/** An AccessConfig ({ permission, addresses }) as who it allows. */
function access(cfg: Value | undefined): Part[] {
	if (!cfg) return []
	const permission = str(cfg, 'permission')
	if (/everybody/i.test(permission)) return [value('Everybody')]
	if (/nobody/i.test(permission)) return [value('Nobody')]
	const addrs = [...list(cfg, 'addresses'), str(cfg, 'address')].filter(isStr)
	return addrs.length ? addressList(addrs) : permission ? [value(humanizeKey(permission))] : []
}

/** Wasm bytecode's size from its base64: '312.4 KB' (uploads are usually gzipped). */
function codeSize(b64: string): Part | undefined {
	if (!b64) return
	const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)
	return value(bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`, { title: `${bytes} bytes` })
}

/** An Instantiate2 salt: its text when it is printable (most are), else the base64 as sent. */
function saltPart(b64: string): Part {
	const decoded = fromBase64(b64)
	return decoded && /^[\x20-\x7e]+$/.test(decoded) ? value(decoded, { mono: true, title: b64 }) : value(b64, { mono: true })
}

/** The first event of a type. */
const eventOf = (events: ExplorerEvent[], type: string) => events.find((e) => e.type === type)

/** The contract an instantiation created: the first instantiate event of that code (sub-contracts come after it). */
function instantiated(events: ExplorerEvent[], code_id: string): string {
	const e = events.find((x) => x.type === 'instantiate' && (!code_id || attr(x, 'code_id') === code_id)) ?? eventOf(events, 'instantiate')
	return e ? attr(e, '_contract_address') : ''
}

/** A migration's contract version change, when the contract reports one ('1.1.2 → 1.1.4'). */
function versionChange(events: ExplorerEvent[], contract: string): Part[] {
	for (const e of wasmEvents(events, contract)) {
		const from = attr(e, 'old_contract_version') || attr(e, 'previous_contract_version')
		const to = attr(e, 'new_contract_version')
		if (from && to) {
			const name = attr(e, 'new_contract_name')
			return [value(`${from} → ${to}`), ...(name ? [text(` (${name})`)] : [])]
		}
	}
	return []
}

// --- Instantiate ----------------------------------------------------------------------------------------------------------

const instantiate: MsgSpec = {
	label: 'Create contract',
	describe: (v, ctx) => {
		const id = str(v, 'code_id')
		const label = str(v, 'label')
		const created = instantiated(ownEvents(v, ctx), id)
		const funds = asCoins(v.funds)
		const salt = str(v, 'salt')
		return {
			title: 'Create contract',
			summary: [text('Create contract '), ...(label ? [value(label), text(' ')] : []), text('from code '), codeId(id)],
			rows: rows(
				!!created && row('Address', address(created)),
				row('Admin', str(v, 'admin') ? address(str(v, 'admin')) : value('None')),
				funds.length > 0 && row('Funds', coins(funds)),
				messageRow('Init message', v.msg),
				!!salt && row('Salt', saltPart(salt)),
			),
		}
	},
}

// --- Code ------------------------------------------------------------------------------------------------------------------

const storeCode: MsgSpec = {
	label: 'Upload code',
	describe: (v, ctx) => {
		const stored = eventOf(ownEvents(v, ctx), 'store_code')
		const id = stored ? attr(stored, 'code_id') : ''
		return {
			title: 'Upload contract code',
			summary: id ? [text('Upload contract code as code '), codeId(id)] : [text('Upload contract code')],
			rows: rows(
				!!stored && row('Checksum', value(attr(stored, 'code_checksum'), { mono: true })),
				row('Size', codeSize(str(v, 'wasm_byte_code'))),
				row('Who can instantiate', access(obj(v, 'instantiate_permission'))),
			),
		}
	},
}

const pinCodes = (pin: boolean): MsgSpec => ({
	label: pin ? 'Pin codes' : 'Unpin codes',
	describe: (v) => {
		const ids = list(v, 'code_ids')
		return {
			title: pin ? 'Pin codes' : 'Unpin codes',
			summary: [text(pin ? 'Pin code ' : 'Unpin code '), ...ids.flatMap((id, i) => [...(i > 0 ? [text(', ')] : []), codeId(id)]), text(pin ? ' in the node cache' : ' from the node cache')],
		}
	},
})

const updateInstantiateConfig: MsgSpec = {
	label: 'Set instantiate access',
	describe: (v) => ({
		title: 'Set instantiate access',
		summary: [text('Set who can instantiate code '), codeId(str(v, 'code_id'))],
		rows: rows(row('Allowed', access(obj(v, 'new_instantiate_permission')))),
	}),
}

const codeUploaders = (add: boolean): MsgSpec => ({
	label: add ? 'Allow code uploaders' : 'Remove code uploaders',
	describe: (v) => {
		const addrs = list(v, 'addresses').filter(isStr)
		const n = `${addrs.length} ${addrs.length === 1 ? 'address' : 'addresses'}`
		return {
			title: add ? 'Allow code uploaders' : 'Remove code uploaders',
			summary: [text(add ? `Allow ${n} to upload contract code` : `Stop ${n} from uploading contract code`)],
			rows: rows(row('Addresses', addressList(addrs))),
		}
	},
})

// --- Contracts ---------------------------------------------------------------------------------------------------------------

const migrate: MsgSpec = {
	label: 'Migrate contract',
	describe: (v, ctx) => {
		const contract = str(v, 'contract')
		return {
			title: 'Migrate contract',
			summary: [text('Migrate '), address(contract), text(' to code '), codeId(str(v, 'code_id'))],
			rows: rows(row('Version', versionChange(ownEvents(v, ctx), contract)), messageRow('Message', v.msg)),
		}
	},
}

const storeAndInstantiate: MsgSpec = {
	label: 'Upload and create contract',
	describe: (v, ctx) => {
		const events = ownEvents(v, ctx)
		const stored = eventOf(events, 'store_code')
		const label = str(v, 'label')
		const created = instantiated(events, stored ? attr(stored, 'code_id') : '')
		const funds = asCoins(v.funds)
		return {
			title: 'Upload and create contract',
			summary: [text('Upload code and create contract'), ...(label ? [text(' '), value(label)] : [])],
			rows: rows(
				!!created && row('Address', address(created)),
				!!stored && row('Code', codeId(attr(stored, 'code_id'))),
				row('Admin', str(v, 'admin') ? address(str(v, 'admin')) : value('None')),
				funds.length > 0 && row('Funds', coins(funds)),
				row('Size', codeSize(str(v, 'wasm_byte_code'))),
				messageRow('Init message', v.msg),
			),
		}
	},
}

const storeAndMigrate: MsgSpec = {
	label: 'Upload and migrate',
	describe: (v, ctx) => {
		const events = ownEvents(v, ctx)
		const stored = eventOf(events, 'store_code')
		const contract = str(v, 'contract')
		return {
			title: 'Upload and migrate',
			summary: [text('Upload code and migrate '), address(contract), text(' to it')],
			rows: rows(
				!!stored && row('Code', codeId(attr(stored, 'code_id'))),
				row('Version', versionChange(events, contract)),
				row('Size', codeSize(str(v, 'wasm_byte_code'))),
				messageRow('Message', v.msg),
			),
		}
	},
}

const updateAdmin: MsgSpec = {
	label: 'Change admin',
	describe: (v) => ({
		title: 'Change admin',
		summary: [text('Make '), address(str(v, 'new_admin')), text(' the admin of '), address(str(v, 'contract'))],
	}),
}

const clearAdmin: MsgSpec = {
	label: 'Remove admin',
	describe: (v) => ({ title: 'Remove admin', summary: [text('Remove the admin of '), address(str(v, 'contract'))] }),
}

const updateLabel: MsgSpec = {
	label: 'Rename contract',
	describe: (v) => ({ title: 'Rename contract', summary: [text('Rename '), address(str(v, 'contract')), text(' to '), value(str(v, 'new_label'))] }),
}

const sudo: MsgSpec = {
	label: 'Sudo contract',
	describe: (v) => {
		const msg = v.msg && typeof v.msg === 'object' ? (v.msg as Value) : (parseJson(String(v.msg ?? '')) as Value | undefined)
		const keys = msg ? Object.keys(msg) : []
		return {
			title: 'Sudo contract',
			summary: [
				text('Call '),
				...(keys.length === 1 ? [value(humanizeKey(keys[0]).toLowerCase(), { title: keys[0] }), text(' on ')] : []),
				address(str(v, 'contract')),
				text(' with governance rights'),
			],
			rows: rows(messageRow('Message', v.msg)),
		}
	},
}

const updateParams = (module: string): MsgSpec => ({
	label: `Update ${module} params`,
	describe: (v) => ({ title: `Update ${module} params`, summary: [text(`Update the ${module} module parameters`)], rows: rows(messageRow('Parameters', v.params)) }),
})

// --- IBC (contracts' own channels) ----------------------------------------------------------------------------------------

const ibcSend: MsgSpec = {
	label: 'Send IBC packet',
	describe: (v) => {
		const data = str(v, 'data')
		const decoded = data ? fromBase64(data) : undefined
		return {
			title: 'Send IBC packet',
			summary: [text('Send a packet on '), value(str(v, 'channel'), { mono: true })],
			rows: rows(!!data && row('Data', code(decoded ?? data))),
		}
	},
}

const ibcClose: MsgSpec = {
	label: 'Close IBC channel',
	describe: (v) => ({ title: 'Close IBC channel', summary: [text('Close '), value(str(v, 'channel'), { mono: true })] }),
}

// --- wasmx: contracts the chain runs every block -----------------------------------------------------------------------------

const registerContract: MsgSpec = {
	label: 'Register contract',
	describe: (v) => {
		const r = obj(v, 'contract_registration_request') ?? {}
		const flag = (key: string) => (typeof r[key] === 'boolean' ? value(r[key] ? 'Yes' : 'No') : undefined)
		return {
			title: 'Register contract',
			summary: [text('Register '), address(str(r, 'contract_address')), text(' to run every block')],
			rows: rows(
				!!str(r, 'code_id') && row('Code', codeId(str(r, 'code_id'))),
				!!str(r, 'gas_limit') && row('Gas limit', value(fmtDec(str(r, 'gas_limit')))),
				!!str(r, 'gas_price') && row('Gas price', value(fmtDec(str(r, 'gas_price')))),
				!!str(r, 'funding_mode') && row('Gas paid by', value(humanizeKey(str(r, 'funding_mode').replace(/([a-z])([A-Z])/g, '$1_$2')))),
				!!str(r, 'granter_address') && row('Granter', address(str(r, 'granter_address'))),
				!!str(r, 'admin_address') && row('Admin', address(str(r, 'admin_address'))),
				row('Pinned', flag('should_pin_contract')),
				row('Migration allowed', flag('is_migration_allowed')),
			),
		}
	},
}

const toggleContract = (on: boolean): MsgSpec => ({
	label: on ? 'Activate contract' : 'Deactivate contract',
	describe: (v) => ({
		title: on ? 'Activate contract' : 'Deactivate contract',
		summary: [text(on ? 'Start running ' : 'Stop running '), address(str(v, 'contract_address')), text(' every block')],
	}),
})

const updateContract: MsgSpec = {
	label: 'Update contract',
	describe: (v) => ({
		title: 'Update contract',
		summary: [text('Update the registration of '), address(str(v, 'contract_address'))],
		rows: rows(
			!!str(v, 'gas_limit') && row('Gas limit', value(fmtDec(str(v, 'gas_limit')))),
			!!str(v, 'gas_price') && row('Gas price', value(fmtDec(str(v, 'gas_price')))),
			!!str(v, 'admin_address') && row('Admin', address(str(v, 'admin_address'))),
		),
	}),
}

// --- Contract calls ----------------------------------------------------------------------------------------------------------

const execute: MsgSpec = { label: callLabel, describe: describeCall }

export const specs: SpecMap = {
	[`${W}MsgExecuteContract`]: execute,
	[`${X}MsgExecuteContractCompat`]: execute,
	[`${W}MsgInstantiateContract`]: instantiate,
	[`${W}MsgInstantiateContract2`]: instantiate,
	[`${W}MsgStoreCode`]: storeCode,
	[`${W}MsgMigrateContract`]: migrate,
	[`${W}MsgUpdateAdmin`]: updateAdmin,
	[`${W}MsgClearAdmin`]: clearAdmin,
	[`${W}MsgUpdateContractLabel`]: updateLabel,
	[`${W}MsgUpdateInstantiateConfig`]: updateInstantiateConfig,
	[`${W}MsgSudoContract`]: sudo,
	[`${W}MsgPinCodes`]: pinCodes(true),
	[`${W}MsgUnpinCodes`]: pinCodes(false),
	[`${W}MsgStoreAndInstantiateContract`]: storeAndInstantiate,
	[`${W}MsgStoreAndMigrateContract`]: storeAndMigrate,
	[`${W}MsgAddCodeUploadParamsAddresses`]: codeUploaders(true),
	[`${W}MsgRemoveCodeUploadParamsAddresses`]: codeUploaders(false),
	[`${W}MsgUpdateParams`]: updateParams('wasm'),
	[`${W}MsgIBCSend`]: ibcSend,
	[`${W}MsgIBCCloseChannel`]: ibcClose,
	[`${X}MsgRegisterContract`]: registerContract,
	[`${X}MsgActivateContract`]: toggleContract(true),
	[`${X}MsgDeactivateContract`]: toggleContract(false),
	[`${X}MsgUpdateContract`]: updateContract,
	[`${X}MsgUpdateParams`]: updateParams('wasmx'),
}
