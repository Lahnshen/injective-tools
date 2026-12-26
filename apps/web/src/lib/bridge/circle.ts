import type { Hex } from './api'

// Circle's CCTP: its contracts, and its numbers for the networks ("domains"). They're written here because the app
// approves USDC to the first contract: the address must not come from the bridge's API.
// developers.circle.com/cctp/references/contract-addresses, …/cctp/concepts/supported-chains-and-domains

/** TokenMessengerV2 burns, MessageTransmitterV2 mints. */
export type Contracts = { tokenMessenger: Hex; messageTransmitter: Hex }

/** The same on every chain but EDGE. */
export const CIRCLE: Contracts = { tokenMessenger: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d', messageTransmitter: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64' }
export const EDGE = 28
export const EDGE_CIRCLE: Contracts = { tokenMessenger: '0x98706A006bc632Df31CAdFCBD43F38887ce2ca5c', messageTransmitter: '0x5b61381Fc9e58E70EfC13a4A97516997019198ee' }

/** The networks' names, by Circle's number. */
export const NETWORKS: Record<number, string> = {
  0: 'Ethereum',
  1: 'Avalanche',
  2: 'OP Mainnet',
  3: 'Arbitrum',
  4: 'Noble',
  5: 'Solana',
  6: 'Base',
  7: 'Polygon',
  8: 'Sui',
  9: 'Aptos',
  10: 'Unichain',
  11: 'Linea',
  12: 'Codex',
  13: 'Sonic',
  14: 'World Chain',
  15: 'Monad',
  16: 'Sei',
  17: 'BNB Smart Chain',
  18: 'XDC',
  19: 'HyperEVM',
  21: 'Ink',
  22: 'Plume',
  25: 'Starknet',
  26: 'Arc',
  27: 'Stellar',
  [EDGE]: 'EDGE',
  29: 'Injective',
  30: 'Morph',
  31: 'Pharos',
  32: 'Cronos',
  33: 'Plasma',
  37: 'X Layer',
}
