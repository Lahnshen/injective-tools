// The blocks as they're made, shared by everything on the page that shows them (one connection however many read it).
// The node's WebSocket says each new block at once, and its block list, asked right after, how many transactions it held
// (and what came between the first list and the socket's first block).
// The explorer's list adds the proposers' names, and so does nameProposers(), at once, from the page's validators. The socket reconnects by itself, waiting longer each time; it closes
// while the tab is hidden, and on return the explorer's list catches up on what was missed. When the socket can't connect,
// that list alone feeds the blocks, counts and all, and `live` stays false.
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { wide } from '$lib/page-bar.svelte'
import { poll, withTimeout } from '$lib/poll'
import { latestBlocks } from '../api'
import { fromHeader, fromList, fromMeta, mergeBlocks, missingRange, type LiveBlock } from './block-list'

const TM = ENDPOINTS.tm.replace(/\/$/, '')
const SOCKET = `${TM.replace(/^http/, 'ws')}/websocket`
const SUBSCRIBE = JSON.stringify({ jsonrpc: '2.0', method: 'subscribe', id: 1, params: { query: "tm.event='NewBlockHeader'" } })
const WAITS = [1_000, 2_000, 5_000, 10_000, 30_000]
const LIST_EVERY = 3_000
/** The least time between two reads of the list while the socket is open: only names come from it then. */
const NAMES_EVERY = 9_000
/** The least time between two reads of the node's block list (one covers the blocks since the last), and its page. */
const COUNTS_EVERY = 1_200
const COUNTS_PAGE = 20
/** Read each time: a block takes about 0.6 s, so 20 cover the 3 s between reads with room to spare. */
const LIST_SIZE = 20
/** Read on a first start and after a while away, once or, where the strip is wide, twice: the most one request gives. */
const CATCH_UP = 100
/** Newest block older than this: catch up with a long read instead of a short one. */
const STALE_MS = 10_000
/** As many as the widest strip shows (about 8px a bar), and no more: it never grows. */
const KEEP = 240

class BlockFeed {
	/** Oldest first. */
	blocks = $state.raw<LiveBlock[]>([])
	/** The socket is open and bringing blocks. */
	live = $state(false)
	/** Why the list failed while nothing is known; '' otherwise. */
	error = $state('')
	retry = () => {}
}

const feed = new BlockFeed()
/** Consensus address → name. */
let names: ReadonlyMap<string, string> | undefined
let readers = 0
let stop: (() => void) | undefined

/** The shared blocks. Call it while a component initialises: the feed runs while any component that called it is mounted. */
export function useBlocks(): BlockFeed {
	$effect(() => {
		if (readers++ === 0) stop = start()
		return () => {
			if (--readers === 0) {
				stop?.()
				stop = undefined
			}
		}
	})
	return feed
}

/** Tells the feed what every validator is called: it names the blocks it has, and each new one the moment it comes. */
export function nameProposers(validators: { consensus?: string; moniker: string }[]) {
	names = new Map(validators.flatMap((v) => (v.consensus ? [[v.consensus, v.moniker] as const] : [])))
	add([])
}

const visible = () => document.visibilityState === 'visible'
const add = (incoming: LiveBlock[]) => (feed.blocks = mergeBlocks(feed.blocks, incoming, KEEP, names))
const stale = () => (feed.blocks.at(-1)?.time ?? 0) < Date.now() - STALE_MS

/** The blocks from `min` to `max` as the node lists them, at most COUNTS_PAGE. */
async function counted(min: number, max: number): Promise<LiveBlock[]> {
	const res = await fetch(`${TM}/blockchain?minHeight=${min}&maxHeight=${max}`, { signal: deadline(6_000) })
	const body = (await res.json()) as { result?: { block_metas?: Parameters<typeof fromMeta>[0][] } }
	return (body.result?.block_metas ?? []).flatMap((m) => fromMeta(m) ?? [])
}

function start(): () => void {
	let socket: WebSocket | undefined
	let attempt = 0
	let wait: ReturnType<typeof setTimeout> | undefined
	let stopped = false
	let catchUp = stale()
	let listedAt = 0
	let counting = false
	let countedAt = 0
	let countTimer: ReturnType<typeof setTimeout> | undefined

	/** Asks the node for the counts and the blocks still missing, one request at a time, until there are none. */
	function count() {
		clearTimeout(countTimer)
		if (stopped || counting || !visible()) return
		const missing = missingRange(feed.blocks, COUNTS_PAGE)
		if (!missing) return
		const wait = countedAt + COUNTS_EVERY - Date.now()
		if (wait > 0) return void (countTimer = setTimeout(count, wait))
		counting = true
		countedAt = Date.now()
		counted(...missing)
			.then(add, () => {}) // the explorer's list has them a little later
			.finally(() => {
				counting = false
				count()
			})
	}

	function connect() {
		clearTimeout(wait)
		if (stopped || socket || !visible()) return
		const ws = new WebSocket(SOCKET)
		socket = ws
		ws.onopen = () => ws.send(SUBSCRIBE)
		ws.onmessage = (event) => {
			let header
			try {
				header = JSON.parse(String(event.data))?.result?.data?.value?.header
			} catch {
				return
			}
			const block = header && fromHeader(header)
			if (!block) return // the subscription's own answer
			attempt = 0
			feed.live = true
			add([block])
			count()
		}
		// An error is followed by close: reconnecting is close's.
		ws.onclose = () => {
			if (socket !== ws) return
			socket = undefined
			feed.live = false
			if (!stopped && visible()) wait = setTimeout(connect, WAITS[Math.min(attempt++, WAITS.length - 1)])
		}
	}

	function disconnect() {
		clearTimeout(wait)
		const ws = socket
		socket = undefined
		feed.live = false
		ws?.close()
	}

	async function load() {
		if (feed.live && !catchUp && Date.now() - listedAt < NAMES_EVERY) return
		try {
			const first = catchUp
			const list = await withTimeout(latestBlocks(first ? CATCH_UP : LIST_SIZE), 15_000)
			catchUp = false
			listedAt = Date.now()
			add(list.map(fromList))
			feed.error = ''
			const oldest = list.at(-1)?.height
			// Older ones only lengthen the strip: without them it's shorter for a minute.
			if (first && wide.current && oldest) add((await withTimeout(latestBlocks(CATCH_UP, undefined, oldest - 1), 15_000).catch(() => [])).map(fromList))
		} catch (err) {
			if (!feed.blocks.length) feed.error = err instanceof Error && !(err instanceof TypeError) ? err.message : 'The explorer API did not answer.'
		}
	}

	// Before poll's own listener, so the read it starts on return already knows to catch up.
	const onVisibility = () => {
		if (!visible()) return disconnect()
		if (stale()) catchUp = true
		attempt = 0
		connect()
	}
	document.addEventListener('visibilitychange', onVisibility)
	const stopPoll = poll(load, LIST_EVERY)
	feed.retry = () => {
		feed.error = ''
		void load()
	}
	connect()

	return () => {
		stopped = true
		clearTimeout(countTimer)
		stopPoll()
		disconnect()
		document.removeEventListener('visibilitychange', onVisibility)
	}
}
