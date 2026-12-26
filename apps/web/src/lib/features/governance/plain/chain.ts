// Software upgrades, text proposals and IBC client recovery in words.
import { obj, str } from './fields'
import { emptyPart, endDay, type Ctx, type Msg, type Part, tensed, unchanged } from './say'
import { clean, group, list, plural, when } from './words'

export const UPGRADE_TYPES = new Set(['SoftwareUpgradeProposal', 'MsgSoftwareUpgrade', 'CancelSoftwareUpgradeProposal', 'MsgCancelUpgrade'])
export const IBC_TYPES = new Set(['MsgRecoverClient', 'ClientUpdateProposal', 'MsgIBCSoftwareUpgrade', 'UpgradeProposal'])

/** What a stalled connection means for tokens that already went over it. */
const safeTokens = (ctx: Ctx) =>
	tensed(
		ctx.stage,
		'Tokens already on either side are safe; nothing changes for anyone else.',
		'Tokens already on either side were safe; nothing changed for anyone else.',
		'Tokens already on either side are safe; nothing would have changed for anyone else.',
	)

export async function upgradePart(ctx: Ctx, msg: Msg): Promise<Part> {
	const part = emptyPart('upgrade', ['the chain keeps running the software it has', 'the chain kept running the software it had'])
	part.words = ['upgrade']
	if (msg.name.startsWith('Cancel') || msg.name === 'MsgCancelUpgrade') {
		part.phrases = [{ verb: ['Cancels', 'Cancelled'], rest: 'the planned software upgrade' }]
		part.stays = ['the upgrade goes ahead as planned', 'the upgrade went ahead as planned']
		part.meaning = [
			tensed(ctx.stage, 'Validators don’t switch to the new version at the planned block.', 'Validators didn’t switch to the new version at the planned block.', 'Validators would have kept the version they had.'),
			unchanged(ctx.stage, 'for holders'),
		]
		return part
	}
	const plan = obj(msg.value, 'plan')
	const name = clean(str(plan, 'name'), 40)
	const height = Number(str(plan, 'height'))
	const planned = await (height > 0 ? ctx.env.blockTime(height).catch(() => undefined) : undefined)
	const at = planned ? when(planned.at, ctx.env.now()) : ''
	const around = planned ? `${planned.estimated ? 'around' : 'on'} ${at}` : ''
	part.phrases = [{ verb: ['Upgrades', 'Upgraded'], rest: `the chain’s software to ${name || 'a new version'}${around ? ` ${around}` : ''}` }]
	part.meaning = [
		tensed(
			ctx.stage,
			'At the planned block the chain stops for a short while, and validators restart it on the new version.',
			'At the planned block the chain stopped for a short while, and validators restarted it on the new version.',
			'At the planned block the chain would have stopped for a short while, for validators to restart it on the new version.',
		),
		tensed(
			ctx.stage,
			'Nothing to do for holders: balances, stakes and open orders stay as they are.',
			'Holders had nothing to do: balances, stakes and open orders stayed as they were.',
			'Holders would have had nothing to do: balances, stakes and open orders would have stayed as they were.',
		),
	]
	if (height > 0) part.facts.push({ label: 'At block', value: group(String(height)) })
	if (planned) part.facts.push({ label: planned.estimated ? 'About when' : 'When', value: at })
	const info = str(plan, 'info').trim()
	if (info && info !== name && !info.startsWith('{') && info.length <= 80) part.facts.push({ label: 'Release', value: clean(info, 80) })
	part.ifPasses = tensed(
		ctx.stage,
		`Validators switch to ${name || 'the new version'} at block ${group(String(height))}${planned ? `, ${around}` : ''}.`,
		`The chain switched to ${name || 'the new version'} at block ${group(String(height))}${planned && !planned.estimated ? ` on ${at}` : ''}.`,
		`Validators would have switched to ${name || 'the new version'} at block ${group(String(height))}.`,
	)
	part.words = ['upgrade', 'validator']
	return part
}

