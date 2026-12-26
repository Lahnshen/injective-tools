// Account and contract addresses. Injective writes an account as inj1…, EVM writes the same 20 bytes as 0x…; CosmWasm
// contracts are inj1… too.
import { bytesToHex, getAddress, hexToBytes, isAddress, type Hex } from 'viem'
import { decodeBech32, encodeBech32 } from './bech32'

/**
 * The bytes of an inj1… address with a valid checksum. Lower case only: addresses are cache keys and are compared
 * as strings, so the upper-case spelling bech32 also allows would count as a different address.
 */
function injBytes(s: string): Uint8Array | undefined {
	const decoded = s === s.toLowerCase() ? decodeBech32(s) : undefined
	return decoded?.prefix === 'inj' ? decoded.bytes : undefined
}

/** An account address: inj1…, valid checksum, 20 bytes. */
export const isAccountAddress = (s: string) => injBytes(s)?.length === 20

/** A contract address: inj1…, valid checksum, 20 bytes on Injective (32, CosmWasm's other length, allowed for safety). */
export function isContractAddress(s: string): boolean {
	const length = injBytes(s)?.length
	return length === 20 || length === 32
}

/** The checksummed 0x… of an account given as inj1… or 0x…; undefined when the text is neither. */
export function evmAddressOf(text: string): Hex | undefined {
	if (isAddress(text, { strict: false })) return getAddress(text)
	const bytes = injBytes(text)
	return bytes?.length === 20 ? getAddress(bytesToHex(bytes)) : undefined
}

/** An account given as inj1… or 0x…, in both forms; undefined when the text is neither. */
export function parseAccount(text: string): { evm: Hex; inj: string } | undefined {
	const evm = evmAddressOf(text)
	return evm && { evm, inj: encodeBech32('inj', hexToBytes(evm)) }
}
