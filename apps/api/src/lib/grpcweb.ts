// A tiny gRPC-web client and protobuf codec, enough for the InjectiveLabs indexer methods the API calls (auction,
// archiver) without a protobuf dependency. Requests are built field by field with `pb`; responses are read with `Proto`
// by field number (see the method's .proto for the numbers).
import { UpstreamError } from './http'

const utf8 = new TextEncoder()
const text = new TextDecoder()

function varint(value: bigint): number[] {
	const out: number[] = []
	let n = value
	do {
		let byte = Number(n & 0x7fn)
		n >>= 7n
		if (n) byte |= 0x80
		out.push(byte)
	} while (n)
	return out
}

const tag = (no: number, wireType: number) => varint(BigInt((no << 3) | wireType))

/** Field encoders; join them with `message()`. */
export const pb = {
	string: (no: number, value: string) => {
		const bytes = utf8.encode(value)
		return Uint8Array.from([...tag(no, 2), ...varint(BigInt(bytes.length)), ...bytes])
	},
	/** uint32/uint64/int (non-negative) and bool. */
	uint: (no: number, value: number | bigint) => Uint8Array.from([...tag(no, 0), ...varint(BigInt(value))]),
	/** sint32/sint64: zig-zag encoded. */
	sint: (no: number, value: number | bigint) => {
		const n = BigInt(value)
		return Uint8Array.from([...tag(no, 0), ...varint(n >= 0n ? n * 2n : -n * 2n - 1n)])
	},
}

/** Concatenates encoded fields into one message. */
export function message(...fields: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(fields.reduce((sum, f) => sum + f.length, 0))
	let at = 0
	for (const f of fields) {
		out.set(f, at)
		at += f.length
	}
	return out
}

/** A decoded protobuf message, read by field number. Missing fields read as their proto3 defaults. */
export class Proto {
	private fields = new Map<number, (bigint | Uint8Array)[]>()

	constructor(bytes: Uint8Array) {
		let p = 0
		const readVarint = () => {
			let result = 0n
			let shift = 0n
			let byte: number
			do {
				if (p >= bytes.length) throw new UpstreamError('Truncated protobuf message')
				byte = bytes[p++]!
				result |= BigInt(byte & 0x7f) << shift
				shift += 7n
			} while (byte & 0x80)
			return result
		}
		while (p < bytes.length) {
			const key = Number(readVarint())
			const no = key >>> 3
			const wireType = key & 7
			let value: bigint | Uint8Array
			if (wireType === 0) value = readVarint()
			else if (wireType === 2) {
				const len = Number(readVarint())
				value = bytes.subarray(p, p + len)
				p += len
			} else if (wireType === 1) {
				value = bytes.subarray(p, p + 8)
				p += 8
			} else if (wireType === 5) {
				value = bytes.subarray(p, p + 4)
				p += 4
			} else throw new UpstreamError(`Unsupported protobuf wire type ${wireType}`)
			const list = this.fields.get(no)
			if (list) list.push(value)
			else this.fields.set(no, [value])
		}
	}

	private all(no: number) {
		return this.fields.get(no) ?? []
	}

	string(no: number): string {
		const v = this.all(no)[0]
		return v instanceof Uint8Array ? text.decode(v) : ''
	}
	strings(no: number): string[] {
		return this.all(no).flatMap((v) => (v instanceof Uint8Array ? [text.decode(v)] : []))
	}
	/** uint32/uint64 (also int32/int64 that are never negative). */
	uint(no: number): bigint {
		const v = this.all(no)[0]
		return typeof v === 'bigint' ? v : 0n
	}
	/** sint32/sint64 (zig-zag). */
	sint(no: number): bigint {
		const v = this.uint(no)
		return v & 1n ? -(v >> 1n) - 1n : v >> 1n
	}
	bool(no: number): boolean {
		return this.uint(no) !== 0n
	}
	message(no: number): Proto | undefined {
		const v = this.all(no)[0]
		return v instanceof Uint8Array ? new Proto(v) : undefined
	}
	messages(no: number): Proto[] {
		return this.all(no).flatMap((v) => (v instanceof Uint8Array ? [new Proto(v)] : []))
	}
	/** map<string, string>: repeated entries { 1: key, 2: value }. */
	stringMap(no: number): Record<string, string> {
		return Object.fromEntries(this.messages(no).map((entry) => [entry.string(1), entry.string(2)]))
	}
}

/**
 * Calls a unary gRPC-web method, e.g. grpcWeb(host, 'injective_auction_rpc.InjectiveAuctionRPC/AuctionsStats', message()).
 * Throws UpstreamError for HTTP errors and non-zero grpc-status (with the server's grpc-message).
 */
export async function grpcWeb(host: string, method: string, request: Uint8Array, timeoutMs = 15_000): Promise<Proto> {
	const body = new Uint8Array(5 + request.length)
	new DataView(body.buffer).setUint32(1, request.length)
	body.set(request, 5)
	const name = method.split('/').pop()
	const where = `${new URL(host).host} ${name}`
	// A timeout or a dropped connection is the upstream's failure too: an UpstreamError, so routes answer a readable
	// 502/504 instead of a bare 500.
	const failed = (err: unknown) =>
		err instanceof DOMException && err.name === 'TimeoutError' ? new UpstreamError(`${where} took too long to answer`, 504) : new UpstreamError(`${where} could not be reached`)
	let res: Response
	let bytes: Uint8Array<ArrayBuffer>
	try {
		res = await fetch(`${host}/${method}`, {
			method: 'POST',
			body,
			headers: { 'content-type': 'application/grpc-web+proto', 'x-grpc-web': '1', accept: 'application/grpc-web+proto' },
			signal: AbortSignal.timeout(timeoutMs),
		})
		if (!res.ok) throw new UpstreamError(`${where} answered ${res.status}`)
		bytes = new Uint8Array(await res.arrayBuffer())
	} catch (err) {
		throw err instanceof UpstreamError ? err : failed(err)
	}

	// A trailers-only error comes in the headers; otherwise frames: 0x00 = message, 0x80 = trailers.
	let status = res.headers.get('grpc-status')
	let statusMessage = res.headers.get('grpc-message') ?? ''
	let data = new Uint8Array()
	for (let p = 0; p + 5 <= bytes.length; ) {
		const flag = bytes[p]!
		const len = new DataView(bytes.buffer, bytes.byteOffset + p + 1, 4).getUint32(0)
		const frame = bytes.subarray(p + 5, p + 5 + len)
		p += 5 + len
		if (flag & 0x80) {
			const trailers = text.decode(frame)
			status = /grpc-status:\s*(\d+)/i.exec(trailers)?.[1] ?? status
			statusMessage = /grpc-message:\s*(.*)/i.exec(trailers)?.[1]?.trim() ?? statusMessage
		} else data = frame
	}
	if (status && status !== '0') throw new UpstreamError(`${name}: ${decodeURIComponent(statusMessage) || `gRPC status ${status}`}`)
	return new Proto(data)
}
