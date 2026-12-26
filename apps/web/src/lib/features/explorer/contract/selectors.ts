// What a contract's bytecode tells without its source: the functions its dispatcher compares the call's selector with, the
// contract an EIP-1167 clone forwards to, the address in a proxy's storage slot, and whether its functions are all of a
// token standard's (then that standard's ABI reads and writes it).
import { erc20Abi, erc721Abi, getAddress, toFunctionSelector, type Abi, type AbiFunction, type Hex } from 'viem'

const PUSH1 = 0x60
const PUSH3 = 0x62
const PUSH4 = 0x63
const PUSH32 = 0x7f
const EQ = 0x14
const SUB = 0x03
const XOR = 0x18

/** Where the opcode after the one at `i` starts: past its push data. */
const next = (code: Uint8Array, i: number) => {
	const op = code[i]!
	return i + 1 + (op >= PUSH1 && op <= PUSH32 ? op - PUSH1 + 1 : 0)
}

function bytes(code: Hex): Uint8Array {
	const hex = code.slice(2)
	const out = new Uint8Array(hex.length >> 1)
	for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
	return out
}

/**
 * The 4-byte selectors a contract's dispatcher compares with, in the order they appear: a PUSH4 followed (right after, or
 * one opcode later) by EQ, or by SUB or XOR as some compilers compare. A PUSH3 is a selector whose first byte is zero.
 */
export function bytecodeSelectors(code: Hex): string[] {
	const ops = bytes(code)
	const found = new Set<string>()
	for (let i = 0; i < ops.length; i = next(ops, i)) {
		const op = ops[i]!
		if (op !== PUSH4 && op !== PUSH3) continue
		const size = op - PUSH1 + 1
		if (i + size >= ops.length) break
		let j = next(ops, i)
		for (let k = 0; k < 2 && j < ops.length; k++, j = next(ops, j)) {
			const cmp = ops[j]
			if (cmp === EQ || cmp === SUB || cmp === XOR) {
				let hex = ''
				for (let b = 1; b <= size; b++) hex += ops[i + b]!.toString(16).padStart(2, '0')
				const selector = `0x${hex.padStart(8, '0')}`
				// 0xffffffff is a mask, not a function.
				if (selector !== '0xffffffff') found.add(selector)
				break
			}
		}
	}
	return [...found]
}

const CLONE = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/i

/** The contract an EIP-1167 minimal proxy forwards every call to; undefined for any other code. */
export function cloneTarget(code: Hex): Hex | undefined {
	const m = CLONE.exec(code)
	return m ? getAddress(`0x${m[1]}`) : undefined
}

/** The address held in a storage slot (or returned by a call): its last 20 bytes, when the rest is zero and it isn't 0. */
export function wordAddress(word: Hex | undefined | null): Hex | undefined {
	if (!word || !/^0x[0-9a-f]{64}$/i.test(word)) return
	if (!/^0{24}$/.test(word.slice(2, 26))) return
	const address = word.slice(26)
	return /^0+$/.test(address) ? undefined : getAddress(`0x${address}`)
}

const functionsOf = (abi: Abi) => abi.filter((item): item is AbiFunction => item.type === 'function')

const ERC20_NEEDS = ['name', 'symbol', 'decimals', 'totalSupply', 'balanceOf', 'allowance', 'transfer', 'transferFrom', 'approve']
const ERC721_NEEDS = ['balanceOf', 'ownerOf', 'approve', 'setApprovalForAll', 'transferFrom']

/** The functions of `abi` the contract has; undefined unless it has every one named in `needs`. */
function fit(abi: Abi, needs: string[], selectors: Set<string>): AbiFunction[] | undefined {
	const has = functionsOf(abi).filter((fn) => selectors.has(toFunctionSelector(fn)))
	return needs.every((name) => has.some((fn) => fn.name === name)) ? has : undefined
}

/**
 * An ABI for a contract whose source isn't known, from the selectors in its bytecode: ERC-20's when it has all of
 * ERC-20's functions, else ERC-721's when it has its main ones; only the functions it has.
 */
export function standardAbi(selectors: string[]): { standard: 'ERC-20' | 'ERC-721'; abi: Abi } | undefined {
	const set = new Set(selectors.map((s) => s.toLowerCase()))
	const erc20 = fit(erc20Abi, ERC20_NEEDS, set)
	if (erc20) return { standard: 'ERC-20', abi: erc20 }
	const erc721 = fit(erc721Abi, ERC721_NEEDS, set)
	if (erc721) return { standard: 'ERC-721', abi: erc721 }
	return undefined
}
