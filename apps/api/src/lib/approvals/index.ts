// Who can spend from an account, now: every approval found (the account's EVM transactions, the known pairs, Blockscout's
// logs, the CW20 allowances), each read again on chain. Cached 60 s per account; ?fresh=1 reads again, at most once per
// 10 s per account.
import { decodeFunctionResult, encodeFunctionData, erc20Abi, getAddress, parseAbi, type Hex } from 'viem'
import { BLOCKSCOUT, hasWholeChain } from '../blockscout'
import { cached, invalidate } from '../cache'
import { text, MAX } from '../text'
import { getBalances } from '../tokens/balances'
import { erc20TokenPairs } from '../tokens/chain'
import { ownedNfts } from '../nfts/items'
import { getRegistry } from '../tokens/registry'
import { hasCode, multicall, type Call } from './chain'
import { cw20Approvals } from './cw20'
import { candidateKey, isUnlimited, PERMIT2 } from './events'
import { blockscoutApprovals, scanTxs, type Found } from './scan'
import { ERC20_SPENDERS, knownName, OPERATORS, PERMIT2_SPENDERS } from './spenders'
import type { Approval, Approvals } from './types'

const TTL_MS = 60_000
const FRESH_MS = 10_000
/** NFTs held are confirmed on chain, which can take up to 25 s on a server's first start: the page doesn't wait longer than this for them. */
const NFTS_MS = 4_000
/** Apps set a Permit2 expiration of max uint48 for "never": anything past 2100 is taken as no expiry. */
const NO_EXPIRY_S = 4_102_444_800

const permit2Abi = parseAbi(['function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)'])
const erc721ApprovedAbi = parseAbi(['function getApproved(uint256 tokenId) view returns (address)', 'function isApprovedForAll(address owner, address operator) view returns (bool)'])

type Account = { evm: Hex; inj: string }

/** Resolves undefined after `ms` instead of waiting for `promise` (which is left to finish on its own). */
const within = <T>(promise: Promise<T>, ms: number) => Promise.race([promise.catch(() => undefined), Bun.sleep(ms).then(() => undefined)])

/** The ERC-20s held: bank denoms that are ERC-20s (erc20:0x… or a MultiVM pair) and plain ERC-20s. Address → denom. */
function heldErc20s(denoms: string[], pairs: Map<string, Hex>): Map<string, string> {
	const out = new Map<string, string>()
	for (const denom of denoms) {
		const address = denom.startsWith('erc20:') ? denom.slice(6) : pairs.get(denom)
		if (address && /^0x[0-9a-fA-F]{40}$/.test(address)) out.set(address.toLowerCase(), denom)
	}
	return out
}

/** Until when Blockscout is taken as down: one failed lookup skips the others for a minute. */
let blockscoutDownUntil = 0

/** A contract's verified name on Blockscout, cached a day; '' when it has none or Blockscout doesn't answer (within 3 s). */
async function blockscoutName(address: Hex): Promise<string> {
	if (Date.now() < blockscoutDownUntil || !(await hasWholeChain())) return ''
	return cached(`approvals:name:${address.toLowerCase()}`, 24 * 60 * 60_000, async () => {
		const res = await fetch(`${BLOCKSCOUT}/api/v2/addresses/${address}`, { signal: AbortSignal.timeout(3_000), headers: { accept: 'application/json' } })
		if (!res.ok) throw new Error(`Blockscout answered ${res.status}`)
		const body = (await res.json()) as { name?: unknown; is_verified?: boolean }
		return body.is_verified ? (text(body.name, MAX.name) ?? '') : ''
	}).catch(() => {
		blockscoutDownUntil = Date.now() + 60_000
		return ''
	})
}

