// Plain ERC-20s on Injective EVM (the balances store's `evm` list: no bank denom behind them). They move only as EVM
// transactions: transfer(to, amount) on the token contract, sent with sendEvmTx.
import { encodeFunctionData, getAddress, parseAbi, type Hex } from 'viem'

const abi = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])

/** The contract of a token id 'erc20:<0x…>', or undefined for any other denom. */
export const erc20OfDenom = (denom: string): Hex | undefined => (/^erc20:0x[0-9a-fA-F]{40}$/.test(denom) ? getAddress(denom.slice(6)) : undefined)

/** The EVM transaction that sends `amount` base units of the ERC-20 behind `denom` to `to`. */
export function erc20TransferTx(denom: string, to: Hex, amount: bigint): { to: Hex; data: Hex } {
	const token = erc20OfDenom(denom)
	if (!token) throw new Error(`Not an ERC-20: ${denom}`)
	if (amount <= 0n) throw new Error('Enter an amount first.')
	return { to: token, data: encodeFunctionData({ abi, functionName: 'transfer', args: [getAddress(to), amount] }) }
}