export function textPart(ctx: Ctx): Part {
	const part = emptyPart('text', ['the vote is only a signal', 'the vote was only a signal'])
	const title = clean(ctx.proposal.title, 90) || `proposal #${ctx.proposal.id}`
	part.headline = `${tensed(ctx.stage, 'Asks', 'Asked', 'Asked')} for the community’s opinion: ${title}${/[.?!]$/.test(title) ? '' : '.'}`
	part.meaning = [
		tensed(ctx.stage, 'Passing it changes nothing by itself: no code runs on the chain.', 'Passing it changed nothing by itself: no code ran on the chain.', 'It would have changed nothing by itself: no code runs on the chain.'),
		'It shows what stakers think; the proposer’s text below says what they plan to do with that.',
	]
	part.ifPasses = tensed(ctx.stage, 'Nothing runs on the chain; the result is a signal.', `The community said yes on ${endDay(ctx)}; nothing ran on the chain.`, 'Nothing would have run on the chain.')
	part.words = ['textProposal']
	return part
}

/** Every IBC message of a proposal: several stalled connections restored read as one phrase. */
export async function ibcParts(ctx: Ctx, msgs: Msg[]): Promise<Part[]> {
	const parts = await Promise.all(msgs.map((m) => ibcPart(ctx, m)))
	const recovers = parts.filter((p) => p.chain)
	if (recovers.length < 2) return parts
	const chains = [...new Set(recovers.map((p) => p.chain as string))]
	const merged = emptyPart('bridge', [`transfers with ${list(chains, 3)} stay stuck`, `transfers with ${list(chains, 3)} stayed stuck`])
	merged.words = ['ibc', 'lightClient']
	merged.phrases = [{ verb: ['Restores', 'Restored'], rest: `the stalled connections to ${list(chains, 3)}, so transfers can go through again` }]
	merged.phrasings = [merged.phrases, [{ verb: ['Restores', 'Restored'], rest: `the stalled connections to ${list(chains, 3)}` }], [{ verb: ['Restores', 'Restored'], rest: plural(recovers.length, 'stalled connection') }]]
	merged.meaning = ['Tokens can’t move between Injective and these chains over a connection while it’s stalled.', safeTokens(ctx)]
	merged.facts = recovers.flatMap((p) => p.facts)
	return [merged, ...parts.filter((p) => !p.chain)]
}

async function ibcPart(ctx: Ctx, msg: Msg): Promise<Part & { chain?: string }> {
	const part = emptyPart('bridge', ['the connection stays as it is', 'the connection stayed as it was'])
	part.words = ['ibc', 'lightClient']
	if (msg.name === 'MsgRecoverClient' || msg.name === 'ClientUpdateProposal') {
		const subject = str(msg.value, 'subject_client_id')
		const chain = subject ? await ctx.env.ibcChain(subject).catch(() => undefined) : undefined
		const other = chain ? clean(chain, 40) : 'another chain'
		part.phrases = [{ verb: ['Restores', 'Restored'], rest: `the stalled connection to ${other}, so transfers can go through again` }]
		part.phrasings = [part.phrases, [{ verb: ['Restores', 'Restored'], rest: `the stalled connection to ${other}` }]]
		part.meaning = [
			`Tokens can’t move between Injective and ${other} over this connection while it’s stalled.`,
			safeTokens(ctx),
		]
		part.stays = [`transfers with ${other} over this connection stay stuck`, `transfers with ${other} over this connection stayed stuck`]
		part.facts.push({ label: chain ? `Light client of ${other}` : 'Light client', value: `${clean(subject, 30)} takes over the state of ${clean(str(msg.value, 'substitute_client_id'), 30)}` })
		return { ...part, chain: other }
	}
	part.phrases = [{ verb: ['Upgrades', 'Upgraded'], rest: 'how Injective connects to other chains' }]
	const connections = 'how IBC connections work for every chain Injective talks to.'
	part.meaning = [tensed(ctx.stage, `It changes ${connections}`, `It changed ${connections}`, `It would have changed ${connections}`)]
	part.complete = false
	return part
}
