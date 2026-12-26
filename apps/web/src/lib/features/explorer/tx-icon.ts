// A transaction's icon in a list, from its action ("Swap", "Claim rewards"): the first of these its words match, else its
// message's module. A tool of this app has the icon it has in the sidebar.
import type { Component } from 'svelte'
import type { SVGAttributes } from 'svelte/elements'
import ArrowDownIcon from '$lib/icons/arrow-down-line.svelte'
import BridgeIcon from '$lib/icons/arrow-left-right-line.svelte'
import BankIcon from '$lib/icons/bank-line.svelte'
import CodeIcon from '$lib/icons/code-s-slash-line.svelte'
import CoinsIcon from '$lib/icons/coins-line.svelte'
import ContractIcon from '$lib/icons/contract-line.svelte'
import FileIcon from '$lib/icons/file-text-line.svelte'
import FireIcon from '$lib/icons/fire-line.svelte'
import GiftIcon from '$lib/icons/gift-line.svelte'
import GovernmentIcon from '$lib/icons/government-line.svelte'
import GroupIcon from '$lib/icons/group-line.svelte'
import HandCoinIcon from '$lib/icons/hand-coin-line.svelte'
import ImageIcon from '$lib/icons/image-line.svelte'
import KeyIcon from '$lib/icons/key-2-line.svelte'
import LineChartIcon from '$lib/icons/line-chart-line.svelte'
import SendIcon from '$lib/icons/send-plane-line.svelte'
import ShieldIcon from '$lib/icons/shield-check-line.svelte'
import StackIcon from '$lib/icons/stack-line.svelte'
import StockIcon from '$lib/icons/stock-line.svelte'
import SwapIcon from '$lib/icons/swap-line.svelte'

export type Icon = Component<SVGAttributes<SVGSVGElement>>

const BY_WORDS: [RegExp, Icon][] = [
	[/buy ?back|burn auction|\bburn/i, FireIcon],
	[/\bnfts?\b/i, ImageIcon],
	[/^relay|prices?\b|rates?\b/i, LineChartIcon],
	[/propos|\bvote|community pool|upgrade chain/i, GovernmentIcon],
	[/insurance/i, ShieldIcon],
	[/\bibc\b|bridge|ethereum|peggy|channel|client|packet|transfer receivers|\batte?st|validator set|withdrawal batch|erc-20/i, BridgeIcon],
	[/^claim|reward/i, GiftIcon],
	[/delegat|stake|unbond|validator|unjail|commission/i, StackIcon],
	[/^(approve|allow|grant|revoke)|permission|allowance|admin|roles/i, KeyIcon],
	[/\brfq\b|perpetual/i, StockIcon],
	[/^(swap|buy|sell|convert|wrap|unwrap|trade)\b/i, SwapIcon],
	[/order|position|margin|market|grid|^(limit|stop|take profit|long|short|reduce|close|open|liquidat)/i, StockIcon],
	[/^(supply|borrow|repay|lend)\b|collateral/i, HandCoinIcon],
	[/contract|\bcode\b|^execute|^call\b/i, ContractIcon],
	[/^receive/i, ArrowDownIcon],
	[/^(send|transfer|payments?)\b/i, SendIcon],
	[/token|^mint/i, CoinsIcon],
	[/group/i, GroupIcon],
	[/^(deposit|withdraw)/i, BankIcon],
]

const BY_MODULE: [string, Icon][] = [
	['injective.evm', CodeIcon],
	['cosmwasm', ContractIcon],
	['injective.exchange', StockIcon],
	['ibc', BridgeIcon],
]

/**
 * The icon of an action, by its names (labels, or an EVM method's name), the best first: "Run 3 messages" says nothing,
 * its first message's label does. When none does, its message's type decides.
 */
export function txIcon(names: string | (string | undefined)[], type = ''): Icon {
	for (const name of [names].flat()) {
		// An EVM method's name in words: "claimRewards" → "claim Rewards".
		const words = (name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
		const found = BY_WORDS.find(([pattern]) => pattern.test(words))
		if (found) return found[1]
	}
	return BY_MODULE.find(([module]) => type.replace(/^\//, '').startsWith(module))?.[1] ?? FileIcon
}
