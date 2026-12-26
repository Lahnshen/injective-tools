// Off-chain signatures: no transaction, nothing on chain. EIP-191 personal_sign (sign-in messages) from EVM wallets and
// the dev key; ADR-036 signArbitrary from Keplr/Leap. Like tx.ts for transactions, this is the one place the app asks a
// wallet to sign something.
import * as evm from '$lib/bridge/wallet.svelte'
import { CHAIN_ID } from '$lib/injective/config'
import { UserRejected } from '$lib/injective/tx'
import { cosmosProvider } from './cosmos'
import { wallet, walletMessage, type Hex } from './wallet.svelte'

/** EIP-191 personal_sign of a UTF-8 message, by the connected EVM account. */
export async function signEvmMessage(message: string): Promise<Hex> {
	const from = evmAccount()
	if (wallet.kind === 'dev') return (await devSigner()).signDevMessage(message)
	return withWalletErrors(async () => {
		checkAccount(from)
		return evm.personalSign(message)
	})
}

/** ADR-036 signArbitrary from Keplr or Leap: the base64 signature and the signer's public key (base64). */
export async function signCosmosArbitrary(message: string): Promise<{ signature: string; pubKey: string }> {
	const { kind, injectiveAddress } = wallet
	if ((kind !== 'keplr' && kind !== 'leap') || !injectiveAddress) throw new Error('Connect Keplr or Leap first.')
	const provider = cosmosProvider(kind) as unknown as
		| { signArbitrary(chainId: string, signer: string, data: string): Promise<{ signature: string; pub_key: { value: string } }> }
		| undefined
	if (!provider?.signArbitrary) throw new Error('This wallet can’t sign messages. Update it, or use another wallet.')
	try {
		const signed = await provider.signArbitrary(CHAIN_ID, injectiveAddress, message)
		return { signature: signed.signature, pubKey: signed.pub_key.value }
	} catch (err) {
		if (/reject|denied|cancel/i.test(String((err as Error)?.message ?? err))) throw new UserRejected()
		throw err
	}
}

function evmAccount(): Hex {
	if ((wallet.kind !== 'evm' && wallet.kind !== 'dev') || !wallet.evmAddress) throw new Error(wallet.kind ? 'Connect an EVM wallet (MetaMask, Rabby…) to sign this.' : 'Connect a wallet first.')
	return wallet.evmAddress
}

function checkAccount(from: Hex) {
	if (evm.wallet.address?.toLowerCase() !== from.toLowerCase()) throw new Error('Your wallet switched accounts. Check the account, then try again.')
}

async function devSigner() {
	if (!import.meta.env.DEV) throw new Error('The dev key exists only in development.')
	return import('$lib/wallet/dev')
}

async function withWalletErrors<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run()
	} catch (err) {
		const message = walletMessage(err)
		if (message === undefined) throw new UserRejected()
		throw new Error(((err as { shortMessage?: string }).shortMessage ?? message).split('\n')[0])
	}
}
