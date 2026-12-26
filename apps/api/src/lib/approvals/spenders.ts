// The contracts this app itself asks people to approve, with their names. Each pair of a token the account holds and one
// of these is checked even when no approval shows in the account's scanned transactions: one given by a signature (EIP-2612,
// Permit2) or longer ago than the scan reaches. Sources: docs/research/choice.md (v2 EVM table), memes.md §1.2,
// nfts.md (Seaport), apps/web/src/lib/bridge/cctp.ts (Circle on Injective).
import { getAddress, type Hex } from 'viem'
import { PERMIT2 } from './events'

type Known = { address: Hex; name: string; erc20?: boolean; permit2?: boolean; operator?: boolean }

const KNOWN: Known[] = [
	{ address: PERMIT2, name: 'Permit2', erc20: true },
	{ address: '0xa705d0D5f549Af25024038dc575E3074B9Bd37c9', name: 'Choice’s aggregator', erc20: true, permit2: true },
	{ address: '0x1671D399aEB7342994ecE31787306eCf79F35A33', name: 'Choice’s old aggregator', erc20: true, permit2: true },
	{ address: '0xDF242D1937Cfaf2F3f5245CFBd5A8F2012cda856', name: 'Choice’s Universal Router', erc20: true, permit2: true },
	{ address: '0xe9Bc816a9aBbF49c47c3540f77650ceaEF5B95e0', name: 'Choice’s router', erc20: true, permit2: true },
	{ address: '0x97Bd3c29ad3826bcA9f548847f3734B10751841F', name: 'Choice’s CL positions', permit2: true, operator: true },
	{ address: '0x71d7F1F1Ae268130cFe7c48348343507Cb2700EE', name: 'Choice’s Bin positions', permit2: true, operator: true },
	{ address: '0xB67dd13b30ed21310be170968301eF83827B1Cad', name: 'Choice’s vault' },
	{ address: '0x1333692eB905823df110762525c26f7489BB9300', name: 'sprout.fun', erc20: true },
	{ address: '0xd948740da926e8908a08414879490d0d8f96d463', name: 'sprout.fun (older)', erc20: true },
	{ address: '0xebf62508f322137ee0986935ee3b4a60a3f0d227', name: 'sprout.fun (legacy)', erc20: true },
	{ address: '0x6a00c8Cb5Fb5aAac9C91A2649bd42a26Ca3dEeE1', name: 'runup.fun' },
	{ address: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d', name: 'Circle’s bridge (CCTP)', erc20: true },
	{ address: '0x0000000000000068F116a894984e2DB1123eB395', name: 'Talis (Seaport)', erc20: true, operator: true },
	{ address: '0x0000000088827d2d103ee2d9A6b781773AE03FfB', name: 'wINJ' },
].map((k) => ({ ...k, address: getAddress(k.address) }))

const byAddress = new Map(KNOWN.map((k) => [k.address.toLowerCase(), k]))

/** The name of a contract this app knows. */
export const knownName = (address: string) => byAddress.get(address.toLowerCase())?.name

/** Spenders to check every held ERC-20 against: directly, and through Permit2. */
export const ERC20_SPENDERS = KNOWN.filter((k) => k.erc20).map((k) => k.address)
export const PERMIT2_SPENDERS = KNOWN.filter((k) => k.permit2).map((k) => k.address)
/** Operators to check every held NFT collection against. */
export const OPERATORS = KNOWN.filter((k) => k.operator).map((k) => k.address)
