<script lang="ts">
	import Figure from '$lib/components/Figure.svelte'
	import More from '$lib/components/More.svelte'
	import { apiGet } from '$lib/api'
	import { fmtAmount, fmtPct, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import type { PortfolioSection } from '$lib/portfolio/types'
	import { resource } from '$lib/resource.svelte'
	import HoldingRow from './HoldingRow.svelte'

	// Staking in the portfolio: what is staked, the rewards (they roll up as they accrue, at the validators' rates) and the
	// rate together, then one line per validator and what is unbonding.
	// Props: section (the staking provider's), own (the connected account's).
	let { section, own }: { section: PortfolioSection; own: boolean } = $props()

	const ROWS = 5
	const YEAR_MS = 365 * 24 * 3_600_000

	type Validator = { operatorAddress: string; apr: number; status: string; jailed: boolean }
	const validators = resource(
		() => 'stake-validators',
		(signal) => apiGet<Validator[]>('/stake/validators', { signal }),
	)

	// The provider's lines: one per validator (its address as id), then 'rewards' and 'unbonding'.
	const delegations = $derived(section.holdings.filter((h) => h.id.startsWith('injvaloper')))
	const others = $derived(section.holdings.filter((h) => !h.id.startsWith('injvaloper') && h.id !== 'rewards'))
	const rewards = $derived(BigInt(section.holdings.find((h) => h.id === 'rewards')?.amount ?? '0'))
	const staked = $derived(delegations.reduce((sum, h) => sum + BigInt(h.amount ?? '0'), 0n))

	/** The rate over everything staked; a validator that isn't bonded (or is jailed) earns nothing. */
	const apr = $derived.by(() => {
		const list = validators.value
		if (!list || staked === 0n) return undefined
		const rates = new Map(list.map((v) => [v.operatorAddress, v.status === 'bonded' && !v.jailed ? v.apr : 0]))
		let weighted = 0
		for (const h of delegations) weighted += Number(toHuman(h.amount ?? '0', INJ_DECIMALS)) * (rates.get(h.id) ?? 0)
		return weighted / Number(toHuman(staked, INJ_DECIMALS))
	})

	// Rewards as they accrue since the section was read: an estimate between two reads, which the next read replaces.
	let readAt = $state(Date.now())
	let now = $state(Date.now())
	$effect(() => {
		void section
		readAt = Date.now()
	})
	$effect(() => {
		const timer = setInterval(() => document.visibilityState === 'visible' && (now = Date.now()), 1000)
		return () => clearInterval(timer)
	})
	const accrued = $derived(Number(toHuman(rewards, INJ_DECIMALS)) + (apr ? (Number(toHuman(staked, INJ_DECIMALS)) * apr * Math.max(0, now - readAt)) / YEAR_MS : 0))

	let expanded = $state(false)
	const rows = $derived([...delegations, ...others])
	const visible = $derived(expanded ? rows : rows.slice(0, ROWS))
</script>

<!-- In a narrow box each figure takes the room it needs: none is cut. -->
<div class="@container border-b">
	<dl class="grid grid-cols-[repeat(3,minmax(0,auto))] @min-[22rem]:grid-cols-3">
		<div class="px-3 py-2">
			<dt class="text-muted-foreground text-xs leading-4">Staked</dt>
			<dd class="mt-0.5 truncate leading-4 tabular-nums"><Figure value="{fmtAmount(toHuman(staked, INJ_DECIMALS), 2)} INJ" /></dd>
		</div>
		<div class="border-l px-3 py-2">
			<dt class="text-muted-foreground text-xs leading-4">Rewards</dt>
			<dd class="mt-0.5 truncate leading-4 tabular-nums" title="Estimated as they accrue; claim them on the staking page">
				<Figure value="{accrued.toFixed(accrued >= 1000 ? 2 : 6)} INJ" roll />
			</dd>
		</div>
		<div class="border-l px-3 py-2">
			<dt class="text-muted-foreground text-xs leading-4">APR</dt>
			<dd class="mt-0.5 truncate leading-4 tabular-nums">
				{#if apr !== undefined}<Figure value={fmtPct(apr)} />{:else if validators.error}–{:else}<span class="skeleton inline-block h-3 w-10 rounded-sm align-middle"></span>{/if}
			</dd>
		</div>
	</dl>
</div>
{#each visible as h (h.id)}<HoldingRow holding={h} {own} />{/each}
{#if rows.length > ROWS}<More label={expanded ? 'Show less' : `Show all ${rows.length}`} onclick={() => (expanded = !expanded)} />{/if}
