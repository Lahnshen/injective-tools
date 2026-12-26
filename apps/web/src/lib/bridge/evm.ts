import type { Hex } from './api'

// ---- ABI encoding for the few calls the bridge makes ---------------------------------------------

const word = (value: bigint | number) => BigInt(value).toString(16).padStart(64, '0')
const address = (value: string) => value.slice(2).toLowerCase().padStart(64, '0')
const bytes = (value: Hex) => {
  const hex = value.slice(2)
  return word(hex.length / 2) + hex.padEnd(Math.ceil(hex.length / 64) * 64, '0')
}

export type Burn = { amount: bigint; destinationDomain: number; mintRecipient: Hex; burnToken: Hex; maxFee: bigint; minFinalityThreshold: number }
// destinationCaller is always zero: anyone (our relayer, Circle's forwarder, the recipient) may finish the transfer.
const burnArgs = (b: Burn) =>
  word(b.amount) + word(b.destinationDomain) + address(b.mintRecipient) + address(b.burnToken) + word(0) + word(b.maxFee) + word(b.minFinalityThreshold)

// Circle's Forwarding Service hook (v0): Circle mints on the destination chain for a fee. To Solana it can also create the
// recipient's USDC account first, given the wallet (`setupFor`, 32 bytes hex). https://developers.circle.com/cctp/concepts/forwarding-service
export function forwardHook(setupFor?: Hex): Hex {
  const magic = '636374702d666f7277617264'.padEnd(48, '0') // "cctp-forward" in 24 bytes
  if (!setupFor) return `0x${magic}${'0'.repeat(16)}` // version 0, no extra data
  return `0x${magic}00000000${'00000021'}01${setupFor.slice(2)}` // version 0, 33 bytes: create the account, for this owner
}

export const encode = {
  approve: (spender: Hex, amount: bigint): Hex => `0x095ea7b3${address(spender)}${word(amount)}`,
  allowance: (owner: Hex, spender: Hex): Hex => `0xdd62ed3e${address(owner)}${address(spender)}`,
  balanceOf: (owner: Hex): Hex => `0x70a08231${address(owner)}`,
  // TokenMessengerV2
  depositForBurn: (b: Burn): Hex => `0x8e0250ee${burnArgs(b)}`,
  depositForBurnWithHook: (b: Burn, hookData: Hex): Hex => `0x779b432d${burnArgs(b)}${word(8 * 32)}${bytes(hookData)}`,
  // MessageTransmitterV2
  receiveMessage: (message: Hex, attestation: Hex): Hex => {
    const encoded = bytes(message)
    return `0x57ecfd28${word(64)}${word(64 + encoded.length / 2)}${encoded}${bytes(attestation)}`
  },
}

// ---- USDC amounts (6 decimals) --------------------------------------------------------------------

export function parseUsdc(value: string): bigint | undefined {
  const match = /^(\d*)\.?(\d{0,6})$/.exec(value)
  if (!match || !/\d/.test(value)) return
  return BigInt(match[1] || '0') * 1_000_000n + BigInt(match[2]!.padEnd(6, '0'))
}

// Plain decimal string, e.g. for inputs: 1234.5
export function usdcString(units: bigint) {
  const fraction = (units % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')
  return `${units / 1_000_000n}${fraction ? `.${fraction}` : ''}`
}

// For display: 1,234.50 (at least `decimals` digits, more when needed, up to 6)
export function formatUsdc(units: bigint, decimals = 2) {
  const fraction = (units % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '').padEnd(decimals, '0')
  return `${(units / 1_000_000n).toLocaleString('en-US')}${fraction ? `.${fraction}` : ''}`
}

export const formatAmount = (amount?: string, decimals = 2) => {
  const units = amount === undefined ? undefined : parseUsdc(amount)
  return units === undefined ? '—' : formatUsdc(units, decimals)
}

// ---- Any token's amounts ----------------------------------------------------------------------------

export function parseAmount(value: string, decimals: number): bigint | undefined {
  const match = /^(\d*)\.?(\d*)$/.exec(value)
  if (!match || !/\d/.test(value) || match[2]!.length > decimals) return
  return BigInt(match[1] || '0') * 10n ** BigInt(decimals) + BigInt(match[2]!.padEnd(decimals, '0') || '0')
}

export function amountString(units: bigint, decimals: number) {
  const base = 10n ** BigInt(decimals)
  const fraction = (units % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${units / base}${fraction ? `.${fraction}` : ''}`
}

// For display: 2 decimals from 1,000 up, else 6 significant digits, rounded to the nearest.
export function formatToken(units: bigint, decimals: number) {
  const n = Number(amountString(units, decimals))
  return n.toLocaleString('en-US', n >= 1000 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 6 })
}
// The same digits, rounded down: for a minimum received, which must never read more than what's sure to arrive.
export function formatTokenDown(units: bigint, decimals: number) {
  const [whole, fraction = ''] = amountString(units, decimals).split('.')
  let kept = fraction.slice(0, 2)
  if (whole!.length < 4) {
    // The fraction digits that fit in 6 significant ones: a whole part's digits count (not a lone 0), then the
    // fraction's from its first non-zero one.
    const lead = whole === '0' ? fraction.search(/[1-9]|$/) : 0
    kept = fraction.slice(0, Math.max(0, lead + 6 - (whole === '0' ? 0 : whole!.length)))
  }
  return formatToken(amountToUnits(`${whole}.${kept}`, decimals), decimals)
}
const amountToUnits = (value: string, decimals: number) => parseAmount(value.replace(/\.$/, ''), decimals)!

// ---- Addresses ------------------------------------------------------------------------------------

export const short = (value?: string) => (!value ? '' : value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value)
