// Which chain sits at the other end of an IBC channel, connection or light client: the client's chain id, read from the
// LCD once per id for the page's life, shown by name for the chains Injective talks to most (the chain id otherwise).
import { lcd } from '$lib/injective/rpc'
import { text, value } from './parts'
import type { Part } from './types'

const NAMES: Record<string, string> = {
	'agoric-3': 'Agoric',
	'akashnet-2': 'Akash',
	'andromeda-1': 'Andromeda',
	'archway-1': 'Archway',
	'atomone-1': 'AtomOne',
	'axelar-dojo-1': 'Axelar',
	'bbn-1': 'Babylon',
	'bitsong-2b': 'BitSong',
	'carbon-1': 'Carbon',
	'cataclysm-1': 'Nibiru',
	'celestia': 'Celestia',
	'centauri-1': 'Composable',
	'chihuahua-1': 'Chihuahua',
	'columbus-5': 'Terra Classic',
	'comdex-1': 'Comdex',
	'core-1': 'Persistence',
	'coreum-mainnet-1': 'Coreum',
	'cosmoshub-4': 'Cosmos Hub',
	'crescent-1': 'Crescent',
	'dydx-mainnet-1': 'dYdX',
	'dymension_1100-1': 'Dymension',
	'elys-1': 'Elys',
	'evmos_9001-2': 'Evmos',
	'fetchhub-4': 'Fetch.ai',
	'gravity-bridge-3': 'Gravity Bridge',
	'haqq_11235-1': 'HAQQ',
	'injective-1': 'Injective',
	'irishub-1': 'IRISnet',
	'ixo-5': 'ixo',
	'juno-1': 'Juno',
	'kaiyo-1': 'Kujira',
	'kava_2222-10': 'Kava',
	'lava-mainnet-1': 'Lava',
	'mantra-1': 'MANTRA',
	'migaloo-1': 'Migaloo',
	'neutron-1': 'Neutron',
	'noble-1': 'Noble',
	'omniflixhub-1': 'OmniFlix',
	'Oraichain': 'Oraichain',
	'osmosis-1': 'Osmosis',
	'pacific-1': 'Sei',
	'phoenix-1': 'Terra',
	'pryzm-1': 'Pryzm',
	'quicksilver-2': 'Quicksilver',
	'regen-1': 'Regen',
	'secret-4': 'Secret',
	'sentinelhub-2': 'Sentinel',
	'shentu-2.2': 'Shentu',
	'sommelier-3': 'Sommelier',
	'ssc-1': 'Saga',
	'stargaze-1': 'Stargaze',
	'stride-1': 'Stride',
	'teritori-1': 'Teritori',
	'thorchain-1': 'THORChain',
	'umee-1': 'UX',
	'wormchain': 'Wormhole Gateway',
	'xrplevm_1440000-1': 'XRPL EVM',
	'zigchain-1': 'ZIGChain',
}

/** A chain's display name: 'osmosis-1' → 'Osmosis'; an unknown chain keeps its id. */
export const chainName = (chainId: string) => NAMES[chainId] ?? chainId

/** A chain as a sentence part: its name, the chain id on hover. */
export const chainPart = (chainId: string): Part => value(chainName(chainId), { title: chainId })

/** ' on Osmosis' (or ' to Osmosis'…), or ' via channel-8' when the chain isn't known: "Send 5 INJ to osmo1… on Osmosis". */
export const onChain = (chainId: string | undefined, channel: string, prep = 'on'): Part[] =>
	chainId ? [text(` ${prep} `), chainPart(chainId)] : channel ? [text(' via '), value(channel, { mono: true })] : []

type ClientState = { client_state?: { chain_id?: string } }
type Identified = { identified_client_state?: ClientState }

/** One request per path; a failed one is forgotten (asked again next time), an answer without a chain id is kept. */
const cache = new Map<string, Promise<string | undefined>>()
function chainIdAt(path: string, pick: (body: Identified & ClientState) => string | undefined): Promise<string | undefined> {
	let p = cache.get(path)
	if (!p) {
		p = lcd<Identified & ClientState>(path).then((body) => pick(body) || undefined)
		cache.set(path, p)
		p.catch(() => cache.delete(path))
	}
	// A lookup that fails leaves the chain unnamed: the describer falls back to the channel id.
	return p.catch(() => undefined)
}

const seg = encodeURIComponent

/** The chain at the other end of one of Injective's channels ('transfer', 'channel-8' → 'osmosis-1'). */
export const channelChain = (port: string, channel: string) =>
	port && channel
		? chainIdAt(`/ibc/core/channel/v1/channels/${seg(channel)}/ports/${seg(port)}/client_state`, (b) => b.identified_client_state?.client_state?.chain_id)
		: Promise.resolve(undefined)

/** The chain an Injective light client follows ('07-tendermint-19' → 'osmosis-1'). */
export const clientChain = (clientId: string) =>
	clientId ? chainIdAt(`/ibc/core/client/v1/client_states/${seg(clientId)}`, (b) => b.client_state?.chain_id) : Promise.resolve(undefined)

/** The chain at the other end of one of Injective's connections ('connection-14' → 'osmosis-1'). */
export const connectionChain = (connectionId: string) =>
	connectionId
		? chainIdAt(`/ibc/core/connection/v1/connections/${seg(connectionId)}/client_state`, (b) => b.identified_client_state?.client_state?.chain_id)
		: Promise.resolve(undefined)
