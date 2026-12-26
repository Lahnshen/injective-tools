// One connected account for all of Injective: the same key is inj1… on the Cosmos side and 0x… on Injective EVM.
//   evm   — an EIP-1193 wallet found with EIP-6963 (MetaMask, Rabby, OKX…), reused from the bridge ($lib/bridge/wallet.svelte).
//           Cosmos-side txs are signed as EIP-712 typed data; EVM txs go to chain 1776.
//   keplr / leap — Cosmos wallets (SIGN_MODE_DIRECT). EVM txs are not available with these.
//   dev   — a private key from VITE_DEV_PRIVATE_KEY, only in `vite dev`, for end-to-end testing.
import { untrack } from 'svelte'
import { bech32Decode, bech32Encode } from '$lib/bridge/bech32'
import * as evm from '$lib/bridge/wallet.svelte'
import { COSMOS_WALLETS, cosmosKey, cosmosProvider, type CosmosKind } from './cosmos'

export type WalletKind = 'evm' | 'keplr' | 'leap' | 'dev'
export type Hex = `0x${string}`

export const wallet = $state({
	kind: undefined as WalletKind | undefined,
	/** Display name and icon of the wallet app. */
	name: '',
	icon: undefined as string | undefined,
	/** inj1… address of the connected account. */
	injectiveAddress: undefined as string | undefined,
	/** 0x… address of the same account. */
	evmAddress: undefined as Hex | undefined,
	/** The wallet picker dialog is open. */
	picking: false,
	connecting: false,
})

export const connected = () => !!wallet.injectiveAddress

/** Whether the "Dev key" wallet exists: only in `vite dev` with VITE_DEV_PRIVATE_KEY set; always false in production builds. */
export const devKeyEnabled: boolean = import.meta.env.DEV && !!import.meta.env.VITE_DEV_PRIVATE_KEY

/** Opens the wallet picker dialog. */
export function openWalletPicker() {
	wallet.picking = true
}

/**
 * A short message for a failed wallet request, or undefined when the user cancelled it (show nothing then). Covers EVM
 * wallets (the bridge's rules) and Keplr/Leap ("Request rejected").
 */
export const walletMessage = (err: unknown): string | undefined => evm.walletError(err)

/** Connects a wallet; `id` is the EIP-6963 rdns for kind 'evm'. Throws on failure (see walletMessage). */
export async function connect(kind: WalletKind, id?: string): Promise<void> {
	wallet.connecting = true
	try {
		if (kind === 'evm') await connectEvm(id)
		else if (kind === 'dev') await connectDev()
		else await connectCosmos(kind)
		save({ kind, id: kind === 'evm' ? id : undefined })
		wallet.picking = false
	} finally {
		wallet.connecting = false
	}
}

export function disconnect() {
	const was = wallet.kind
	clear()
	save(undefined)
	// One EVM wallet for the app and the Bridge/Onboard pages: disconnecting here disconnects it there too.
	if (was === 'evm') evm.disconnect()
}


function setAccount(kind: WalletKind, name: string, icon: string | undefined, evmAddress: string | undefined) {
	wallet.kind = kind
	wallet.name = name
	wallet.icon = icon
	wallet.evmAddress = evmAddress as Hex | undefined
	wallet.injectiveAddress = evmAddress ? injectiveAddressOf(evmAddress) : undefined
}

// The account's two forms are the same 20 bytes: 0x hex on the EVM side, bech32 'inj' on the Cosmos side. Converted
// here rather than with sdk-ts, which would put that whole library on every page (this module is in the root layout).
function injectiveAddressOf(evmAddress: string): string {
	const hex = evmAddress.replace(/^0x/i, '')
	if (!/^[0-9a-f]{40}$/i.test(hex)) throw new Error(`Not an EVM address: ${evmAddress}`)
	return bech32Encode('inj', Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16)))
}

