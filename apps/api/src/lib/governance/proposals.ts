// The proposal list, kept in memory and in DATA_DIR (lib/store.ts), so a restart serves it at once.
//   First run (no saved list): one crawl of every proposal, newest first, started with the server. Its progress is saved
//   page by page, so a restart resumes it. Until it ends the list is unavailable (the route answers 503).
//   Then, while requests come, at most once a minute: the newest proposals are read again, plus every stored proposal
//   still in its deposit or voting period that wasn't among them, plus the live tally of each one in voting. Ended
//   proposals never change, so the whole list is never read again.
import { readData, writeData } from '../store'
import { readPage, readProposal, readTally, summaryOf } from './chain'
import type { ProposalSummary, ProposalsResponse } from './types'

const FILE = 'governance-proposals.json'
const REFRESH_MS = 60_000

type Saved = {
	version: 1
	/** Newest first. */
	proposals: ProposalSummary[]
	/** When the newest proposals were read (ms). */
	updatedAt: number
	/** Set while the first crawl is unfinished: the LCD pagination key it goes on from. */
	next?: string
}

/** The response body (JSON), ready to send; undefined until the first crawl has ended. */
let body: string | undefined
/** The list behind `body`, and its proposals as JSON (to save only what changed). */
let list: ProposalSummary[] = []
let listJson = ''
let updatedAt = 0

/** The first crawl's progress. */
let crawled: ProposalSummary[] = []
let crawlKey: string | undefined
let crawlStartedAt = 0

/** The crawl or refresh in flight (one at a time), and when the last one ended. */
let busy: Promise<void> | undefined
let lastRun = 0

const active = (p: ProposalSummary) => p.status === 'deposit' || p.status === 'voting'
const valid = (s: Saved | undefined): s is Saved => s?.version === 1 && Array.isArray(s.proposals) && typeof s.updatedAt === 'number'

function show(proposals: ProposalSummary[], at: number) {
	list = proposals
	listJson = JSON.stringify(proposals)
	updatedAt = at
	body = JSON.stringify({ proposals, updatedAt: at } satisfies ProposalsResponse)
}

function run(task: () => Promise<void>, what: string) {
	busy = task()
		.catch((err) => console.error(`governance: ${what} failed:`, err instanceof Error ? err.message : err))
		.finally(() => {
			busy = undefined
			lastRun = Date.now()
		})
}

/** Live tallies for the proposals in voting (new objects: `proposals` may share them with the list being served). */
async function withLiveTallies(proposals: ProposalSummary[]): Promise<ProposalSummary[]> {
	const out: ProposalSummary[] = []
	for (const p of proposals) out.push(p.status === 'voting' ? { ...p, tally: await readTally(p.id) } : p)
	return out
}

/** Takes over a list another API process (sharing DATA_DIR) finished crawling; true if there was one. */
async function adoptFinished(): Promise<boolean> {
	const saved = await readData<Saved>(FILE)
	if (!valid(saved) || saved.next) return false
	show(saved.proposals, saved.updatedAt)
	return true
}

async function crawl() {
	// Proposals without a key: every page is in, and only the tallies are left (a previous try failed on them).
	while (crawlKey || !crawled.length) {
		if (!crawlKey) crawlStartedAt = Date.now()
		const page = await readPage(crawlKey)
		crawled.push(...page.proposals.map(summaryOf))
		crawlKey = page.next
		if (!crawlKey) break
		if (await adoptFinished()) {
			crawled = []
			return
		}
		await writeData(FILE, { version: 1, proposals: crawled, updatedAt: crawlStartedAt, next: crawlKey } satisfies Saved)
	}
	const proposals = await withLiveTallies(crawled)
	show(proposals, crawlStartedAt)
	await writeData(FILE, { version: 1, proposals, updatedAt: crawlStartedAt } satisfies Saved)
	console.log(`governance: all ${proposals.length} proposals read`)
	crawled = []
}

async function refresh() {
	const at = Date.now()
	const byId = new Map(list.map((p) => [p.id, p]))
	const newest = list[0]?.id ?? 0
	const read = new Set<number>()
	// The newest page, and older ones only if more than a page of proposals came since the last read.
	let key: string | undefined
	do {
		const page = await readPage(key)
		for (const p of page.proposals.map(summaryOf)) {
			byId.set(p.id, p)
			read.add(p.id)
		}
		key = page.next
		if (page.proposals.some((p) => Number(p.id) <= newest)) break
	} while (key)
	// Older proposals still open change too: read one by one, dropped when the chain deleted them (minimum deposit missed).
	for (const p of [...byId.values()]) {
		if (read.has(p.id) || !active(p)) continue
		const fresh = await readProposal(p.id)
		if (fresh) byId.set(p.id, summaryOf(fresh))
		else byId.delete(p.id)
	}
	const proposals = await withLiveTallies([...byId.values()].sort((a, b) => b.id - a.id))
	const changed = JSON.stringify(proposals) !== listJson
	show(proposals, at)
	if (changed) await writeData(FILE, { version: 1, proposals, updatedAt: at } satisfies Saved)
}

/** At server start: the saved list, or the first crawl (resumed where a previous run left it). */
const loaded = (async () => {
	const saved = await readData<Saved>(FILE)
	if (valid(saved) && !saved.next) return show(saved.proposals, saved.updatedAt)
	if (valid(saved)) {
		crawled = saved.proposals
		crawlKey = saved.next
		crawlStartedAt = saved.updatedAt
	}
	run(crawl, 'reading the proposals')
})()

/** Every proposal, newest first, as a JSON ProposalsResponse; undefined while the first crawl runs. */
export async function proposalsJson(): Promise<string | undefined> {
	await loaded
	// Only on demand: an idle server reads nothing. A failed run is retried here too (the crawl resumes).
	if (!busy && Date.now() - Math.max(lastRun, updatedAt) >= REFRESH_MS) {
		run(body ? refresh : crawl, body ? 'refreshing the proposals' : 'reading the proposals')
	}
	return body
}
