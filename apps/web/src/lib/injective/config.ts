import { getNetworkEndpoints, Network } from '@injectivelabs/networks'

// Injective mainnet, official endpoints only (InjectiveLabs' sentry nodes). Override any of them with VITE_* env vars.
// Each variable is read by its full name: reading import.meta.env as an object makes Vite inline every VITE_* variable
// into the bundle, the development key included.
const official = getNetworkEndpoints(Network.Mainnet)

export const CHAIN_ID = 'injective-1'
export const EVM_CHAIN_ID = 1776

export const ENDPOINTS = {
	/** Cosmos REST (LCD). */
	lcd: (import.meta.env.VITE_LCD_URL as string | undefined) || official.rest,
	/** Chain gRPC-web, for sdk-ts ChainGrpc* clients. */
	grpc: (import.meta.env.VITE_GRPC_URL as string | undefined) || official.grpc,
	/** Indexer (exchange API) gRPC-web, for sdk-ts IndexerGrpc* clients. */
	indexer: (import.meta.env.VITE_INDEXER_URL as string | undefined) || official.indexer,
	/** Tendermint RPC. */
	tm: official.rpc,
	/** Injective EVM JSON-RPC (chain 1776). */
	evmRpc: (import.meta.env.VITE_EVM_RPC_URL as string | undefined) || 'https://sentry.evm-rpc.injective.network/',
}

export const INJ_DENOM = 'inj'
export const INJ_DECIMALS = 18
/** Native USDC (Circle CCTP, an Injective EVM ERC-20, 6 decimals): Injective's main stable. */
export const USDC_DENOM = 'erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'

/** A transaction (Cosmos or EVM) in the app's own explorer (routes/explorer). */
export const txUrl = (hash: string) => `/explorer/tx/0x${hash.replace(/^0x/i, '').toLowerCase()}`
/** Uniswap's canonical Permit2, on Injective EVM: contracts take ERC-20s through it (Choice's do), each for an amount and a time. */
export const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'

/** An EVM address on Blockscout. */
export const evmAddressUrl = (address: string) => `https://blockscout.injective.network/address/${address}`
export const accountUrl = (address: string) => `/explorer/address/${address}`

/** A network a Cosmos transaction can go to. The app runs on mainnet; only Multisend can also go to testnet, to try it. */
export type Net = {
	id: 'mainnet' | 'testnet'
	chainId: string
	/** Cosmos REST. */
	lcd: string
	/** Chain gRPC-web. */
	grpc: string
	/** A transaction's page on an explorer. */
	txUrl: (hash: string) => string
}

export const MAINNET: Net = { id: 'mainnet', chainId: CHAIN_ID, lcd: ENDPOINTS.lcd, grpc: ENDPOINTS.grpc, txUrl }

const testnet = getNetworkEndpoints(Network.Testnet)
export const TESTNET: Net = {
	id: 'testnet',
	chainId: 'injective-888',
	lcd: testnet.rest,
	grpc: testnet.grpc,
	txUrl: (hash) => `https://testnet.injscan.com/transaction/${hash}`,
}