async function load(account: Account, fresh: boolean): Promise<Approvals> {
	const owner = account.evm
	const [scan, logs, balances, pairs, registry, nfts] = await Promise.all([
		scanTxs(account.inj, owner),
		blockscoutApprovals(owner),
		getBalances(account.inj, fresh),
		erc20TokenPairs().catch(() => new Map<string, Hex>()),
		getRegistry(),
		within(ownedNfts(account, fresh), NFTS_MS),
	])

	// CW20 allowances are read on the LCD while the EVM side is read below.
	const cw20Held = new Map(balances.cw20.map((b) => [b.denom.replace(/^cw20:/, ''), b.amount]))
	const cw20Pending = cw20Approvals(account.inj, cw20Held, registry).catch((err) => {
		console.warn(`approvals: CW20 allowances of ${account.inj}:`, err instanceof Error ? err.message : err)
		return [] as Approval[]
	})

	// What to check: the scan's and Blockscout's finds, then each held token against the known spenders.
	const found = new Map<string, Found>(logs)
	// The scan's newest transaction names the right where both saw it.
	for (const [key, f] of scan.found) found.set(key, f)
	const denomOf = new Map<string, string>()
	for (const [bank, address] of pairs) denomOf.set(address.toLowerCase(), bank)
	const held = heldErc20s([...balances.bank, ...balances.evm].map((b) => b.denom), pairs)
	for (const [address, denom] of held) denomOf.set(address, denom)
	const add = (f: Found) => {
		const key = candidateKey(f)
		if (!found.has(key)) found.set(key, f)
	}
	for (const address of new Set([...held.keys(), ...[...scan.tokens].map((t) => t.toLowerCase())])) {
		const token = getAddress(address)
		for (const spender of ERC20_SPENDERS) add({ kind: 'erc20', token, spender })
		for (const spender of PERMIT2_SPENDERS) add({ kind: 'permit2', token, spender })
	}
	const collections = new Map<string, string>()
	for (const n of nfts ?? []) if (n.standard !== 'cw721' && n.collection.startsWith('0x')) collections.set(n.collection.toLowerCase(), n.collectionName)
	for (const c of collections.keys()) for (const spender of OPERATORS) add({ kind: 'operator', token: getAddress(c), spender })

	// What each allows now, and about each token: balance, supply, and its name where the registry has none.
	const candidates = [...found.values()]
	const tokens = [...new Set(candidates.map((c) => c.token.toLowerCase()))].map((t) => getAddress(t))
	const registryToken = (address: string) => registry.byDenom.get(denomOf.get(address.toLowerCase()) ?? `erc20:${getAddress(address)}`)
	const calls: Call[] = candidates.map((c) => {
		if (c.kind === 'permit2') return { to: PERMIT2, data: encodeFunctionData({ abi: permit2Abi, functionName: 'allowance', args: [owner, c.token, c.spender] }) }
		if (c.kind === 'operator' && c.tokenId) return { to: c.token, data: encodeFunctionData({ abi: erc721ApprovedAbi, functionName: 'getApproved', args: [BigInt(c.tokenId)] }) }
		if (c.kind === 'operator') return { to: c.token, data: encodeFunctionData({ abi: erc721ApprovedAbi, functionName: 'isApprovedForAll', args: [owner, c.spender] }) }
		return { to: c.token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'allowance', args: [owner, c.spender] }) }
	})
	const perToken = (t: Hex): Call[] => {
		const call = (fn: 'balanceOf' | 'totalSupply' | 'symbol' | 'name' | 'decimals') =>
			({ to: t, data: fn === 'balanceOf' ? encodeFunctionData({ abi: erc20Abi, functionName: fn, args: [owner] }) : encodeFunctionData({ abi: erc20Abi, functionName: fn }) }) as Call
		return [call('balanceOf'), call('totalSupply'), call('symbol'), call('name'), call('decimals')]
	}
	const answers = await multicall([...calls, ...tokens.flatMap(perToken)])
	const info = new Map(
		tokens.map((t, i) => {
			const [balance, supply, symbol, name, decimals] = answers.slice(calls.length + i * 5, calls.length + i * 5 + 5)
			const decode = <T>(fn: 'balanceOf' | 'totalSupply' | 'symbol' | 'name' | 'decimals', data: Hex | undefined): T | undefined => {
				try {
					return data ? (decodeFunctionResult({ abi: erc20Abi, functionName: fn, data }) as T) : undefined
				} catch {
					return undefined
				}
			}
			return [
				t.toLowerCase(),
				{
					balance: decode<bigint>('balanceOf', balance),
					supply: decode<bigint>('totalSupply', supply),
					symbol: text(decode<string>('symbol', symbol), MAX.symbol),
					name: text(decode<string>('name', name), MAX.name),
					decimals: decode<number>('decimals', decimals),
				},
			]
		}),
	)

	const now = Date.now()
	type Live = { found: Found; allowance: bigint; expiresAt?: number }
	const live: Live[] = []
	candidates.forEach((c, i) => {
		const data = answers[i]
		if (!data) return
		try {
			if (c.kind === 'permit2') {
				const [amount, expiration] = decodeFunctionResult({ abi: permit2Abi, functionName: 'allowance', data })
				if (amount > 0n) live.push({ found: c, allowance: amount, expiresAt: expiration && expiration < NO_EXPIRY_S ? expiration * 1000 : undefined })
			} else if (c.kind === 'operator' && c.tokenId) {
				const approved = decodeFunctionResult({ abi: erc721ApprovedAbi, functionName: 'getApproved', data })
				if (approved.toLowerCase() === c.spender.toLowerCase()) live.push({ found: c, allowance: 1n })
			} else if (c.kind === 'operator') {
				if (decodeFunctionResult({ abi: erc721ApprovedAbi, functionName: 'isApprovedForAll', data })) live.push({ found: c, allowance: 1n })
			} else {
				const allowance = decodeFunctionResult({ abi: erc20Abi, functionName: 'allowance', data })
				if (allowance > 0n) live.push({ found: c, allowance })
			}
		} catch {
			// An answer that doesn't decode (not that kind of contract): left out.
		}
	})

	const spenders = [...new Set(live.map((l) => l.found.spender.toLowerCase()))].map((s) => getAddress(s))
	const [code, names] = await Promise.all([
		hasCode(spenders),
		Promise.all(spenders.map(async (s) => [s.toLowerCase(), knownName(s) ?? ((await blockscoutName(s)) || undefined)] as const)),
	])
	const nameOf = new Map(names)

	const evmApprovals: Approval[] = live.map(({ found: f, allowance, expiresAt }) => {
		const t = info.get(f.token.toLowerCase())
		const isNft = f.kind === 'operator'
		const reg = isNft ? undefined : registryToken(f.token)
		const denom = isNft ? undefined : (denomOf.get(f.token.toLowerCase()) ?? `erc20:${f.token}`)
		return {
			kind: f.kind,
			token: f.token,
			denom,
			symbol: reg?.symbol ?? t?.symbol,
			name: reg?.name ?? (isNft ? collections.get(f.token.toLowerCase()) : undefined) ?? t?.name,
			decimals: isNft ? undefined : (reg?.decimals ?? t?.decimals),
			tokenId: f.tokenId,
			spender: f.spender,
			spenderName: nameOf.get(f.spender.toLowerCase()),
			spenderIsContract: code.get(f.spender.toLowerCase()) ?? true,
			allowance: allowance.toString(),
			unlimited: !isNft && isUnlimited(allowance, t?.supply),
			expiresAt,
			balance: (t?.balance ?? 0n).toString(),
			lastTx: f.lastTx,
		}
	})

	const cw20 = await cw20Pending

	return {
		address: { injective: account.inj, evm: owner },
		approvals: [...evmApprovals, ...cw20],
		scanned: { txs: scan.txs, complete: scan.complete },
		logs: !!logs,
		at: now,
	}
}

/** The approvals of an account: cached 60 s, or read again with `fresh` (after a revoke), at most once per 10 s. */
export function approvalsOf(account: Account, fresh = false): Promise<Approvals> {
	const key = `approvals:${account.inj}`
	if (!fresh) return cached(key, TTL_MS, () => load(account, false))
	return cached(
		`approvals:fresh:${account.inj}`,
		FRESH_MS,
		async () => {
			invalidate(key)
			return cached(key, TTL_MS, () => load(account, true))
		},
		0,
	)
}
