<script lang="ts">
	// The governance page's figures: how many proposals are being voted on now, the share of decided proposals that
	// passed, the INJ staked (what can vote), and the usual turnout (the median of the last 50 votes).
	// Props: proposals (undefined while loading), params (the rules and bonded INJ; undefined while loading or when they
	// couldn't be read).
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import { toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import type { GovParams, ProposalSummary } from '../types'
	import { usualTurnout } from './figures'

	let { proposals, params }: { proposals: ProposalSummary[] | undefined; params: GovParams | undefined } = $props()

	const loading = $derived(!proposals)
	const voting = $derived(proposals?.filter((p) => p.status === 'voting').length ?? 0)
	const decided = $derived(proposals?.filter((p) => p.status === 'passed' || p.status === 'rejected' || p.status === 'failed') ?? [])
	const passed = $derived(decided.filter((p) => p.status === 'passed').length)
	const turnout = $derived(proposals && params ? usualTurnout(proposals, BigInt(params.bondedTokens || '0')) : undefined)

	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
	const pct = (x: number) => `${Math.round(x * 100)}%`
</script>

<Stats>
	<Stat label="Voting now" value={String(voting)} {loading} />
	<Stat
		label="Passed"
		info="The share of proposals that went to a vote and passed (a passed proposal whose changes failed to run counts as not passed)."
		value={decided.length ? pct(passed / decided.length) : '–'}
		beside={decided.length ? `${passed.toLocaleString('en-US')} of ${decided.length.toLocaleString('en-US')}` : undefined}
		{loading}
	/>
	<Stat
		label="INJ staked"
		info="Staked INJ is what votes: each staker’s INJ counts, through their validator unless they vote themselves."
		value={params ? `${compact.format(Number(toHuman(params.bondedTokens, INJ_DECIMALS)))} INJ` : '–'}
		{loading}
	/>
	<Stat
		label="Usual turnout"
		info="The median of the last 50 votes: everything voted, Abstain included, as a share of the INJ staked now."
		value={turnout !== undefined ? pct(turnout) : '–'}
		{loading}
	/>
</Stats>
