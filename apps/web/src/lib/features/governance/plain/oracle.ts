// Price feed proposals in words: who may publish prices (providers, price feeders, Stork publishers) and which prices
// are fetched from Band.
import { obj, str, strs, type Value } from './fields'
import { assetName } from './markets'
import { emptyPart, type Ctx, type Msg, type Part, type Phrase, tensed } from './say'
import { addr, clean, list, plural } from './words'

export const ORACLE_TYPES = new Set([
	'GrantProviderPrivilegeProposal',
	'RevokeProviderPrivilegeProposal',
	'GrantPriceFeederPrivilegeProposal',
	'RevokePriceFeederPrivilegeProposal',
	'GrantBandOraclePrivilegeProposal',
	'RevokeBandOraclePrivilegeProposal',
	'GrantStorkPublisherPrivilegeProposal',
	'RevokeStorkPublisherPrivilegeProposal',
	'AuthorizeBandOracleRequestProposal',
	'UpdateBandOracleRequestProposal',
	'EnableBandIBCProposal',
	'MsgGrantProviderPrivilege',
	'MsgRevokeProviderPrivilege',
])

async function nameOf(ctx: Ctx, address: string): Promise<string> {
	const name = await ctx.env.addressName(address).catch(() => undefined)
	return name ? clean(name, 40) : addr(address)
}

/** "BTC, ETH and 12 more" for a list of symbols. */
const symbols = (list_: string[]) => list(list_.map((s) => clean(s, 16)), 5)

