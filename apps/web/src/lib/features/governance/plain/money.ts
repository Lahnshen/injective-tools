// Community pool spends in words: who is paid, how much, and what it's worth today.
import { coinsOf, isObj, obj, objs, str, type Value } from './fields'
import { accountFact, emptyPart, endDay, type Ctx, type Msg, type Part, tensed, unchanged } from './say'
import { addr, amount, clean, list, money, plural, toHumanAmount, usd } from './words'

export const MONEY_TYPES = new Set(['CommunityPoolSpendProposal', 'BatchCommunityPoolSpendProposal', 'MsgCommunityPoolSpend', 'MsgBatchCommunityPoolSpend'])

type Payment = { recipient: string; coins: { denom: string; amount: string }[] }

function paymentsOf(msg: Msg): Payment[] {
	const one = (v: Value): Payment => ({ recipient: str(v, 'recipient'), coins: coinsOf(v, 'amount') })
	if (msg.name === 'MsgBatchCommunityPoolSpend') return objs(obj(msg.value, 'proposal'), 'proposals').map(one)
	if (msg.name === 'BatchCommunityPoolSpendProposal') return objs(msg.value, 'proposals').map(one)
	return isObj(msg.value) ? [one(msg.value)] : []
}

// More payments than this are summed up rather than listed one by one.
const LISTED = 6

export async function moneyPart(ctx: Ctx, msgs: Msg[]): Promise<Part> {
	const payments = msgs.flatMap(paymentsOf).filter((p) => p.recipient)
	const part = emptyPart('money', ['the INJ stays in the community pool', 'the INJ stayed in the community pool'])
	// Sum per token, then say each total with its worth.
	const totals = new Map<string, bigint>()
	for (const p of payments) for (const c of p.coins) totals.set(c.denom, (totals.get(c.denom) ?? 0n) + BigInt(c.amount))
	let worth = 0
	let priced = true
	const said = await Promise.all(
		[...totals].map(async ([denom, raw]) => {
			const [t, price] = await Promise.all([ctx.env.token(denom).catch(() => undefined), ctx.env.price(denom).catch(() => undefined)])
			// A token nobody lists keeps its base units (0 decimals): better than an amount wrong by 10^18.
			const human = toHumanAmount(String(raw), t?.decimals ?? 0)
			if (price !== undefined) worth += Number(human) * price
			else priced = false
			const said = money(human, t?.symbol || addr(denom), price)
			return { plain: amount(human, t?.symbol || addr(denom)), withWorth: ctx.stage === 'open' || price === undefined ? said : said.replace(/\)$/, ' today)') }
		}),
	)
	const recipients = new Set(payments.map((p) => p.recipient))
	const to = recipients.size === 1 ? await nameOf(ctx, [...recipients][0]) : plural(recipients.size, 'account')
	if (!totals.size) {
		part.phrases = [{ verb: ['Names', 'Named'], rest: `${to} to pay from the community pool, but no amount, so it pays nothing` }]
		part.meaning = [
			tensed(
				ctx.stage,
				'The proposal carries no amount: even if it passes, nothing leaves the community pool.',
				'The proposal carried no amount: nothing left the community pool.',
				'The proposal carried no amount: even if it had passed, nothing would have left the community pool.',
			),
		]
		part.facts.push(paidTo(to, recipients))
		part.words = ['communityPool']
		return part
	}
	const total = said.length === 1 ? said[0].plain : list(said.map((s) => s.plain))
	const worthText = priced && worth > 0 ? ` (about ${usd(worth)} today)` : ''
	part.phrases = [{ verb: ['Pays', 'Paid', 'paid'], rest: `${total}${ctx.stage === 'open' ? worthText : ''} from the community pool to ${to}` }]
	part.phrasings = [part.phrases, [{ verb: ['Pays', 'Paid', 'paid'], rest: `${total} from the community pool to ${to}` }], [{ verb: ['Pays', 'Paid', 'paid'], rest: `${plural(said.length, 'token')} from the community pool to ${to}` }]]
	part.meaning = [
		tensed(ctx.stage, 'The money leaves the community pool, which every INJ holder shares in through governance.', 'The money left the community pool.', 'The money would have left the community pool.'),
		unchanged(ctx.stage, 'in anyone’s own balance or stake'),
	]
	part.facts.push({ label: 'Total', value: said.map((s) => s.withWorth).join(', ') })
	if (recipients.size === 1) part.facts.push(paidTo(to, recipients))
	else if (payments.length <= LISTED)
		for (const p of payments) {
			const coins = await Promise.all(
				p.coins.map(async (c) => {
					const t = await ctx.env.token(c.denom).catch(() => undefined)
					return amount(toHumanAmount(c.amount, t?.decimals ?? 0), t?.symbol || addr(c.denom))
				}),
			)
			part.facts.push({ label: await nameOf(ctx, p.recipient), value: coins.join(', '), account: { of: 'label', address: p.recipient } })
		}
	else part.facts.push({ label: 'Paid to', value: plural(recipients.size, 'account') })
	part.careful = 'Funds leave the community pool.'
	part.ifPasses = tensed(ctx.stage, 'The payments go out as soon as it passes.', `The payments went out on ${endDay(ctx)}.`, 'The payments would have gone out as soon as it passed.')
	part.words = ['communityPool']
	return part
}

const paidTo = (name: string, recipients: Set<string>) => accountFact('Paid to', name, recipients.size === 1 ? [...recipients][0] : '')

/** An address by the name it's known by ("Hydro treasury"), else cut short. */
async function nameOf(ctx: Ctx, address: string): Promise<string> {
	const name = await ctx.env.addressName(address).catch(() => undefined)
	return name ? clean(name, 40) : addr(address)
}
