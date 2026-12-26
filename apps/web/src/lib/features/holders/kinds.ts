// What a holder is, where that's known without asking anyone: a contract (32-byte addresses are CosmWasm contracts; the
// explorer knows some 20-byte ones by name), a module account or an IBC escrow (the explorer's list of names), or an
// address nobody holds the key to. Plain accounts and EVM contracts it doesn't know come back undefined.
import { KNOWN_CONTRACTS } from '../explorer/describe/contracts'
import { knownName } from '../explorer/describe/lookups'
import { parseAccount } from '../portfolio/address'
import { isLongAddress, type Kind } from './holders'

/** Addresses tokens are sent to so nobody can spend them: the zero address and 0x…dEaD. */
const BURNED = new Set(
	['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dEaD'].map((evm) => parseAccount(evm)!.injective),
)

const cache = new Map<string, Kind | null>()

/** What `address` (inj1…) is, where known. Cached: a list of 60,000 is sorted out once. */
export function kindOf(address: string): Kind | undefined {
	let kind = cache.get(address)
	if (kind === undefined) {
		kind = BURNED.has(address) ? 'burned' : isLongAddress(address) || KNOWN_CONTRACTS[address] ? 'contract' : knownName(address) ? 'module' : null
		cache.set(address, kind)
	}
	return kind ?? undefined
}

export const KIND_LABELS: Record<Kind, string> = { contract: 'Contract', module: 'Module', burned: 'Burned' }
