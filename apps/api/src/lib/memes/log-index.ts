// An index of this server's own over some contracts' logs: no explorer lists them reliably (Blockscout was down for days).
// The node gives logs for 10,000 blocks at a time, so the first start reads the whole history in the background, newest
// blocks first; whoever owns the index keeps what it read in a file, and from then on only new blocks are read.
// A few stretches the node never indexed: there it reads block after block (0.1 s each) and gives up after 15 s. A window
// that can't be read is noted as a gap, and gaps are read last, in small steps, one at a time.
import { UpstreamError } from '../http'
import { rpcMany } from './rpc'
import type { Hex } from './types'

export type Log = { address: Hex; topics: Hex[]; data: Hex; blockNumber: Hex; logIndex: Hex; transactionHash: Hex }
/** Blocks, both ends included. */
export type Span = [from: number, to: number]
/** What has been read: every block in `from`…`to`, but for the gaps. `to` is 0 before the first read. */
export type Covered = { from: number; to: number; gaps: Span[] }

/** Blocks per eth_getLogs: the node allows 10,000. */
export const WINDOW = 9_900
/** Windows read together, each in a request of its own: the node answers a batch of them with a gateway timeout. */
const WINDOWS = 8
/** Blocks per step in a gap: about 10 s where the node has no index. More while it answers fast, fewer when it can't. */
const GAP_STEP = 100
const GAP_STEP_MIN = 10
/** An answer this fast comes from the node's index. */
const INDEXED_MS = 1_500
/** Blocks read again at the head: the nodes behind the RPC are a few blocks apart, and their log index lags. */
const OVERLAP = 20
const FRESH_MS = 8_000
const RETRY_MS = 30_000

export type LogIndexOptions = {
	/** What it holds, for the server's log ("runup's trades"). */
	name: string
	/** The first block worth reading; asked when the filling starts. */
	first: () => number
	filter: { address?: Hex; topics: (Hex | Hex[])[] }
	/** Takes in logs, some of them for the second time. When it throws, their blocks are read again later. */
	add: (logs: Log[]) => void | Promise<void>
	/** Something was read: worth saving. */
	changed: () => void
}

const hex = (n: number): Hex => `0x${n.toString(16)}`
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** The windows from `top` down to `first`, newest first, at most `count`. */
export function windowsBelow(top: number, first: number, count: number): Span[] {
	const windows: Span[] = []
	for (let to = top; windows.length < count && to >= first; to -= WINDOW) windows.push([Math.max(first, to - WINDOW + 1), to])
	return windows
}

/** Whole windows after block `last` that end before `head`, oldest first, at most `count`. */
export function windowsAfter(last: number, head: number, count: number): Span[] {
	const windows: Span[] = []
	for (let from = last + 1; windows.length < count && from + WINDOW - 1 < head; from += WINDOW) windows.push([from, from + WINDOW - 1])
	return windows
}

export class LogIndex {
	covered: Covered = { from: 0, to: 0, gaps: [] }
	#following: Promise<void> | undefined
	#followedAt = 0
	#kept: Promise<void> | undefined

	constructor(private readonly o: LogIndexOptions) {}

	/** Whether everything since the first block is in (gaps aside: they're few, and read in the end). */
	get complete(): boolean {
		return this.covered.to > 0 && this.covered.from <= this.o.first()
	}

	/** Whether the last `blocks` blocks are in, without a gap. */
	hasLast(blocks: number): boolean {
		const { from, to, gaps } = this.covered
		return to > 0 && (this.complete || to - from >= blocks) && !gaps.some(([, end]) => end > to - blocks)
	}

