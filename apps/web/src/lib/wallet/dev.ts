// Development only: the private key in VITE_DEV_PRIVATE_KEY signs everything, so pages can be tested end to end without
// a browser wallet. Import this module only behind `import.meta.env.DEV` (dynamically), so production builds leave it
// out. The key stays in this module: never log it, never put it in state.
import { PrivateKey } from '@injectivelabs/sdk-ts'
import { createWalletClient, defineChain, http, publicActions, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { ENDPOINTS, EVM_CHAIN_ID } from '$lib/injective/config'

/**
 * A string every bundle with this module contains (it is in devKey()'s error message, which can't be tree-shaken away).
 * The production server (apps/api/src/static.ts) refuses to serve a build whose scripts contain it: the key itself is
 * inlined as a bare string and can't be recognized. Keep it in step with DEV_WALLET_SIGNS there.
 */
const DEV_WALLET_MARKER = 'injective-tools/dev-wallet-module'

const raw = ((import.meta.env.VITE_DEV_PRIVATE_KEY as string | undefined) ?? '').trim().replace(/^0x/, '')
let key: PrivateKey | undefined

export function devKey(): PrivateKey {
	if (!raw) throw new Error(`Set VITE_DEV_PRIVATE_KEY in apps/web/.env.development.local to use the dev key (${DEV_WALLET_MARKER}).`)
	if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error('VITE_DEV_PRIVATE_KEY must be a private key: 64 hex characters.')
	return (key ??= PrivateKey.fromHex(raw))
}

const injectiveEvm = defineChain({
	id: EVM_CHAIN_ID,
	name: 'Injective EVM',
	nativeCurrency: { name: 'Injective', symbol: 'INJ', decimals: 18 },
	rpcUrls: { default: { http: [ENDPOINTS.evmRpc] } },
})

/** EIP-191 personal_sign from the dev key (see $lib/wallet/sign.ts). */
export async function signDevMessage(message: string): Promise<Hex> {
	devKey()
	return privateKeyToAccount(`0x${raw}`).signMessage({ message })
}

// Sends on Injective EVM from the dev key and waits for the receipt. Gas is estimated with headroom: Injective's
// estimates run short (as the bridge found).
export async function sendDevEvmTx(tx: { to: Hex; data?: Hex; value?: bigint; gas?: bigint }) {
	devKey()
	const account = privateKeyToAccount(`0x${raw}`)
	const client = createWalletClient({ account, chain: injectiveEvm, transport: http(ENDPOINTS.evmRpc) }).extend(publicActions)
	const call = { account, to: tx.to, data: tx.data, value: tx.value }
	const gas = tx.gas ?? ((await client.estimateGas(call)) * 3n) / 2n
	const hash = await client.sendTransaction({ ...call, gas })
	const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 })
	if (receipt.status !== 'success') throw new Error('The transaction reverted on Injective EVM.')
	return { txHash: hash, height: Number(receipt.blockNumber) }
}
