// Smart contract proposals in words: code uploaded, contracts created, migrated, pinned, called by governance, and who
// may upload code at all.
import { arr, isObj, obj, objs, str, strs, type Value } from './fields'
import { accountFact, emptyPart, type Ctx, type Msg, type Part, type Phrase, tensed, unchanged, type Word } from './say'
import { addr, clean, list, num, plural } from './words'

export const CONTRACT_TYPES = new Set([
	'MsgStoreCode',
	'StoreCodeProposal',
	'BatchStoreCodeProposal',
	'MsgInstantiateContract',
	'MsgInstantiateContract2',
	'InstantiateContractProposal',
	'StoreAndInstantiateContractProposal',
	'MsgStoreAndInstantiateContract',
	'MsgPinCodes',
	'PinCodesProposal',
	'MsgUnpinCodes',
	'UnpinCodesProposal',
	'MsgSudoContract',
	'SudoContractProposal',
	'MsgStoreAndMigrateContract',
	'MsgMigrateContract',
	'MigrateContractProposal',
	'MsgExecuteContract',
	'ExecuteContractProposal',
	'MsgUpdateAdmin',
	'UpdateAdminProposal',
	'MsgClearAdmin',
	'ClearAdminProposal',
	'ContractRegistrationRequestProposal',
	'BatchContractRegistrationRequestProposal',
	'BatchContractDeregistrationProposal',
])
export const ACCESS_TYPES = new Set(['MsgAddCodeUploadParamsAddresses', 'MsgRemoveCodeUploadParamsAddresses', 'MsgUpdateInstantiateConfig', 'UpdateInstantiateConfigProposal'])

/** The size of base64 code: "186 KB". The fetch script keeps only "<123456 chars>" of it. */
function codeSize(code: string): string | undefined {
	const chars = /^<(\d+) chars>$/.exec(code)?.[1]
	const length = chars ? Number(chars) : code.length
	if (!length) return
	return `${num(Math.round((length * 3) / 4 / 1024))} KB`
}

/** Who may create contracts from uploaded code. */
async function whoMay(ctx: Ctx, permission: Value): Promise<string | undefined> {
	const p = str(permission, 'permission')
	const addresses = [...strs(permission, 'addresses'), ...(str(permission, 'address') ? [str(permission, 'address')] : [])]
	if (p === 'Everybody') return 'Anyone'
	if (p === 'Nobody') return 'Nobody'
	if ((p === 'AnyOfAddresses' || p === 'OnlyAddress') && addresses.length) {
		const names = await Promise.all(addresses.map((a) => nameOf(ctx, a)))
		return addresses.length <= 3 ? list(names) : plural(addresses.length, 'address', 'addresses')
	}
}

async function nameOf(ctx: Ctx, address: string): Promise<string> {
	const name = await ctx.env.addressName(address).catch(() => undefined)
	return name ? clean(name, 40) : addr(address)
}

/** A contract by its label ("Hydro vault"), else cut short. */
const contractName = nameOf

type One = { phrase: Phrase; meaning: string[]; facts: Part['facts']; words: Word[]; complete?: boolean; careful?: string }

