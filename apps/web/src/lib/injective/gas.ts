// The INJ every form leaves in the wallet so the user can still pay for the next transaction. One value for the whole
// app: a Max button on any page leaves the same amount behind. 0.01 INJ covers dozens of ordinary transactions
// (an EIP-712 swap or delegate costs about 0.0003 INJ).
import { INJ_DENOM } from './config'

export const GAS_RESERVE = 10n ** 16n // 0.01 INJ

/** The note beside "Available" on a form whose Max keeps GAS_RESERVE (AmountInput's `note`). */
export const GAS_NOTE = '0.01 INJ is kept for fees.'

/** What a form may spend of `balance`: INJ keeps GAS_RESERVE, every other denom is spendable in full. */
export function spendable(denom: string, balance: bigint): bigint
export function spendable(denom: string, balance: bigint | undefined): bigint | undefined
export function spendable(denom: string, balance: bigint | undefined): bigint | undefined {
	if (balance === undefined || denom !== INJ_DENOM) return balance
	return balance > GAS_RESERVE ? balance - GAS_RESERVE : 0n
}
