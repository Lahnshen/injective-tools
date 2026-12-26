// Describers for IBC: token transfers (ICS-20) and the packets relayers carry for them (receive, acknowledge, time
// out), light client updates, connection and channel handshakes and upgrades, relayer fees, interchain accounts and
// wasm light clients. The chain at the other end is named from its light client (ibc-chains.ts); packets, denoms and
// acknowledgements are decoded in ibc-packets.ts, memos in ibc-memo.ts.
import { channelChain, chainPart, clientChain, connectionChain, onChain } from './ibc-chains'
import { accountPart, memoRows } from './ibc-memo'
import {
	ackErrorDetail,
	eventAttrs,
	fromBase64,
	jsonObject,
	localDenom,
	packetDataText,
	packetOf,
	parseAck,
	receivedDenom,
	timeoutParts,
	tokenPacket,
	type TokenPacket,
} from './ibc-packets'
import { address, amount, asCoin, asCoins, badge, code, coin, coins, fmtDec, list, obj, row, rows, str, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, MsgSpec, Part, SpecMap, Value } from './types'

// --- Shared bits -------------------------------------------------------------------------------------------------------

const mono = (s: string) => value(s, { mono: true })

/** A part made from a field only when the field has a value: rows with no value are left out. */
const ifSet = (s: string | undefined, make: (s: string) => Part): Part | undefined => (s ? make(s) : undefined)

/** What a port's packets are about, for a sentence: 'a token transfer channel', 'an interchain account packet'. */
function portWords(port: string): string {
	if (port === 'transfer') return 'token transfer'
	if (port === 'icahost' || port.startsWith('icacontroller-')) return 'interchain account'
	if (port.startsWith('wasm.')) return 'contract'
	return port
}
const article = (words: string) => (/^[aeiou]/i.test(words) ? 'an' : 'a')

/** Pretty JSON of a field (params, a client state…), or nothing. */
const json = (v: unknown): Part | undefined => (v === undefined || v === null ? undefined : code(JSON.stringify(v, null, 2)))

/** A JSON Any's type as words: '/ibc.lightclients.tendermint.v1.Header' → 'tendermint'. */
const anyKind = (v: Value | undefined) => str(v, '@type').split('.').at(-3) ?? ''

