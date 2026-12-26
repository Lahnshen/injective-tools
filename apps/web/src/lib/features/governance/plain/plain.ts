// What a proposal does, in words anyone understands: what happens if it passes, what that means, and what exactly
// changes from what to what. Each kind of message has its decoder (exchange.ts, money.ts, params.ts…); a proposal's
// messages are grouped by kind, each group put in words, and the groups joined into one headline. Text from the proposal
// (titles, labels, names) is only ever shown as text: never followed, never read as HTML.
import { ibcParts, IBC_TYPES, textPart, upgradePart, UPGRADE_TYPES } from './chain'
import { accessPart, ACCESS_TYPES, contractPart, CONTRACT_TYPES } from './contracts'
import { EXCHANGE_TYPES, exchangeParts } from './exchange'
import { isObj, type Value } from './fields'
import { fallbackPhrase } from './kind'
import { moneyPart, MONEY_TYPES } from './money'
import { oraclePart, ORACLE_TYPES } from './oracle'
import { paramChangeParts, updateParamsPart } from './params'
import { ctxOf, emptyPart, endDay, GLOSSARY, OTHER, type Ctx, type Msg, type Part, type Phrase, sentence, tensed } from './say'
import { tokenPart, TOKEN_TYPES } from './tokens'
import type { Env, Plain, Proposal } from './types'

export type { Env, Plain, Topic } from './types'
export { plainKind } from './kind'

const LEGACY = 'cosmos.gov.v1.MsgExecLegacyContent'

