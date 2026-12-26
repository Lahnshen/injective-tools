// One TakerStream per page and account (sdk-ts IndexerWsTakerStream, gRPC-web over WebSocket): it stays open while the
// RFQ page is, and each request on it collects the makers' signed quotes for a short window. The docs ask takers not
// to open extra connections, so there is only ever one.
import { IndexerWsTakerStream, type RFQQuoteType, type RFQTakerStreamAckData } from '@injectivelabs/sdk-ts'
import { COLLECT_EXTENDED_MS, COLLECT_MS, TAKER_WS } from './config'
import type { RfqOrder } from './quote'

const ACK_TIMEOUT_MS = 5_000
const CONNECT_TIMEOUT_MS = 8_000
// Sent on every connection while taker auth is optional; it changes nothing.
const INFORMATIONAL = new Set(['authentication_required_soon'])

export type Collected = {
	/** The indexer's id for this request: the nonce accept_quote must use. */
	rfqId: number
	quotes: RFQQuoteType[]
}

export class QuoteStream {
	/** 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' (sdk-ts WsState). */
	state = $state('idle')
	readonly address: string
	private stream: IndexerWsTakerStream

	constructor(address: string) {
		this.address = address
		this.stream = new IndexerWsTakerStream({ url: TAKER_WS, requestAddress: address, connectionTimeoutMs: CONNECT_TIMEOUT_MS })
		this.stream.on('state_change', ({ to }) => (this.state = to))
	}

	connect(): Promise<void> {
		return this.stream.connect()
	}

	destroy() {
		this.stream.destroy()
	}

	/**
	 * Sends the request and collects quotes: for 300 ms after the ACK, up to 500 ms while none has come. `onQuote` sees
	 * each quote as it arrives. A price_check request settles nothing; its ACK carries rfq_id 0 and the quotes carry the id.
	 */
	async request(order: RfqOrder, opts: { priceCheck?: boolean; onQuote?: (quotes: RFQQuoteType[]) => void } = {}): Promise<Collected> {
		if (!this.stream.isConnected()) await this.connect()
		const clientId = crypto.randomUUID()
		const quotes: RFQQuoteType[] = []
		let ack: RFQTakerStreamAckData | undefined

		return new Promise<Collected>((resolve, reject) => {
			let timer: ReturnType<typeof setTimeout> | undefined
			let ackedAt = 0

			const done = (fn: () => void) => {
				clearTimeout(timer)
				this.stream.off('request_ack', onAck)
				this.stream.off('quote', onQuote)
				this.stream.off('error', onError)
				this.stream.off('disconnect', onDisconnect)
				fn()
			}
			const finish = () => done(() => resolve({ rfqId: ack?.rfqId || quotes[0]?.rfqId || 0, quotes: [...quotes] }))
			const closeWindow = () => {
				const waited = Date.now() - ackedAt
				if (!quotes.length && waited < COLLECT_EXTENDED_MS) timer = setTimeout(finish, COLLECT_EXTENDED_MS - waited)
				else finish()
			}
			const onAck = (a: RFQTakerStreamAckData) => {
				if (a.clientId !== clientId) return
				if (a.status && a.status !== 'success') return done(() => reject(new Error(`TrueCurrent refused the request (${a.status}).`)))
				ack = a
				ackedAt = Date.now()
				clearTimeout(timer)
				timer = setTimeout(closeWindow, COLLECT_MS)
			}
			const onQuote = ({ quote }: { quote: RFQQuoteType }) => {
				// Quotes for this request: by rfq_id once acknowledged (a price check's ACK has none), else by client id.
				const ours = ack?.rfqId ? quote.rfqId === ack.rfqId : !quote.clientId || quote.clientId === clientId
				if (!ours || quote.marketId.toLowerCase() !== order.marketId.toLowerCase()) return
				quotes.push(quote)
				opts.onQuote?.([...quotes])
			}
			const onError = (e: { code: string; message: string }) => {
				if (INFORMATIONAL.has(e.code)) return
				// Errors carry no request id here; while a request is waiting for its ACK, one is taken as its answer.
				if (!ack) done(() => reject(new Error(e.message || e.code)))
			}
			const onDisconnect = () => {
				if (!ack) done(() => reject(new Error('The connection to TrueCurrent dropped. Try again.')))
				else finish()
			}

			this.stream.on('request_ack', onAck)
			this.stream.on('quote', onQuote)
			this.stream.on('error', onError)
			this.stream.on('disconnect', onDisconnect)
			timer = setTimeout(() => done(() => reject(new Error('TrueCurrent didn’t answer. Try again.'))), ACK_TIMEOUT_MS)
			try {
				this.stream.sendRequest({
					clientId,
					marketId: order.marketId,
					direction: order.direction,
					margin: order.margin,
					quantity: order.quantity,
					worstPrice: order.worstPrice,
					expiry: 0,
					...(opts.priceCheck ? { priceCheck: true } : {}),
				})
			} catch (err) {
				done(() => reject(err instanceof Error ? err : new Error(String(err))))
			}
		})
	}
}
