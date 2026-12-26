// Keplr and Leap: Cosmos wallets injected as window.keplr / window.leap (Leap copies Keplr's API). They sign Injective's
// Cosmos side with SIGN_DIRECT; neither sends Injective EVM transactions.
import { CHAIN_ID, TESTNET } from '$lib/injective/config'

export type CosmosKind = 'keplr' | 'leap'

type Key = { algo: string; pubKey: Uint8Array; bech32Address: string; isNanoLedger?: boolean }
type SignDoc = { bodyBytes: Uint8Array; authInfoBytes: Uint8Array; chainId: string; accountNumber: unknown }
export type CosmosProvider = {
	enable(chainIds: string | string[]): Promise<void>
	/** Adds a chain the wallet doesn't come with (asks the user). */
	experimentalSuggestChain(info: object): Promise<void>
	getKey(chainId: string): Promise<Key>
	signDirect(
		chainId: string,
		signer: string,
		signDoc: SignDoc,
		options?: { preferNoSetFee?: boolean },
	): Promise<{ signed: { bodyBytes: Uint8Array; authInfoBytes: Uint8Array }; signature: { signature: string } }>
}

export const COSMOS_WALLETS: Record<CosmosKind, { name: string; install: string }> = {
	keplr: { name: 'Keplr', install: 'https://www.keplr.app/get' },
	leap: { name: 'Leap', install: 'https://www.leapwallet.io/download' },
}

export const cosmosProvider = (kind: CosmosKind) => (window as unknown as Partial<Record<CosmosKind, CosmosProvider>>)[kind]

// The account on Injective. enable() asks the user only the first time this site connects.
export async function cosmosKey(kind: CosmosKind): Promise<Key> {
	const p = cosmosProvider(kind)
	if (!p) throw new Error(`${COSMOS_WALLETS[kind].name} isn't installed in this browser.`)
	await p.enable(CHAIN_ID)
	return p.getKey(CHAIN_ID)
}

/** Lets this site use the testnet in the wallet, adding it first when the wallet doesn't have it. Asks the user only the first time. */
export async function enableChain(p: CosmosProvider, chainId: string): Promise<void> {
	try {
		await p.enable(chainId)
	} catch (err) {
		if (chainId !== TESTNET.chainId || /reject|denied|cancel/i.test(String((err as Error)?.message ?? err))) throw err
		await p.experimentalSuggestChain(TESTNET_INFO)
		await p.enable(chainId)
	}
}

const INJ = { coinDenom: 'INJ', coinMinimalDenom: 'inj', coinDecimals: 18 }
const TESTNET_INFO = {
	chainId: TESTNET.chainId,
	chainName: 'Injective Testnet',
	rpc: 'https://testnet.sentry.tm.injective.network',
	rest: TESTNET.lcd,
	bip44: { coinType: 60 },
	bech32Config: {
		bech32PrefixAccAddr: 'inj',
		bech32PrefixAccPub: 'injpub',
		bech32PrefixValAddr: 'injvaloper',
		bech32PrefixValPub: 'injvaloperpub',
		bech32PrefixConsAddr: 'injvalcons',
		bech32PrefixConsPub: 'injvalconspub',
	},
	currencies: [INJ],
	stakeCurrency: INJ,
	feeCurrencies: [{ ...INJ, gasPriceStep: { low: 160_000_000, average: 160_000_000, high: 200_000_000 } }],
	features: ['eth-address-gen', 'eth-key-sign'],
}