/** Base64 bytes as hex (wasm checksums). */
function b64Hex(b64: string): string {
	try {
		return Array.from(atob(b64), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
	} catch {
		return b64
	}
}

/** A height { revision_number, revision_height } as a block number, the full height on hover. */
function heightPart(h: Value | undefined): Part | undefined {
	const n = str(h, 'revision_height')
	return /^\d+$/.test(n) && n !== '0' ? value(fmtDec(n), { title: `${str(h, 'revision_number') || '0'}-${n}` }) : undefined
}

const relayer = (v: Value) => row('Relayer', ifSet(str(v, 'signer'), address))
const authority = (v: Value) => row('Authority', ifSet(str(v, 'authority') || str(v, 'signer'), address))

/**
 * A relayer's packet message that did nothing: another relayer delivered the same packet first. IBC then succeeds
 * without the packet's event (`recv_packet`, `acknowledge_packet`, `timeout_packet`).
 */
const alreadyRelayed = (ctx: DescribeContext, eventType: string) =>
	ctx.tx.code === 0 && ctx.events.length > 0 && !ctx.events.some((e) => e.type === eventType)
const alreadyRelayedRow = () => row('Result', badge('Already relayed', 'muted'))

/** The packet-sequence row of a message that sent a packet (send_packet event). */
const sentSequence = (ctx: DescribeContext) => row('Sequence', ifSet(eventAttrs(ctx.events, 'send_packet')?.packet_sequence, value))

// --- Transfers and packets ---------------------------------------------------------------------------------------------

async function transfer(v: Value, ctx: DescribeContext): Promise<Description> {
	const port = str(v, 'source_port')
	const channel = str(v, 'source_channel')
	const token = asCoin(v.token)
	const sent = token ? [coin(token)] : coins(asCoins(v.tokens))
	const [chain, memo] = await Promise.all([channelChain(port, channel), memoRows(str(v, 'memo'), false)])
	return {
		title: 'IBC transfer',
		summary: [text('Send '), ...sent, text(' to '), accountPart(str(v, 'receiver')), ...onChain(chain, channel)],
		rows: rows(
			row('From', address(str(v, 'sender'))),
			row('Channel', mono(channel), chain ? [text(' to '), chainPart(chain)] : undefined),
			...memo,
			row('Timeout', timeoutParts(obj(v, 'timeout_height'), str(v, 'timeout_timestamp'))),
			sentSequence(ctx),
		),
	}
}

/** How a received packet ended, from the message's events (nothing for a failed transaction). */
function receiveOutcome(ctx: DescribeContext): DetailRow[] {
	if (ctx.tx.code !== 0 || !ctx.events.length) return []
	if (alreadyRelayed(ctx, 'recv_packet')) return [alreadyRelayedRow()]
	const ack = parseAck(eventAttrs(ctx.events, 'write_acknowledgement')?.packet_ack)
	if (ack && !ack.ok) return rows(row('Result', badge('Failed', 'destructive')), row('Error', value(ackErrorDetail(ctx.events) || ack.error)))
	// No acknowledgement yet (a forwarding middleware answers once the next hop does) still means it arrived.
	return [row('Result', badge('Received', 'success'))]
}

/** Where a received transfer went on from here: a forward (packet forwarding, a hook's IBC transfer). */
async function forwardedRow(ctx: DescribeContext): Promise<DetailRow | undefined> {
	const sent = eventAttrs(ctx.events, 'send_packet')
	const data = jsonObject(sent?.packet_data)
	if (!sent || !data || !str(data, 'denom') || !/^\d+$/.test(str(data, 'amount'))) return
	const chain = await channelChain(sent.packet_src_port, sent.packet_src_channel)
	return row('Forwarded', amount(localDenom(str(data, 'denom')), str(data, 'amount')), text(' to '), accountPart(str(data, 'receiver')), onChain(chain, sent.packet_src_channel))
}

async function receive(v: Value, ctx: DescribeContext): Promise<Description> {
	const packet = packetOf(v)
	const port = str(packet, 'destination_port')
	const channel = str(packet, 'destination_channel')
	const t = tokenPacket(packet)
	const [chain, memo, forwarded] = await Promise.all([channelChain(port, channel), t ? memoRows(t.memo, true) : [], forwardedRow(ctx)])
	const tail = [row('Channel', mono(channel)), relayer(v), row('Sequence', value(str(packet, 'sequence')))]
	if (t) {
		const denom = receivedDenom(packet, t.denom)
		return {
			title: 'Receive IBC transfer',
			summary: [text('Receive '), amount(denom, t.amount), text(' from '), accountPart(t.sender), ...onChain(chain, channel), text(' to '), accountPart(t.receiver)],
			rows: rows(...receiveOutcome(ctx), forwarded, ...memo, ...tail),
		}
	}
	const words = portWords(port)
	return {
		title: words === 'interchain account' ? 'Receive ICA packet' : 'Receive IBC packet',
		summary:
			words === 'interchain account'
				? [text('Run an interchain account transaction'), ...onChain(chain, channel, 'from')]
				: [text(`Receive ${article(words)} `), value(words), text(' packet'), ...onChain(chain, channel, 'from')],
		rows: rows(...receiveOutcome(ctx), row('Port', mono(port)), row('Data', code(packetDataText(packet))), ...tail),
	}
}

/** The rows a token transfer's acknowledgement or timeout adds: who sent it, and its refund when it came back. */
const refundRow = (t: TokenPacket) => row('Refund', amount(localDenom(t.denom), t.amount), text(' to '), accountPart(t.sender))

async function acknowledge(v: Value, ctx: DescribeContext): Promise<Description> {
	const packet = packetOf(v)
	const port = str(packet, 'source_port')
	const channel = str(packet, 'source_channel')
	const t = tokenPacket(packet)
	const chain = await channelChain(port, channel)
	const ack = parseAck(fromBase64(str(v, 'acknowledgement')))
	const handled = ctx.tx.code === 0 && !alreadyRelayed(ctx, 'acknowledge_packet')
	const outcome = alreadyRelayed(ctx, 'acknowledge_packet')
		? [alreadyRelayedRow()]
		: ack?.ok
			? [row('Result', badge('Delivered', 'success'))]
			: ack
				? rows(row('Result', badge('Failed', 'destructive')), row('Error', value(ack.error)), t && handled && refundRow(t))
				: []
	const tail = [row('Channel', mono(channel)), relayer(v), row('Sequence', value(str(packet, 'sequence')))]
	if (t) {
		return {
			title: 'Acknowledge transfer',
			summary: [text('Acknowledge transfer of '), amount(localDenom(t.denom), t.amount), text(' to '), accountPart(t.receiver), ...onChain(chain, channel)],
			rows: rows(...outcome, row('From', accountPart(t.sender)), ...tail),
		}
	}
	const words = portWords(port)
	return {
		title: 'Acknowledge packet',
		summary: [text(`Acknowledge ${article(words)} `), value(words), text(' packet'), ...onChain(chain, channel, 'to')],
		rows: rows(...outcome, row('Port', mono(port)), row('Data', code(packetDataText(packet))), ...tail),
	}
}

/** MsgTimeout and MsgTimeoutOnClose: the packet never arrived (it timed out, or the channel closed); tokens go back. */
function timeout(closed: boolean) {
	return async (v: Value, ctx: DescribeContext): Promise<Description> => {
		const packet = packetOf(v)
		const port = str(packet, 'source_port')
		const channel = str(packet, 'source_channel')
		const t = tokenPacket(packet)
		const chain = await channelChain(port, channel)
		const why = closed ? [text(' (channel'), ...onChain(chain, channel, 'to'), text(' closed)')] : [text(' (transfer'), ...onChain(chain, channel, 'to'), text(' timed out)')]
		const rest = rows(
			alreadyRelayed(ctx, 'timeout_packet') && alreadyRelayedRow(),
			!closed && row('Timeout', timeoutParts(obj(packet, 'timeout_height'), str(packet, 'timeout_timestamp'))),
			row('Channel', mono(channel)),
			relayer(v),
			row('Sequence', value(str(packet, 'sequence'))),
		)
		if (t) {
			return {
				title: 'Refund IBC transfer',
				summary: [text('Refund '), amount(localDenom(t.denom), t.amount), text(' to '), accountPart(t.sender), ...why],
				rows: rows(row('To', accountPart(t.receiver)), ...rest),
			}
		}
		const words = portWords(port)
		return {
			title: 'Time out packet',
			summary: [text(`Time out ${article(words)} `), value(words), text(' packet'), ...why],
			rows: rows(row('Port', mono(port)), row('Data', code(packetDataText(packet))), ...rest),
		}
	}
}

const isTransferPort = (v: Value, side: 'source_port' | 'destination_port') => str(packetOf(v), side) === 'transfer'

// --- Light clients -----------------------------------------------------------------------------------------------------

async function updateClient(v: Value, ctx: DescribeContext): Promise<Description> {
	const clientId = str(v, 'client_id')
	const message = obj(v, 'client_message')
	// A Tendermint header names its chain and height; other clients' messages are opaque bytes: ask the client.
	const header = obj(obj(message, 'signed_header'), 'header')
	const chain = str(header, 'chain_id') || (await clientChain(clientId))
	const height = str(header, 'height') || eventAttrs(ctx.events, 'update_client')?.consensus_height?.split('-').at(-1) || ''
	const client = chain ? [chainPart(chain), text(' light client')] : [text('light client '), mono(clientId)]
	if (str(message, '@type').endsWith('Misbehaviour')) {
		return { title: 'Report misbehaviour', summary: [text('Report misbehaviour of the '), ...client], rows: rows(row('Client', mono(clientId)), relayer(v)) }
	}
	return {
		title: 'Update IBC client',
		summary: [text('Update the '), ...client, ...(/^\d+$/.test(height) ? [text(' to block '), value(fmtDec(height))] : [])],
		rows: rows(row('Client', mono(clientId)), relayer(v)),
	}
}

async function createClient(v: Value, ctx: DescribeContext): Promise<Description> {
	const state = obj(v, 'client_state')
	const chain = str(state, 'chain_id')
	const created = eventAttrs(ctx.events, 'create_client')
	return {
		title: 'Create IBC client',
		summary: [text('Create a light client'), ...(chain ? [text(' for '), chainPart(chain)] : [])],
		rows: rows(
			row('Client', ifSet(created?.client_id, mono)),
			row('Type', value(created?.client_type || anyKind(state))),
			row('Height', heightPart(obj(state, 'latest_height'))),
			relayer(v),
		),
	}
}

async function upgradeClient(v: Value): Promise<Description> {
	const clientId = str(v, 'client_id')
	const state = obj(v, 'client_state')
	const chain = str(state, 'chain_id') || (await clientChain(clientId))
	return {
		title: 'Upgrade IBC client',
		summary: [text('Upgrade the '), ...(chain ? [chainPart(chain), text(' light client')] : [text('light client '), mono(clientId)])],
		rows: rows(row('Client', mono(clientId)), row('Height', heightPart(obj(state, 'latest_height'))), relayer(v)),
	}
}

async function misbehaviour(v: Value): Promise<Description> {
	const clientId = str(v, 'client_id')
	const chain = await clientChain(clientId)
	return {
		title: 'Report misbehaviour',
		summary: [text('Report misbehaviour of the '), ...(chain ? [chainPart(chain), text(' light client')] : [text('light client '), mono(clientId)])],
		rows: rows(row('Client', mono(clientId)), row('Reporter', address(str(v, 'signer')))),
	}
}

// --- Connections and channels ------------------------------------------------------------------------------------------

/** A connection handshake step: '<verb> a connection to Kava' (the chain from the client, or the connection's). */
function connectionStep(title: string, verb: string, prep: string, eventType: string) {
	return async (v: Value, ctx: DescribeContext): Promise<Description> => {
		const ev = eventAttrs(ctx.events, eventType)
		const connection = str(v, 'connection_id') || ev?.connection_id || ''
		const clientId = str(v, 'client_id') || ev?.client_id || ''
		const counterparty = obj(v, 'counterparty')
		const cpConnection = str(v, 'counterparty_connection_id') || str(counterparty, 'connection_id') || ev?.counterparty_connection_id
		const cpClient = str(counterparty, 'client_id') || ev?.counterparty_client_id
		const chain = clientId ? await clientChain(clientId) : await connectionChain(connection)
		return {
			title,
			summary: [text(`${verb} `), ...(str(v, 'connection_id') ? [mono(connection)] : [text('a connection')]), ...onChain(chain, '', prep)],
			rows: rows(
				row('Connection', ifSet(connection, mono)),
				row('Client', ifSet(clientId, mono)),
				row('Counterparty connection', ifSet(cpConnection, mono)),
				row('Counterparty client', ifSet(cpClient, mono)),
				relayer(v),
			),
		}
	}
}

/**
 * A channel handshake or close step: '<verb> a token transfer channel to Kava' when the channel is new, '<verb>
 * channel-508 to Kava' once it has an id. The chain comes from the channel's connection.
 */
function channelStep(title: string, verb: string, prep: string, eventType: string) {
	return async (v: Value, ctx: DescribeContext): Promise<Description> => {
		const ev = eventAttrs(ctx.events, eventType)
		const port = str(v, 'port_id')
		const channel = obj(v, 'channel')
		const id = str(v, 'channel_id') || ev?.channel_id || ''
		const connection = String(list(channel, 'connection_hops')[0] ?? '') || ev?.connection_id || ''
		const chain = connection ? await connectionChain(connection) : await channelChain(port, id)
		const counterparty = obj(channel, 'counterparty')
		const cpPort = str(counterparty, 'port_id') || ev?.counterparty_port_id || ''
		const cpChannel = str(v, 'counterparty_channel_id') || str(counterparty, 'channel_id') || ev?.counterparty_channel_id || ''
		const words = portWords(port)
		return {
			title,
			summary: [text(`${verb} `), ...(str(v, 'channel_id') ? [mono(id)] : [text(`${article(words)} ${words} channel`)]), ...onChain(chain, '', prep)],
			rows: rows(
				row('Channel', ifSet(id, mono)),
				row('Port', mono(port)),
				row('Counterparty', ifSet(cpPort, mono), cpChannel ? [text(' / '), mono(cpChannel)] : undefined),
				row('Connection', ifSet(connection, mono)),
				row('Version', ifSet(str(channel, 'version') || str(v, 'counterparty_version'), value)),
				relayer(v),
			),
		}
	}
}

/** A channel upgrade step (never used on mainnet yet): '<verb> the upgrade of channel-5'. */
function upgradeStep(title: string, verb: string) {
	return (v: Value): Description => ({
		title,
		summary: [text(`${verb} the upgrade of `), mono(str(v, 'channel_id'))],
		rows: rows(row('Port', mono(str(v, 'port_id'))), row('Upgrade', json(v.fields ?? v.counterparty_upgrade_fields ?? v.counterparty_upgrade)), row('Signer', ifSet(str(v, 'signer'), address))),
	})
}

// --- Relayer fees, interchain accounts, wasm light clients ----------------------------------------------------------------

/** A relayer fee's rows: what the receive, acknowledgement and timeout relays each pay. */
const feeRows = (fee: Value | undefined) => [
	row('Receive fee', coins(asCoins(fee?.recv_fee))),
	row('Ack fee', coins(asCoins(fee?.ack_fee))),
	row('Timeout fee', coins(asCoins(fee?.timeout_fee))),
]

async function registerIca(v: Value, ctx: DescribeContext): Promise<Description> {
	const connection = str(v, 'connection_id')
	const chain = await connectionChain(connection)
	const opened = eventAttrs(ctx.events, 'channel_open_init')
	return {
		title: 'Register ICA',
		summary: [text('Register an interchain account'), ...onChain(chain, connection)],
		rows: rows(row('Owner', address(str(v, 'owner'))), row('Channel', ifSet(opened?.channel_id, mono)), row('Connection', mono(connection))),
	}
}

async function sendIcaTx(v: Value, ctx: DescribeContext): Promise<Description> {
	const connection = str(v, 'connection_id')
	const chain = await connectionChain(connection)
	const data = obj(v, 'packet_data')
	const timeoutNs = str(v, 'relative_timeout')
	return {
		title: 'Send ICA transaction',
		summary: [text('Run a transaction with an interchain account'), ...onChain(chain, connection)],
		rows: rows(
			row('Owner', address(str(v, 'owner'))),
			row('Data', ifSet(str(data, 'data'), code)),
			row('Memo', ifSet(str(data, 'memo'), value)),
			row('Timeout', /^\d+$/.test(timeoutNs) && timeoutNs !== '0' && value(`${fmtDec(String(Number(BigInt(timeoutNs) / 1_000_000_000n)))}s after sending`)),
			row('Connection', mono(connection)),
			sentSequence(ctx),
		),
	}
}

// --- Labels and specs --------------------------------------------------------------------------------------------------

const params = (label: string): MsgSpec => ({
	label,
	describe: (v) => ({ title: label, summary: [], rows: rows(authority(v), row('Params', json(v.params))) }),
})

export const specs: SpecMap = {
	// Transfers
	'ibc.applications.transfer.v1.MsgTransfer': { label: 'IBC transfer', describe: transfer },
	'ibc.applications.transfer.v1.MsgUpdateParams': params('Update IBC transfer params'),

	// Packets
	'ibc.core.channel.v1.MsgRecvPacket': {
		label: (v) => (isTransferPort(v, 'destination_port') ? 'Receive IBC transfer' : str(packetOf(v), 'destination_port') === 'icahost' ? 'Receive ICA packet' : 'Receive IBC packet'),
		describe: receive,
	},
	'ibc.core.channel.v1.MsgAcknowledgement': {
		label: (v) => (isTransferPort(v, 'source_port') ? 'Acknowledge transfer' : 'Acknowledge packet'),
		describe: acknowledge,
	},
	'ibc.core.channel.v1.MsgTimeout': { label: (v) => (isTransferPort(v, 'source_port') ? 'Refund IBC transfer' : 'Time out packet'), describe: timeout(false) },
	'ibc.core.channel.v1.MsgTimeoutOnClose': { label: (v) => (isTransferPort(v, 'source_port') ? 'Refund IBC transfer' : 'Time out packet'), describe: timeout(true) },

	// Light clients
	'ibc.core.client.v1.MsgCreateClient': { label: 'Create IBC client', describe: createClient },
	'ibc.core.client.v1.MsgUpdateClient': {
		label: (v) => (str(obj(v, 'client_message'), '@type').endsWith('Misbehaviour') ? 'Report misbehaviour' : 'Update IBC client'),
		describe: updateClient,
	},
	'ibc.core.client.v1.MsgUpgradeClient': { label: 'Upgrade IBC client', describe: upgradeClient },
	'ibc.core.client.v1.MsgSubmitMisbehaviour': { label: 'Report misbehaviour', describe: misbehaviour },
	'ibc.core.client.v1.MsgRecoverClient': {
		label: 'Recover IBC client',
		describe: (v) => ({
			title: 'Recover IBC client',
			summary: [text('Replace light client '), mono(str(v, 'subject_client_id')), text(' with '), mono(str(v, 'substitute_client_id'))],
			rows: rows(authority(v)),
		}),
	},
	'ibc.core.client.v1.MsgIBCSoftwareUpgrade': {
		label: 'Schedule IBC upgrade',
		describe: (v) => {
			const plan = obj(v, 'plan')
			const height = str(plan, 'height')
			return {
				title: 'Schedule IBC upgrade',
				summary: [text('Schedule IBC upgrade '), value(str(plan, 'name')), ...(/^\d+$/.test(height) && height !== '0' ? [text(' at block '), value(fmtDec(height))] : [])],
				rows: rows(authority(v), row('Info', ifSet(str(plan, 'info'), code)), row('Client state', json(v.upgraded_client_state))),
			}
		},
	},
	'ibc.core.client.v1.MsgUpdateParams': params('Update IBC client params'),

	// Connections
	'ibc.core.connection.v1.MsgConnectionOpenInit': { label: 'Open IBC connection', describe: connectionStep('Open IBC connection', 'Open', 'to', 'connection_open_init') },
	'ibc.core.connection.v1.MsgConnectionOpenTry': { label: 'Accept IBC connection', describe: connectionStep('Accept IBC connection', 'Accept', 'from', 'connection_open_try') },
	'ibc.core.connection.v1.MsgConnectionOpenAck': { label: 'Acknowledge IBC connection', describe: connectionStep('Acknowledge IBC connection', 'Acknowledge', 'to', 'connection_open_ack') },
	'ibc.core.connection.v1.MsgConnectionOpenConfirm': { label: 'Confirm IBC connection', describe: connectionStep('Confirm IBC connection', 'Confirm', 'to', 'connection_open_confirm') },
	'ibc.core.connection.v1.MsgUpdateParams': params('Update IBC connection params'),

	// Channels
	'ibc.core.channel.v1.MsgChannelOpenInit': { label: 'Open IBC channel', describe: channelStep('Open IBC channel', 'Open', 'to', 'channel_open_init') },
	'ibc.core.channel.v1.MsgChannelOpenTry': { label: 'Accept IBC channel', describe: channelStep('Accept IBC channel', 'Accept', 'from', 'channel_open_try') },
	'ibc.core.channel.v1.MsgChannelOpenAck': { label: 'Acknowledge IBC channel', describe: channelStep('Acknowledge IBC channel', 'Acknowledge', 'to', 'channel_open_ack') },
	'ibc.core.channel.v1.MsgChannelOpenConfirm': { label: 'Confirm IBC channel', describe: channelStep('Confirm IBC channel', 'Confirm', 'to', 'channel_open_confirm') },
	'ibc.core.channel.v1.MsgChannelCloseInit': { label: 'Close IBC channel', describe: channelStep('Close IBC channel', 'Close', 'to', 'channel_close_init') },
	'ibc.core.channel.v1.MsgChannelCloseConfirm': { label: 'Confirm channel close', describe: channelStep('Confirm channel close', 'Confirm closing', 'to', 'channel_close_confirm') },
	'ibc.core.channel.v1.MsgChannelUpgradeInit': { label: 'Start channel upgrade', describe: upgradeStep('Start channel upgrade', 'Start') },
	'ibc.core.channel.v1.MsgChannelUpgradeTry': { label: 'Accept channel upgrade', describe: upgradeStep('Accept channel upgrade', 'Accept') },
	'ibc.core.channel.v1.MsgChannelUpgradeAck': { label: 'Acknowledge channel upgrade', describe: upgradeStep('Acknowledge channel upgrade', 'Acknowledge') },
	'ibc.core.channel.v1.MsgChannelUpgradeConfirm': { label: 'Confirm channel upgrade', describe: upgradeStep('Confirm channel upgrade', 'Confirm') },
	'ibc.core.channel.v1.MsgChannelUpgradeOpen': { label: 'Open upgraded channel', describe: upgradeStep('Open upgraded channel', 'Complete') },
	'ibc.core.channel.v1.MsgChannelUpgradeTimeout': { label: 'Time out channel upgrade', describe: upgradeStep('Time out channel upgrade', 'Time out') },
	'ibc.core.channel.v1.MsgChannelUpgradeCancel': { label: 'Cancel channel upgrade', describe: upgradeStep('Cancel channel upgrade', 'Cancel') },
	'ibc.core.channel.v1.MsgPruneAcknowledgements': {
		label: 'Prune acknowledgements',
		describe: (v) => ({
			title: 'Prune acknowledgements',
			summary: [text('Prune up to '), value(fmtDec(str(v, 'limit') || '0')), text(' acknowledgements of '), mono(str(v, 'channel_id'))],
			rows: rows(row('Port', mono(str(v, 'port_id'))), relayer(v)),
		}),
	},
	'ibc.core.channel.v1.MsgUpdateParams': params('Update IBC channel params'),

	// Relayer fees (ICS-29)
	'ibc.applications.fee.v1.MsgPayPacketFee': {
		label: 'Pay relayer fee',
		describe: (v) => ({
			title: 'Pay relayer fee',
			summary: [text('Pay relayer fees for the next packet on '), mono(str(v, 'source_channel_id'))],
			rows: rows(...feeRows(obj(v, 'fee')), row('Payer', address(str(v, 'signer')))),
		}),
	},
	'ibc.applications.fee.v1.MsgPayPacketFeeAsync': {
		label: 'Pay relayer fee',
		describe: (v) => {
			const id = obj(v, 'packet_id')
			const fee = obj(v, 'packet_fee')
			return {
				title: 'Pay relayer fee',
				summary: [text('Pay relayer fees for packet '), value(str(id, 'sequence')), text(' on '), mono(str(id, 'channel_id'))],
				rows: rows(...feeRows(obj(fee, 'fee')), row('Refund to', ifSet(str(fee, 'refund_address'), address))),
			}
		},
	},
	'ibc.applications.fee.v1.MsgRegisterPayee': {
		label: 'Register relayer payee',
		describe: (v) => ({
			title: 'Register relayer payee',
			summary: [text('Pay fees of relayer '), address(str(v, 'relayer')), text(' to '), address(str(v, 'payee')), text(' on '), mono(str(v, 'channel_id'))],
			rows: rows(row('Port', mono(str(v, 'port_id')))),
		}),
	},
	'ibc.applications.fee.v1.MsgRegisterCounterpartyPayee': {
		label: 'Register counterparty payee',
		describe: (v) => ({
			title: 'Register counterparty payee',
			summary: [text('Pay receive fees of relayer '), address(str(v, 'relayer')), text(' to '), mono(str(v, 'counterparty_payee')), text(' on '), mono(str(v, 'channel_id'))],
			rows: rows(row('Port', mono(str(v, 'port_id')))),
		}),
	},

	// Interchain accounts (ICS-27)
	'ibc.applications.interchain_accounts.controller.v1.MsgRegisterInterchainAccount': { label: 'Register ICA', describe: registerIca },
	'ibc.applications.interchain_accounts.controller.v1.MsgSendTx': { label: 'Send ICA transaction', describe: sendIcaTx },
	'ibc.applications.interchain_accounts.controller.v1.MsgUpdateParams': params('Update ICA controller params'),
	'ibc.applications.interchain_accounts.host.v1.MsgUpdateParams': params('Update ICA host params'),
	'ibc.applications.interchain_accounts.host.v1.MsgModuleQuerySafe': {
		label: 'Query via ICA host',
		describe: (v) => {
			const paths = list(v, 'requests').map((r) => str(r as Value, 'path')).filter(Boolean)
			return {
				title: 'Query via ICA host',
				summary: [text('Run '), value(String(paths.length)), text(paths.length === 1 ? ' query' : ' queries'), text(' for an interchain account')],
				rows: rows(row('Queries', paths.length > 0 && code(paths.join('\n'))), row('Signer', address(str(v, 'signer')))),
			}
		},
	},

	// Wasm light clients (08-wasm)
	'ibc.lightclients.wasm.v1.MsgStoreCode': {
		label: 'Store light client code',
		describe: (v) => ({ title: 'Store light client code', summary: [text('Store wasm light client code')], rows: rows(authority(v)) }),
	},
	'ibc.lightclients.wasm.v1.MsgRemoveChecksum': {
		label: 'Remove light client code',
		describe: (v) => ({
			title: 'Remove light client code',
			summary: [text('Remove wasm light client code '), value(b64Hex(str(v, 'checksum')).slice(0, 12), { mono: true, title: b64Hex(str(v, 'checksum')) })],
			rows: rows(authority(v)),
		}),
	},
	'ibc.lightclients.wasm.v1.MsgMigrateContract': {
		label: 'Migrate light client',
		describe: (v) => ({
			title: 'Migrate light client',
			summary: [text('Migrate light client '), mono(str(v, 'client_id')), text(' to code '), value(b64Hex(str(v, 'checksum')).slice(0, 12), { mono: true, title: b64Hex(str(v, 'checksum')) })],
			rows: rows(row('Message', ifSet(str(v, 'msg'), (m) => code(fromBase64(m) ?? m))), authority(v)),
		}),
	},
}