/** The messages as decoders see them: a legacy proposal's content in place of the message that runs it. */
function messagesOf(p: Proposal): Msg[] {
	return p.messages.flatMap((m): Msg[] => {
		const type = String(m['@type'] ?? '').replace(/^\//, '')
		const value: Value = type === LEGACY && isObj(m.content) ? (m.content as Value) : m
		const full = type === LEGACY ? String(value['@type'] ?? '').replace(/^\//, '') : type
		return full ? [{ name: full.split('.').pop() ?? full, type: full, value }] : []
	})
}

/** Which decoder a message goes to; messages with the same family are put in words together. */
function familyOf(m: Msg): string {
	if (m.name === 'TextProposal') return 'text'
	if (EXCHANGE_TYPES.has(m.name)) return 'exchange'
	if (MONEY_TYPES.has(m.name)) return 'money'
	if (UPGRADE_TYPES.has(m.name)) return 'upgrade'
	if (CONTRACT_TYPES.has(m.name)) return 'contract'
	if (ACCESS_TYPES.has(m.name)) return 'access'
	if (ORACLE_TYPES.has(m.name)) return 'oracle'
	if (IBC_TYPES.has(m.name)) return 'ibc'
	if (TOKEN_TYPES.has(m.name)) return 'token'
	if (m.name === 'MsgUpdateParams') return `params:${m.type}`
	if (m.name === 'ParameterChangeProposal') return 'paramChange'
	return `unknown:${m.type}`
}

function unknownPart(ctx: Ctx, msgs: Msg[]): Part {
	const part = emptyPart('setting', ['nothing changes', 'nothing changed'])
	part.phrases = [...new Set(msgs.map((m) => ctx.env.label(m.type)))].map(fallbackPhrase)
	part.meaning = ['This kind of change can’t be put in plain words here yet; the technical details below show it in full.']
	part.complete = false
	return part
}

async function partsOf(ctx: Ctx, family: string, msgs: Msg[]): Promise<Part[]> {
	if (family === 'exchange') return exchangeParts(ctx, msgs)
	if (family === 'money') return [await moneyPart(ctx, msgs)]
	if (family === 'upgrade') return Promise.all(msgs.map((m) => upgradePart(ctx, m)))
	if (family === 'contract') return [await contractPart(ctx, msgs)]
	if (family === 'access') return [await accessPart(ctx, msgs)]
	if (family === 'oracle') return [await oraclePart(ctx, msgs)]
	if (family === 'ibc') return ibcParts(ctx, msgs)
	if (family === 'token') return [await tokenPart(ctx, msgs)]
	if (family.startsWith('params:')) return Promise.all(msgs.map((m) => updateParamsPart(ctx, m)))
	if (family === 'paramChange') return (await Promise.all(msgs.map((m) => paramChangeParts(ctx, m)))).flat()
	return [unknownPart(ctx, msgs)]
}

// A headline longer than this is said a shorter way.
const LONG = 115

/** The headline: every part's phrases when they fit, else the first part's shortest way and "makes N other changes". */
function headlineOf(ctx: Ctx, parts: Part[]): string {
	if (parts[0]?.headline) return parts[0].headline
	const ways = (p: Part) => (p.phrasings?.length ? p.phrasings : [p.phrases])
	const candidates: Phrase[][] =
		parts.length === 1
			? ways(parts[0])
			: [parts.flatMap((p) => p.phrases), ...ways(parts[0]).map((w) => [...w.filter((x) => x !== OTHER).slice(0, 2), OTHER])]
	const sentences = candidates.filter((c) => c.length && c.length <= 3).map((c) => sentence(ctx.stage, c))
	return sentences.find((s) => s.length <= LONG) ?? sentences.sort((a, b) => a.length - b.length)[0] ?? sentence(ctx.stage, [{ verb: ['Changes', 'Changed'], rest: 'the chain' }])
}

function join(ctx: Ctx, parts: Part[]): Plain {
	const first = parts[0]
	const seenFacts = new Set<string>()
	const words = [...new Set(parts.flatMap((p) => p.words))].slice(0, 4)
	const [stayOpen, stayPast] = first.stays
	const ifFails =
		ctx.stage === 'rejected'
			? `Nothing changed: ${stayPast}.`
			: ctx.stage === 'failed'
				? `It passed, but its changes couldn’t be applied, so nothing changed: ${stayPast}.`
				: `Nothing changes: ${stayOpen}.`
	const ifPasses =
		parts.find((p) => p.ifPasses)?.ifPasses ??
		tensed(ctx.stage, 'It takes effect as soon as it passes.', `It took effect when it passed${endDay(ctx) ? `, on ${endDay(ctx)}` : ''}.`, 'It would have taken effect as soon as it passed.')
	return {
		topic: first.topic,
		headline: headlineOf(ctx, parts),
		meaning: [...new Set(parts.flatMap((p) => p.meaning))].slice(0, 4),
		changes: parts.flatMap((p) => p.changes),
		facts: parts.flatMap((p) => p.facts).filter((f) => {
			const key = `${f.label}\u0000${f.value}`
			if (seenFacts.has(key)) return false
			seenFacts.add(key)
			return true
		}),
		ifPasses,
		ifFails,
		...(parts.find((p) => p.careful) ? { careful: parts.find((p) => p.careful)!.careful } : {}),
		words: words.map((w) => ({ word: GLOSSARY[w][0], means: GLOSSARY[w][1] })),
		complete: parts.every((p) => p.complete),
	}
}

/** A proposal in plain words. Reads what it needs through `env`; a kind it can't decode comes back with `complete: false`. */
export async function plainOf(proposal: Proposal, env: Env): Promise<Plain> {
	const ctx = ctxOf(proposal, env)
	const msgs = messagesOf(proposal)
	// No messages, or only a legacy text: nothing runs on chain.
	const running = msgs.filter((m) => m.name !== 'TextProposal')
	if (!running.length) return join(ctx, [textPart(ctx)])
	const families = new Map<string, Msg[]>()
	for (const m of running) families.set(familyOf(m), [...(families.get(familyOf(m)) ?? []), m])
	const parts: Part[] = []
	for (const [family, list] of families) {
		try {
			parts.push(...(await partsOf(ctx, family, list)))
		} catch {
			// One kind that can't be read leaves the others in words.
			parts.push(unknownPart(ctx, list))
		}
	}
	return join(ctx, parts)
}
