// The icon of a proposal's row: what kind of thing it changes, from the words of its kind (kind.ts), first match wins.
import type { Component } from 'svelte'
import type { SVGAttributes } from 'svelte/elements'
import ArrowLeftRightIcon from '$lib/icons/arrow-left-right-line.svelte'
import CoinsIcon from '$lib/icons/coins-line.svelte'
import ContractIcon from '$lib/icons/contract-line.svelte'
import EqualizerIcon from '$lib/icons/equalizer-2-line.svelte'
import FileTextIcon from '$lib/icons/file-text-line.svelte'
import GovernmentIcon from '$lib/icons/government-line.svelte'
import HandCoinIcon from '$lib/icons/hand-coin-line.svelte'
import LineChartIcon from '$lib/icons/line-chart-line.svelte'
import RocketIcon from '$lib/icons/rocket-line.svelte'
import ShieldCheckIcon from '$lib/icons/shield-check-line.svelte'
import StockIcon from '$lib/icons/stock-line.svelte'
import { kindOf } from './kind'

type Icon = Component<SVGAttributes<SVGSVGElement>>

const RULES: [string[], Icon][] = [
	[['upgrade'], RocketIcon],
	[['market', 'exchange', 'fee', 'liquidator', 'settle'], StockIcon],
	[['oracle', 'provider', 'price'], LineChartIcon],
	[['community pool', 'spend'], HandCoinIcon],
	[['ibc', 'client', 'peggy', 'bridge'], ArrowLeftRightIcon],
	[['contract', 'code'], ContractIcon],
	[['token', 'denom'], CoinsIcon],
	[['insurance'], ShieldCheckIcon],
	[['params'], EqualizerIcon],
]

/** A text proposal (no messages, or a legacy text content) gets a page; anything unmatched the governance building. */
export function kindIcon(types: string[]): Icon {
	const kind = kindOf(types).toLowerCase()
	if (!types.length || kind === 'text proposal') return FileTextIcon
	return RULES.find(([words]) => words.some((w) => kind.includes(w)))?.[1] ?? GovernmentIcon
}
