// Account addresses as people type them: inj1… (bech32) or 0x… (EVM). Both are the same 20 bytes on Injective.
// Converted with the bech32 helpers the wallet uses ($lib/bridge/bech32), not sdk-ts, so pages that parse an address
// don't load that library.
import { bytesToHex, getAddress, hexToBytes } from 'viem'
import { bech32Decode, bech32Encode } from '$lib/bridge/bech32'
import { wrongChecksum } from '$lib/bridge/eip55'
import type { Hex } from '$lib/wallet/wallet.svelte'

export type Account = { injective: string; evm: Hex }

/** The bytes behind an inj1… address (as 0x hex), or undefined when it isn't valid bech32 with the inj prefix. */
function bech32Hex(text: string): string | undefined {
	if (!/^inj1[02-9ac-hj-np-z]+$/.test(text)) return
	const decoded = bech32Decode(text) // checks the bech32 checksum; undefined when it's wrong
	return decoded?.prefix === 'inj' ? bytesToHex(decoded.bytes) : undefined
}

/**
 * An account from inj1… or 0x… text (20 bytes), in both forms; undefined when the text isn't one. Good for looking an
 * address up; to send to one, use parseRecipient, which refuses a 0x… whose checksum is wrong.
 */
export function parseAccount(input: string): Account | undefined {
	const text = input.trim()
	if (/^0x[0-9a-fA-F]{40}$/.test(text)) return { injective: bech32Encode('inj', hexToBytes(text as Hex)), evm: getAddress(text) }
	const lower = text.toLowerCase()
	const hex = bech32Hex(lower)
	if (hex?.length === 42) return { injective: lower, evm: getAddress(hex) }
}

/** Someone to send to. An account has both forms; a 32-byte inj1… (a CosmWasm contract: a DAO, a multisig) no `evm`. */
export type Recipient = { inj: string; evm?: Hex }

/** The recipient typed (inj1… or 0x…), or what's wrong with it, in a few words. */
export function parseRecipient(input: string): Recipient | string {
	if (wrongChecksum(input)) return 'Wrong 0x checksum'
	const account = parseAccount(input)
	if (account) return { inj: account.injective, evm: account.evm }
	const lower = input.trim().toLowerCase()
	return bech32Hex(lower)?.length === 66 ? { inj: lower } : 'Not an Injective address'
}