async function one(ctx: Ctx, msg: Msg): Promise<One> {
	const v = msg.value
	const n = msg.name
	if (n === 'MsgStoreCode' || n === 'StoreCodeProposal') {
		const facts: Part['facts'] = []
		const size = codeSize(str(v, 'wasm_byte_code'))
		if (size) facts.push({ label: 'Code size', value: size })
		const who = await whoMay(ctx, obj(v, 'instantiate_permission'))
		if (who) facts.push({ label: 'Who can create contracts from it', value: who })
		const source = clean(str(v, 'source'), 120)
		if (source) facts.push({ label: 'Source', value: source })
		return {
			phrase: { verb: ['Uploads', 'Uploaded'], rest: 'new smart contract code' },
			meaning: ['Uploading code doesn’t run it: contracts are created from it later, and only they can hold or move funds.'],
			facts,
			words: ['contractCode'],
		}
	}
	if (n === 'BatchStoreCodeProposal') {
		const codes = objs(v, 'proposals')
		return {
			phrase: { verb: ['Uploads', 'Uploaded'], rest: codes.length === 1 ? 'new smart contract code' : `${plural(codes.length, 'piece')} of smart contract code` },
			meaning: ['Uploading code doesn’t run it: contracts are created from it later, and only they can hold or move funds.'],
			facts: codes.flatMap((c, i) => {
				const size = codeSize(str(c, 'wasm_byte_code'))
				return size ? [{ label: `Code ${i + 1}`, value: size }] : []
			}),
			words: ['contractCode'],
		}
	}
	if (n.startsWith('MsgInstantiateContract') || n === 'InstantiateContractProposal' || n.includes('StoreAndInstantiate')) {
		const label = clean(str(v, 'label'), 50)
		const facts: Part['facts'] = []
		if (str(v, 'code_id')) facts.push({ label: 'From code', value: `#${str(v, 'code_id')}` })
		if (str(v, 'admin')) facts.push(accountFact('Admin', await nameOf(ctx, str(v, 'admin')), str(v, 'admin')))
		const funds = arr(v, 'funds').length
		return {
			phrase: { verb: ['Creates', 'Created'], rest: label ? `a smart contract named “${label}”` : 'a smart contract' },
			meaning: [
				str(v, 'admin') ? 'Its admin can later change the contract’s code.' : 'Nobody can change the contract’s code afterwards.',
				...(funds ? ['It sends funds to the new contract.'] : []),
			],
			facts,
			words: ['contractCode'],
		}
	}
	if (n === 'MsgPinCodes' || n === 'PinCodesProposal' || n === 'MsgUnpinCodes' || n === 'UnpinCodesProposal') {
		const ids = arr(v, 'code_ids').map(String)
		const pin = n.includes('Pin') && !n.includes('Unpin')
		return {
			phrase: pin
				? { verb: ['Keeps', 'Kept', 'kept'], rest: `${plural(ids.length, 'contract code')} loaded in memory, so it costs less gas to run` }
				: { verb: ['Stops', 'Stopped'], rest: `keeping ${plural(ids.length, 'contract code')} loaded in memory` },
			meaning: [
				tensed(ctx.stage, `Contracts made from this code cost ${pin ? 'less' : 'more'} gas to use.`, `Contracts made from this code cost ${pin ? 'less' : 'more'} gas to use from then on.`, `Contracts made from this code would have cost ${pin ? 'less' : 'more'} gas to use.`),
				unchanged(ctx.stage, 'for anyone else'),
			],
			facts: [{ label: 'Code', value: ids.map((id) => `#${id}`).join(', ') }],
			words: ['pin', 'gas'],
		}
	}
	if (n === 'MsgSudoContract' || n === 'SudoContractProposal') {
		const contract = str(v, 'contract')
		const msgObj = isObj(v.msg) ? (v.msg as Value) : {}
		const action = Object.keys(msgObj)[0]
		return {
			phrase: { verb: ['Changes', 'Changed'], rest: `a contract (${await contractName(ctx, contract)}) with governance’s own rights` },
			meaning: ['Governance can call a contract in ways its owner can’t; the message below says what it asks.'],
			facts: [accountFact('Contract', await contractName(ctx, contract), contract), ...(action ? [{ label: 'Action', value: clean(action.replace(/_/g, ' '), 40) }] : [])],
			words: ['sudo'],
		}
	}
	if (n === 'MsgStoreAndMigrateContract' || n === 'MsgMigrateContract' || n === 'MigrateContractProposal') {
		const contract = str(v, 'contract')
		const size = codeSize(str(v, 'wasm_byte_code'))
		return {
			phrase: { verb: ['Switches', 'Switched'], rest: `a contract (${await contractName(ctx, contract)}) to ${n === 'MsgStoreAndMigrateContract' ? 'newly uploaded code' : `code #${str(v, 'code_id')}`}` },
			meaning: [
				tensed(
					ctx.stage,
					'The contract keeps its address and what it holds, but runs the new code from then on.',
					'The contract kept its address and what it held, but ran the new code from then on.',
					'The contract would have kept its address and what it holds, but run the new code from then on.',
				),
			],
			facts: [accountFact('Contract', await contractName(ctx, contract), contract), ...(size ? [{ label: 'Code size', value: size }] : [])],
			words: ['contractCode'],
			careful: 'The new code decides what happens to everything the contract holds.',
		}
	}
	if (n === 'MsgExecuteContract' || n === 'ExecuteContractProposal') {
		const contract = str(v, 'contract')
		return {
			phrase: { verb: ['Calls', 'Called'], rest: `a contract (${await contractName(ctx, contract)})` },
			meaning: ['The message below says what it asks the contract to do.'],
			facts: [accountFact('Contract', await contractName(ctx, contract), contract)],
			words: ['contractCode'],
			complete: false,
		}
	}
	if (n === 'MsgUpdateAdmin' || n === 'UpdateAdminProposal' || n === 'MsgClearAdmin' || n === 'ClearAdminProposal') {
		const contract = str(v, 'contract')
		const admin = str(v, 'new_admin')
		return {
			phrase: admin
				? { verb: ['Gives', 'Gave', 'given'], rest: `control of a contract (${await contractName(ctx, contract)}) to ${await nameOf(ctx, admin)}` }
				: { verb: ['Removes', 'Removed'], rest: `the admin of a contract (${await contractName(ctx, contract)}), so its code can’t change any more` },
			meaning: ['A contract’s admin can switch it to new code.'],
			facts: [accountFact('Contract', await contractName(ctx, contract), contract)],
			words: ['contractCode'],
		}
	}
	if (n.includes('ContractRegistration') || n.includes('ContractDeregistration')) {
		const count = Math.max(1, objs(v, 'contract_registration_requests').length + strs(v, 'contracts').length)
		const off = n.includes('Deregistration')
		return {
			phrase: off
				? { verb: ['Stops', 'Stopped'], rest: `running ${plural(count, 'contract')} automatically every block` }
				: { verb: ['Lets', 'Let', 'let'], rest: `${plural(count, 'contract')} run automatically every block` },
			meaning: ['Contracts registered this way run at the start of every block, paid for from their own gas allowance.'],
			facts: [],
			words: ['contractCode', 'block'],
		}
	}
	return { phrase: { verb: ['Changes', 'Changed'], rest: 'a smart contract' }, meaning: [], facts: [], words: ['contractCode'], complete: false }
}

export async function contractPart(ctx: Ctx, msgs: Msg[]): Promise<Part> {
	const onlyUploads = msgs.every((m) => /StoreCode/.test(m.name))
	const part = emptyPart('contract', onlyUploads ? ['no code is uploaded', 'no code was uploaded'] : ['the contracts stay as they are', 'the contracts stayed as they were'])
	const each = await Promise.all(msgs.map((m) => one(ctx, m)))
	// Several uploads read as one: "Uploads 3 pieces of smart contract code".
	const uploads = msgs.filter((m) => m.name === 'MsgStoreCode' || m.name === 'StoreCodeProposal').length
	if (uploads > 1 && uploads === msgs.length) part.phrases = [{ verb: ['Uploads', 'Uploaded'], rest: `${plural(uploads, 'piece')} of smart contract code` }]
	else part.phrases = each.map((e) => e.phrase)
	part.meaning = [...new Set(each.flatMap((e) => e.meaning))].slice(0, 3)
	part.facts = each.length === 1 ? each[0].facts : each.flatMap((e, i) => e.facts.map((f) => ({ ...f, label: `${i + 1}. ${f.label}` })))
	part.words = [...new Set(each.flatMap((e) => e.words))]
	part.complete = each.every((e) => e.complete !== false)
	part.careful = each.find((e) => e.careful)?.careful
	return part
}

export async function accessPart(ctx: Ctx, msgs: Msg[]): Promise<Part> {
	const part = emptyPart('access', ['the same addresses can upload code', 'the same addresses could upload code'])
	const added = msgs.filter((m) => m.name === 'MsgAddCodeUploadParamsAddresses').flatMap((m) => strs(m.value, 'addresses'))
	const removed = msgs.filter((m) => m.name === 'MsgRemoveCodeUploadParamsAddresses').flatMap((m) => strs(m.value, 'addresses'))
	if (added.length) part.phrases.push({ verb: ['Lets', 'Let', 'let'], rest: `${plural(added.length, 'more address', 'more addresses')} upload smart contract code` })
	if (removed.length) part.phrases.push({ verb: ['Stops', 'Stopped'], rest: `${plural(removed.length, 'address', 'addresses')} from uploading smart contract code` })
	if (!part.phrases.length) {
		part.phrases = [{ verb: ['Changes', 'Changed'], rest: 'who can create contracts from uploaded code' }]
		part.complete = false
	}
	part.meaning = ['On Injective only addresses on a list may upload contract code; everyone else needs a vote for each upload.', unchanged(ctx.stage, 'for holders')]
	for (const a of added) part.changes.push({ what: await nameOf(ctx, a), to: 'Can upload code', group: added.length && removed.length ? 'Added' : undefined })
	for (const a of removed) part.changes.push({ what: await nameOf(ctx, a), to: 'Can’t upload code', group: added.length && removed.length ? 'Removed' : undefined })
	part.changes = part.changes.map(({ group, ...c }) => (group ? { ...c, group } : c))
	part.words = ['contractCode']
	return part
}
