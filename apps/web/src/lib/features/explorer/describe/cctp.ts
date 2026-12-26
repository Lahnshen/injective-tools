// Circle's bridge (CCTP v2), read from its calls: USDC burned here to be minted on another network, and USDC minted here
// that was burned on one. Both are said as what they are to people: USDC that goes from one network to another.
import { decodeFunctionData, getAddress, hexToBigInt, hexToNumber, isAddressEqual, parseAbi, slice, type Address, type Hex } from 'viem'
import { CIRCLE, NETWORKS } from '$lib/bridge/circle'
import { USDC_DENOM } from '$lib/injective/config'
import { address, amount, text, value } from './parts'
import type { Part } from './types'

const abi = parseAbi([
	'function depositForBurn(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold)',
	'function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)',
	'function receiveMessage(bytes message, bytes attestation)',
])

/**
 * `amount`: what leaves, or what arrives (Circle's fee taken off). `fee`: what Circle keeps, at most when it leaves.
 * `to`: who gets it, when that's an EVM address (Solana's aren't).
 */
export type BridgeCall = { kind: 'bridge-out' | 'bridge-in'; network: string; amount: bigint; fee: bigint; to?: Address }

const networkOf = (domain: number) => NETWORKS[domain] ?? 'another network'

/** The EVM address a 32-byte field holds. */
const evmAddress = (word: Hex): Address | undefined => (/^0x0{24}(?!0{40})/.test(word) ? getAddress(slice(word, 12)) : undefined)

/** A call to Circle's contracts, read; undefined when it's to something else, or no transfer of USDC. */
export function bridgeCall({ to, input }: { to?: string | null; input: Hex }): BridgeCall | undefined {
	const target = to?.toLowerCase()
	if (target !== CIRCLE.tokenMessenger.toLowerCase() && target !== CIRCLE.messageTransmitter.toLowerCase()) return
	try {
		const call = decodeFunctionData({ abi, data: input })
		if (call.functionName !== 'receiveMessage') {
			const [amount, domain, recipient, , , fee] = call.args
			return { kind: 'bridge-out', network: networkOf(domain), amount, fee, to: evmAddress(recipient) }
		}
		// Circle's message: 148 bytes on its way (from which network, to which contract), then what was burned and for whom.
		const at = (from: number, bytes = 32) => slice(call.args[0], from, from + bytes, { strict: true })
		const receiver = evmAddress(at(76))
		if (!receiver || !isAddressEqual(receiver, CIRCLE.tokenMessenger)) return
		const fee = hexToBigInt(at(312))
		return { kind: 'bridge-in', network: networkOf(hexToNumber(at(4, 4))), amount: hexToBigInt(at(216)) - fee, fee, to: evmAddress(at(184)) }
	} catch {
		return undefined
	}
}

/** What the call does, in a sentence. */
export const bridgeSummary = (call: BridgeCall): Part[] =>
	call.kind === 'bridge-out'
		? [text('Bridge '), amount(USDC_DENOM, call.amount), text(' to '), value(call.network)]
		: [text('Bridge '), amount(USDC_DENOM, call.amount), text(' from '), value(call.network), ...(call.to ? [text(' to '), address(call.to)] : [])]
