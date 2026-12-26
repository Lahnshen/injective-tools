// The EVM logs inside an indexer transaction's `data`: base64 of a protobuf TxMsgData. Only the fields read here are
// decoded; the rest is skipped by its wire type. Field numbers from cosmos-sdk (TxMsgData, Any) and injective-core
// (MsgEthereumTxResponse, Log).
//   TxMsgData             2: repeated Any msg_responses
//   Any                   1: type_url, 2: value
//   MsgEthereumTxResponse 1: hash (string), 2: repeated Log
//   Log                   1: address (string), 2: repeated topics (0x… strings), 3: data (bytes)

export type EvmLog = { address: string; topics: string[]; data: `0x${string}` }
export type EvmTxLogs = { hash: string; logs: EvmLog[] }

const ETH_TX_RESPONSE = '/injective.evm.v1.MsgEthereumTxResponse'

/** Each field of a message: its number and, for length-delimited ones, the bytes. Varints and fixed fields are skipped. */
function* fields(buf: Uint8Array): Generator<{ field: number; bytes?: Uint8Array }> {
	let i = 0
	const varint = () => {
		let value = 0
		for (let shift = 0; ; shift += 7) {
			if (i >= buf.length) throw new Error('truncated protobuf')
			const b = buf[i++]
			// Lengths and keys fit in 2^53; past 2^31, << would overflow, so multiply.
			value += (b & 0x7f) * 2 ** shift
			if (b < 0x80) return value
			if (shift > 56) throw new Error('varint too long')
		}
	}
	while (i < buf.length) {
		const key = varint()
		const field = Math.floor(key / 8)
		switch (key & 7) {
			case 0:
				varint()
				yield { field }
				break
			case 1:
				i += 8
				yield { field }
				break
			case 2: {
				const length = varint()
				if (i + length > buf.length) throw new Error('truncated protobuf')
				yield { field, bytes: buf.subarray(i, i + length) }
				i += length
				break
			}
			case 5:
				i += 4
				yield { field }
				break
			default:
				throw new Error(`unknown wire type ${key & 7}`)
		}
	}
}

const utf8 = new TextDecoder()
const hex = (bytes: Uint8Array) => `0x${Buffer.from(bytes).toString('hex')}` as const

function log(buf: Uint8Array): EvmLog {
	const out: EvmLog = { address: '', topics: [], data: '0x' }
	for (const f of fields(buf)) {
		if (!f.bytes) continue
		if (f.field === 1) out.address = utf8.decode(f.bytes)
		else if (f.field === 2) out.topics.push(utf8.decode(f.bytes))
		else if (f.field === 3) out.data = hex(f.bytes)
	}
	return out
}

function ethTxResponse(buf: Uint8Array): EvmTxLogs {
	const out: EvmTxLogs = { hash: '', logs: [] }
	for (const f of fields(buf)) {
		if (!f.bytes) continue
		if (f.field === 1) out.hash = utf8.decode(f.bytes)
		else if (f.field === 2) out.logs.push(log(f.bytes))
	}
	return out
}

/** The EVM transactions in one indexer transaction's `data` (base64), with their logs. Throws on bytes that aren't protobuf. */
export function evmLogsOf(base64: string): EvmTxLogs[] {
	const out: EvmTxLogs[] = []
	for (const f of fields(Buffer.from(base64, 'base64'))) {
		if (f.field !== 2 || !f.bytes) continue
		let type = ''
		let value: Uint8Array | undefined
		for (const a of fields(f.bytes)) {
			if (a.field === 1 && a.bytes) type = utf8.decode(a.bytes)
			else if (a.field === 2 && a.bytes) value = a.bytes
		}
		if (type === ETH_TX_RESPONSE && value) out.push(ethTxResponse(value))
	}
	return out
}