export async function oraclePart(ctx: Ctx, msgs: Msg[]): Promise<Part> {
	const part = emptyPart('prices', ['the same accounts publish prices', 'the same accounts published prices'])
	part.words = ['oracle', 'relayer']
	const phrases: Phrase[] = []
	// A provider's relayers granted and revoked in one proposal read as a replacement.
	const grants = msgs.filter((m) => /^(Msg)?Grant/.test(m.name))
	const revokes = msgs.filter((m) => /^(Msg)?Revoke/.test(m.name))
	const providers = new Set(msgs.map((m) => str(m.value, 'provider')).filter(Boolean))
	const providerMsgs = msgs.filter((m) => m.name.includes('ProviderPrivilege'))
	if (providers.size === 1 && grants.length && revokes.length && msgs.every((m) => m.name.includes('Provider'))) {
		const provider = clean([...providers][0], 30)
		phrases.push({ verb: ['Replaces', 'Replaced'], rest: `the accounts that publish prices for the ${provider} price provider` })
	} else {
		// One phrase for all grants and one for all revokes, however many messages and providers they take.
		for (const grant of [true, false]) {
			const ms = providerMsgs.filter((m) => /^(Msg)?Grant/.test(m.name) === grant)
			if (!ms.length) continue
			const accounts = new Set(ms.flatMap((m) => strs(m.value, 'relayers'))).size
			const names = [...new Set(ms.map((m) => clean(str(m.value, 'provider'), 30)))]
			const whose = names.length === 1 ? `the ${names[0]} price provider` : `${plural(names.length, 'price provider')}: ${list(names, 3)}`
			phrases.push(grant ? { verb: ['Lets', 'Let', 'let'], rest: `${plural(accounts, 'account')} publish prices for ${whose}` } : { verb: ['Stops', 'Stopped'], rest: `${plural(accounts, 'account')} from publishing prices for ${whose}` })
		}
	}
	for (const m of msgs) {
		const v: Value = m.value
		const relayers = strs(v, 'relayers')
		const names = await Promise.all(relayers.map((r) => nameOf(ctx, r)))
		const grant = /^(Msg)?Grant/.test(m.name)
		if (m.name.includes('ProviderPrivilege')) {
			const provider = clean(str(v, 'provider'), 30)
			for (const [i, r] of relayers.entries()) part.changes.push({ what: names[i], to: grant ? 'Can publish prices' : 'Can’t publish prices', group: providers.size > 1 || (grants.length && revokes.length) ? provider : undefined })
		} else if (m.name.includes('PriceFeederPrivilege')) {
			const pair = `${clean(str(v, 'base'), 16)}/${clean(str(v, 'quote'), 16)}`
			const asset = assetName(str(v, 'base'))
			phrases.push(grant ? { verb: ['Lets', 'Let', 'let'], rest: `${plural(relayers.length, 'account')} publish the price of ${asset ? `${asset} (${pair})` : pair}` } : { verb: ['Stops', 'Stopped'], rest: `${plural(relayers.length, 'account')} from publishing the price of ${pair}` })
			for (const [i] of relayers.entries()) part.changes.push({ what: names[i], to: grant ? `Can publish ${pair}` : `Can’t publish ${pair}` })
		} else if (m.name.includes('StorkPublisher')) {
			const publishers = strs(v, 'stork_publishers')
			phrases.push(grant ? { verb: ['Lets', 'Let', 'let'], rest: `${plural(publishers.length, 'publisher')} send Stork prices to the chain` } : { verb: ['Stops', 'Stopped'], rest: `${plural(publishers.length, 'publisher')} from sending Stork prices` })
			for (const p of publishers) part.changes.push({ what: addr(p), to: grant ? 'Can publish' : 'Can’t publish' })
		} else if (m.name.includes('BandOraclePrivilege')) {
			phrases.push(grant ? { verb: ['Lets', 'Let', 'let'], rest: `${plural(relayers.length, 'account')} relay Band prices` } : { verb: ['Stops', 'Stopped'], rest: `${plural(relayers.length, 'account')} from relaying Band prices` })
			for (const [i] of relayers.entries()) part.changes.push({ what: names[i], to: grant ? 'Can relay' : 'Can’t relay' })
		} else if (m.name === 'AuthorizeBandOracleRequestProposal' || m.name === 'UpdateBandOracleRequestProposal') {
			const req = m.name === 'AuthorizeBandOracleRequestProposal' ? obj(v, 'request') : obj(v, 'update_oracle_request')
			const syms = strs(req, 'symbols')
			const deleted = strs(v, 'delete_request_ids').length
			if (syms.length) {
				phrases.push(m.name.startsWith('Authorize') ? { verb: ['Starts', 'Started'], rest: `fetching the prices of ${symbols(syms)} from Band` } : { verb: ['Changes', 'Changed'], rest: `which prices are fetched from Band: ${symbols(syms)}` })
				part.facts.push({ label: 'Prices', value: list(syms.map((s) => clean(s, 16)), 30) })
			}
			if (deleted) phrases.push({ verb: ['Stops', 'Stopped'], rest: `${plural(deleted, 'Band price request')}` })
			part.stays = ['the same prices are fetched', 'the same prices were fetched']
		} else if (m.name === 'EnableBandIBCProposal') {
			const p = obj(v, 'band_ibc_params')
			phrases.push({ verb: ['Turns on', 'Turned on'], rest: 'prices from Band over IBC' })
			const every = Number(str(p, 'ibc_request_interval'))
			if (every) part.facts.push({ label: 'Asked for every', value: plural(every, 'block') })
			part.stays = ['Band prices stay off', 'Band prices stayed off']
			part.words.push('ibc')
		}
	}
	part.phrases = phrases.length ? phrases : [{ verb: ['Changes', 'Changed'], rest: 'who may publish prices' }]
	part.phrasings = [part.phrases, part.phrases.slice(0, 1)]
	part.complete = phrases.length > 0
	part.changes = part.changes.map(({ group, ...c }) => ({ ...c, ...(group ? { group } : {}) }))
	part.meaning = [
		'Markets use these prices to value positions and decide liquidations, so who may publish them matters.',
		tensed(
			ctx.stage,
			'Nothing changes for holders; traders shouldn’t notice unless prices are wrong.',
			'Nothing changed for holders; traders wouldn’t have noticed unless prices were wrong.',
			'Nothing would have changed for holders.',
		),
	]
	return part
}