/** The 0x form (lowercase) of an inj1… address. */
function evmAddressOf(injectiveAddress: string): Hex {
	const decoded = bech32Decode(injectiveAddress)
	if (decoded?.bytes.length !== 20) throw new Error(`Not an Injective address: ${injectiveAddress}`)
	return `0x${Array.from(decoded.bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

function clear() {
	stopCosmosListener()
	wallet.kind = wallet.injectiveAddress = wallet.evmAddress = wallet.icon = undefined
	wallet.name = ''
}

// The wallet used last (kind, and the EIP-6963 id for EVM wallets), to reconnect on the next visit without a prompt.
const STORAGE_KEY = 'hub-wallet'
type Saved = { kind: WalletKind; id?: string }

function saved(): Saved | undefined {
	try {
		const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Saved | null
		return value && typeof value.kind === 'string' ? value : undefined
	} catch {
		return undefined
	}
}

function save(value: Saved | undefined) {
	try {
		if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
		else localStorage.removeItem(STORAGE_KEY)
	} catch {
		// Storage blocked: the wallet is just not remembered.
	}
}


async function connectEvm(id: string | undefined) {
	if (!id || !evm.wallet.available.some((w) => w.id === id)) throw new Error('That wallet is no longer available. Reload the page and try again.')
	await evm.connect(id)
	if (!evm.wallet.address) throw new Error('Your wallet gave no account. Unlock it and try again.')
	stopCosmosListener()
	useEvmAccount(evm.wallet.address)
}

function useEvmAccount(address: Hex | undefined) {
	const app = evm.wallet.connected
	setAccount('evm', app?.name ?? 'Browser wallet', app?.icon, address)
}

// The app follows the bridge's EVM wallet: another account picked in MetaMask/Rabby becomes the app's, a wallet
// disconnected there is disconnected here. When nothing is connected here yet, a wallet the bridge reconnected on load
// (or connected on the Bridge pages) becomes the app's too, unless the app was last used with Keplr/Leap/dev.
// Only changes on the bridge's side run this (the app's own state is read untracked).
$effect.root(() => {
	$effect(() => {
		const id = evm.wallet.connected?.id
		const address = evm.wallet.address
		untrack(() => followBridge(id, address))
	})
})

function followBridge(id: string | undefined, address: Hex | undefined) {
	if (wallet.kind === 'evm') {
		if (!id) return void (clear(), save(undefined))
		// A locked wallet gives no account for now: shown as disconnected until it's unlocked.
		useEvmAccount(address)
		save({ kind: 'evm', id })
	} else if (!wallet.kind && id && address) {
		const last = saved()
		if (last && last.kind !== 'evm') return
		useEvmAccount(address)
		save({ kind: 'evm', id })
	}
}


// Their icon, when the same extension also announced itself as an EVM wallet (both do).
const cosmosIcon = (kind: CosmosKind) => evm.wallet.available.find((w) => w.name.toLowerCase().includes(kind))?.icon

async function connectCosmos(kind: CosmosKind) {
	const key = await cosmosKey(kind)
	setAccount(kind, COSMOS_WALLETS[kind].name, cosmosIcon(kind), evmAddressOf(key.bech32Address))
	listenCosmos(kind)
}

// Another account picked in Keplr/Leap: read it again (no prompt, the site is already enabled).
let stopCosmosListener = () => {}
function listenCosmos(kind: CosmosKind) {
	stopCosmosListener()
	const event = `${kind}_keystorechange`
	const onChange = () => {
		if (wallet.kind !== kind) return
		cosmosKey(kind)
			.then((key) => setAccount(kind, COSMOS_WALLETS[kind].name, cosmosIcon(kind), evmAddressOf(key.bech32Address)))
			.catch(() => disconnect())
	}
	window.addEventListener(event, onChange)
	stopCosmosListener = () => {
		window.removeEventListener(event, onChange)
		stopCosmosListener = () => {}
	}
}

// Extensions inject their provider as the page loads, some only after it: try a few times.
function restoreCosmos(kind: CosmosKind, attempt = 0) {
	if (wallet.kind) return
	if (!cosmosProvider(kind)) return void (attempt < 4 && setTimeout(() => restoreCosmos(kind, attempt + 1), 400 * (attempt + 1)))
	connectCosmos(kind).catch(() => {})
}


// Inside `if (import.meta.env.DEV)` so production builds drop the dev module entirely.
async function connectDev() {
	if (import.meta.env.DEV) {
		const { devKey } = await import('./dev')
		const address = devKey().toHex()
		stopCosmosListener()
		return setAccount('dev', 'Dev key', undefined, address)
	}
	throw new Error('The dev key exists only in development.')
}


// Reconnects the wallet used last, without a prompt. EVM wallets: the bridge reconnects its own, and followBridge picks it up.
function restore() {
	const last = saved()
	if (last?.kind === 'keplr' || last?.kind === 'leap') restoreCosmos(last.kind)
	else if (last?.kind === 'dev' && devKeyEnabled) connect('dev').catch(() => save(undefined))
}
restore()
