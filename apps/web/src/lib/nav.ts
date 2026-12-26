import ArrowLeftRightIcon from '$lib/icons/arrow-left-right-line.svelte'
import CandlestickChartIcon from '$lib/icons/stock-line.svelte'
import CoinIcon from '$lib/icons/copper-coin-line.svelte'
import CombineIcon from '$lib/icons/git-merge-line.svelte'
import CompassIcon from '$lib/icons/compass-3-line.svelte'
import ConvertIcon from '$lib/icons/swap-box-line.svelte'
import FlameIcon from '$lib/icons/fire-line.svelte'
import GovernmentIcon from '$lib/icons/government-line.svelte'
import HandCoinIcon from '$lib/icons/hand-coin-line.svelte'
import HoldersIcon from '$lib/icons/group-line.svelte'
import ImageIcon from '$lib/icons/image-line.svelte'
import LayersIcon from '$lib/icons/stack-line.svelte'
import ListCheckIcon from '$lib/icons/list-check-2.svelte'
import MoveIcon from '$lib/icons/folder-transfer-line.svelte'
import RepeatIcon from '$lib/icons/swap-line.svelte'
import RocketIcon from '$lib/icons/rocket-line.svelte'
import SendIcon from '$lib/icons/send-plane-line.svelte'
import ShieldIcon from '$lib/icons/shield-check-line.svelte'
import WalletIcon from '$lib/icons/wallet-3-line.svelte'

// The app's sections, in sidebar order. Each path is a SvelteKit route under src/routes, except `external` items: another
// site, opened in a new tab. `about`: what else people call it, for the search (⌘K).
export type NavItem = { href: string; label: string; icon: typeof WalletIcon; external?: boolean; about?: string }
export type NavGroup = { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
	{
		label: 'Trade',
		items: [
			{ href: '/swap', label: 'Swap', icon: RepeatIcon, about: 'trade exchange buy sell limit order spot' },
			{ href: '/perps', label: 'Perps', icon: CandlestickChartIcon, about: 'perpetual futures leverage long short rfq truecurrent' },
			{ href: '/memes', label: 'Meme coins', icon: RocketIcon, about: 'sprout runup launchpad pump' },
			// Talis's listings can only be read on talis.art, so NFTs are bought and sold there.
			{ href: 'https://app.talis.art/?chain=injective', label: 'NFTs', icon: ImageIcon, external: true, about: 'talis art collection' },
		],
	},
	{
		label: 'Earn',
		items: [
			{ href: '/stake', label: 'Stake', icon: LayersIcon, about: 'delegate validator rewards liquid staking hinj yinj' },
			{ href: '/lend', label: 'Lend & Borrow', icon: HandCoinIcon, about: 'hydro supply loan' },
			{ href: '/buyback', label: 'Community BuyBack', icon: FlameIcon, about: 'burn auction' },
		],
	},
	{
		label: 'Move',
		items: [
			{ href: '/bridge', label: 'Bridge', icon: ArrowLeftRightIcon, about: 'ethereum solana ibc deposit withdraw' },
			{ href: '/consolidate', label: 'Consolidate', icon: CombineIcon, about: 'onboard many chains to injective' },
		],
	},
	{
		label: 'Tools',
		items: [
			{ href: '/multisend', label: 'Multisend', icon: SendIcon, about: 'airdrop batch bulk csv send to many' },
			{ href: '/approvals', label: 'Approvals', icon: ShieldIcon, about: 'authz grants allowance revoke permission evm approval fee grant' },
			{ href: '/create-token', label: 'Create token', icon: CoinIcon, about: 'tokenfactory mint burn issue' },
			{ href: '/holders', label: 'Token holders', icon: HoldersIcon, about: 'snapshot csv airdrop list' },
			{ href: '/balances', label: 'Balance checker', icon: ListCheckIcon, about: 'many addresses batch csv' },
			{ href: '/move-wallet', label: 'Move wallet', icon: MoveIcon, about: 'send everything all assets sweep new address' },
			{ href: '/converter', label: 'Converter', icon: ConvertIcon, about: 'address inj 0x unit wei hex base64 timestamp denom' },
		],
	},
]

// Above the groups: the portfolio (the home page), the explorer and governance.
export const TOP: NavItem[] = [
	{ href: '/', label: 'Portfolio', icon: WalletIcon, about: 'home net worth balances tokens nfts' },
	{ href: '/explorer', label: 'Explorer', icon: CompassIcon, about: 'blocks transactions analytics stats network' },
	{ href: '/governance', label: 'Governance', icon: GovernmentIcon, about: 'proposals vote' },
]