	/** Brings the index up to the head (at most every 8 s, however many ask). Throws when the node doesn't answer. */
	follow(): Promise<void> {
		if (Date.now() - this.#followedAt < FRESH_MS) return Promise.resolve()
		this.#following ??= this.#follow()
			.then(() => void (this.#followedAt = Date.now()))
			.finally(() => (this.#following = undefined))
		return this.#following
	}

	/** Reads everything, in the background: the blocks since the last time, all the ones before, then the gaps. Runs once. */
	keep(): Promise<void> {
		this.#kept ??= (async () => {
			while (!(await this.#tried(() => this.follow()))) await Bun.sleep(RETRY_MS)
			await this.#fill()
			await this.#fillGaps()
		})()
		return this.#kept
	}

	async #tried(work: () => Promise<void>): Promise<boolean> {
		try {
			await work()
			return true
		} catch (err) {
			console.warn(`${this.o.name}:`, message(err))
			return false
		}
	}

	#logs(from: number, to: number | 'latest') {
		return { method: 'eth_getLogs', params: [{ ...this.o.filter, fromBlock: hex(from), toBlock: to === 'latest' ? to : hex(to) }] }
	}

	/** Reads these blocks' logs and takes them in; the error when that didn't work. */
	async #take([from, to]: Span): Promise<Error | undefined> {
		try {
			const [logs] = await rpcMany<Log[]>([this.#logs(from, to)], { background: true, batchSize: 1 })
			if (logs instanceof Error) return logs
			await this.o.add(logs ?? [])
		} catch (err) {
			return err instanceof Error ? err : new Error(String(err))
		}
	}

	/** Reads windows. One that can't be read becomes a gap; when none can, it's the node, and this throws. */
	async #read(windows: Span[]) {
		const failed = await Promise.all(windows.map((w) => this.#take(w)))
		const errors = failed.filter((e) => e !== undefined)
		if (errors.length === windows.length && windows.length > 1) throw new UpstreamError(`EVM RPC logs: ${errors[0]!.message}`)
		windows.forEach((w, i) => failed[i] && this.covered.gaps.push(w))
	}

	async #follow() {
		const c = this.covered
		// What was missed while the server was off, a few windows at a time.
		if (c.to) {
			const [now] = await rpcMany<Hex>([{ method: 'eth_blockNumber', params: [] }])
			if (now instanceof Error) throw new UpstreamError(`EVM RPC: ${now.message}`)
			for (let windows = windowsAfter(c.to, Number(now), WINDOWS); windows.length; windows = windowsAfter(c.to, Number(now), WINDOWS)) {
				await this.#read(windows)
				c.to = windows.at(-1)![1]
				this.o.changed()
			}
		}
		// One batch, so the head and the logs come from the same node.
		const head = { method: 'eth_blockNumber', params: [] }
		const [at, logs] = await rpcMany<Hex | Log[]>(c.to ? [head, this.#logs(Math.max(c.to - OVERLAP, 0), 'latest')] : [head])
		if (at instanceof Error) throw new UpstreamError(`EVM RPC: ${at.message}`)
		if (!c.to) {
			// The first start: everything up to this block is the filling's.
			c.to = Number(at)
			c.from = c.to + 1
		} else {
			if (logs instanceof Error) throw new UpstreamError(`EVM RPC logs: ${logs.message}`)
			await this.o.add(logs as Log[])
			// A node behind the one that answered last time brings nothing new.
			c.to = Math.max(c.to, Number(at))
		}
		this.o.changed()
	}

	/** The windows before the first block covered, newest first, until the first block there is. */
	async #fill() {
		const started = Date.now()
		const first = this.o.first()
		const todo = this.covered.from > first
		while (this.covered.from > first) {
			const windows = windowsBelow(this.covered.from - 1, first, WINDOWS)
			if (!(await this.#tried(() => this.#read(windows)))) {
				await Bun.sleep(RETRY_MS)
				continue
			}
			this.covered.from = windows.at(-1)![0]
			this.o.changed()
		}
		if (todo) console.log(`${this.o.name}: read in ${Math.round((Date.now() - started) / 1000)} s, ${this.covered.gaps.length} gaps left`)
	}

	/** The blocks the node has no index of, a few at a time, one request after the other. */
	async #fillGaps() {
		const { gaps } = this.covered
		let step = GAP_STEP
		while (gaps.length) {
			const [from, to] = gaps[0]!
			const end = Math.min(to, from + step - 1)
			const started = Date.now()
			if (await this.#take([from, end])) {
				// Too many at once; with this few, it's the node having a bad moment.
				if (step === GAP_STEP_MIN) await Bun.sleep(RETRY_MS)
				step = Math.max(GAP_STEP_MIN, Math.floor(step / 2))
				continue
			}
			if (end === to) gaps.shift()
			else gaps[0] = [end + 1, to]
			step = Date.now() - started < INDEXED_MS ? Math.min(WINDOW, step * 2) : GAP_STEP
			this.o.changed()
		}
	}
}
