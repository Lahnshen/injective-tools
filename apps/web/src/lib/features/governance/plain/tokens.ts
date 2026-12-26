// Token proposals in words: a token's name, symbol and decimals; its ERC-20 twin in the EVM; who manages its permissions.
import { obj, objs, str, strs } from './fields'
import { emptyPart, type Ctx, type Msg, type Part, type Phrase, tensed } from './say'
import { addr, clean, list, plural } from './words'

export const TOKEN_TYPES = new Set(['MsgSetDenomMetadata', 'SetDenomMetadataProposal', 'MsgCreateTokenPair', 'MsgDeleteTokenPair', 'MsgUpdateNamespace', 'MsgUpdateActorRoles', 'MsgCreateNamespace'])

/** A token by its symbol, the denom cut short when nobody lists it. */
async function symbolOf(ctx: Ctx, denom: string): Promise<string> {
	const t = await ctx.env.token(denom).catch(() => undefined)
	if (t?.symbol) return clean(t.symbol, 20)
	// 'factory/inj1…/DRUGS' → 'DRUGS'; 'peggy0xC02a…' → short.
	const tail = denom.split('/').pop() ?? denom
	return denom.startsWith('factory/') ? clean(tail, 20) : addr(denom)
}

async function nameOf(ctx: Ctx, address: string): Promise<string> {
	const name = await ctx.env.addressName(address).catch(() => undefined)
	return name ? clean(name, 40) : addr(address)
}

const ROLE_ACTIONS: Record<string, string> = {
	MODIFY_POLICY_MANAGERS: 'change who manages its rules',
	MODIFY_CONTRACT_HOOK: 'change its hooks',
	MODIFY_ROLE_PERMISSIONS: 'change what each role may do',
	MODIFY_ROLE_MANAGERS: 'change who manages its roles',
}

export async function tokenPart(ctx: Ctx, msgs: Msg[]): Promise<Part> {
	const part = emptyPart('token', ['the token stays as it is', 'the token stayed as it was'])
	const phrases: Phrase[] = []
	const created = msgs.filter((m) => m.name === 'MsgCreateTokenPair')
	const deleted = msgs.filter((m) => m.name === 'MsgDeleteTokenPair')
	if (created.length || deleted.length) {
		const made = await Promise.all(created.map((m) => symbolOf(ctx, str(obj(m.value, 'token_pair'), 'bank_denom'))))
		const gone = await Promise.all(deleted.map((m) => symbolOf(ctx, str(m.value, 'bank_denom'))))
		if (made.length && gone.length && made.length === 1 && gone.length === 1 && made[0] === gone[0])
			phrases.push({ verb: ['Links', 'Linked'], rest: `${made[0]} to a new ERC-20 token in Injective’s EVM, replacing the old link` })
		else {
			if (made.length) phrases.push({ verb: ['Makes', 'Made', 'made'], rest: `${made.length === 1 ? made[0] : `${plural(made.length, 'token')} (${list(made, 4)})`} usable as ERC-20 in Injective’s EVM` })
			if (gone.length) phrases.push({ verb: ['Removes', 'Removed'], rest: `the ERC-20 link of ${list(gone, 4)}` })
		}
		for (const [i, m] of created.entries()) {
			const pair = obj(m.value, 'token_pair')
			const erc20 = str(pair, 'erc20_address')
			part.changes.push({ what: made[i], to: erc20 ? `ERC-20 at ${addr(erc20)}` : 'A new ERC-20 token', why: 'The same balance can then be used by Ethereum-style apps on Injective.' })
		}
		for (const g of gone) if (!made.includes(g)) part.changes.push({ what: g, to: 'No ERC-20 link' })
		part.meaning = [
			tensed(
				ctx.stage,
				'Holders keep the same balance; it becomes usable in Ethereum-style apps on Injective as well.',
				'Holders kept the same balance; it became usable in Ethereum-style apps on Injective as well.',
				'Holders would have kept the same balance, usable in Ethereum-style apps on Injective as well.',
			),
		]
		part.words.push('erc20', 'evm')
	}
	for (const m of msgs.filter((m) => m.name === 'MsgSetDenomMetadata' || m.name === 'SetDenomMetadataProposal')) {
		const meta = obj(m.value, 'metadata')
		const symbol = clean(str(meta, 'symbol'), 20) || (await symbolOf(ctx, str(meta, 'base')))
		phrases.push({ verb: ['Sets', 'Set', 'set'], rest: `the name, symbol and decimals of ${symbol}` })
		const group = msgs.length > 1 ? symbol : undefined
		const rows = [
			['Name', clean(str(meta, 'name'), 60)],
			['Symbol', clean(str(meta, 'symbol'), 20)],
			['Decimals', str(meta, 'decimals')],
		] as const
		for (const [what, to] of rows) if (to) part.changes.push({ what, to, ...(group ? { group } : {}) })
		part.meaning = [
			tensed(
				ctx.stage,
				'Wallets and apps show the token with this name and these decimals; balances stay the same.',
				'Wallets and apps show the token with this name and these decimals since then; balances stayed the same.',
				'Wallets and apps would have shown the token with this name and these decimals.',
			),
		]
		part.words.push('metadata', 'decimals')
	}
	const ns = msgs.filter((m) => m.name === 'MsgUpdateNamespace' || m.name === 'MsgCreateNamespace' || m.name === 'MsgUpdateActorRoles')
	if (ns.length) {
		const denom = str(ns[0].value, 'denom')
		const symbol = await symbolOf(ctx, denom)
		phrases.push({ verb: ['Changes', 'Changed'], rest: `who manages the rules of the ${symbol} token` })
		for (const m of ns) {
			for (const r of objs(m.value, 'role_actors_to_add'))
				for (const a of strs(r, 'actors')) part.changes.push({ what: await nameOf(ctx, a), to: `Gets the “${clean(str(r, 'role'), 30)}” role` })
			for (const r of objs(m.value, 'role_actors_to_revoke'))
				for (const a of strs(r, 'actors')) part.changes.push({ what: await nameOf(ctx, a), to: `Loses the “${clean(str(r, 'role'), 30)}” role` })
			for (const r of objs(m.value, 'role_managers'))
				part.changes.push({ what: await nameOf(ctx, str(r, 'manager')), to: `Manages the roles ${list(strs(r, 'roles').map((x) => `“${clean(x, 20)}”`))}` })
			const caps = objs(m.value, 'policy_manager_capabilities')
			const byManager = new Map<string, string[]>()
			for (const c of caps) byManager.set(str(c, 'manager'), [...(byManager.get(str(c, 'manager')) ?? []), ROLE_ACTIONS[str(c, 'action')] ?? clean(str(c, 'action'), 30)])
			for (const [manager, actions] of byManager) part.changes.push({ what: await nameOf(ctx, manager), to: `Can ${list(actions, 5)}` })
		}
		part.meaning = [`These accounts decide who may hold, send or receive ${symbol}, and can change those rules.`]
		part.careful = 'Whoever manages these rules can restrict what holders do with the token.'
	}
	part.phrases = phrases.length ? phrases : [{ verb: ['Changes', 'Changed'], rest: 'a token' }]
	part.phrasings = [part.phrases, part.phrases.slice(0, 1)]
	part.complete = phrases.length > 0
	return part
}
