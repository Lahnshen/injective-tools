// What a proposal does in a few words, from its type names alone: the list's line under each title. Kept apart from the
// decoder so the list loads only this.
import { IBC_TYPES, UPGRADE_TYPES } from './chain'
import { CONTRACT_TYPES } from './contracts'
import { MONEY_TYPES } from './money'
import { ORACLE_TYPES } from './oracle'
import { moduleOf } from './params'
import type { Phrase } from './say'
import type { Topic } from './types'

/** 'Launch spot market' → "Launches spot market"; 'Update params' → "Updates params". */
export function fallbackPhrase(label: string): Phrase {
	const [first = 'Run', ...rest] = label.split(' ')
	const base = first.toLowerCase()
	const present = /(s|sh|ch|x|z)$/.test(base) ? `${base}es` : /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ies` : `${base}s`
	const past = base.endsWith('e') ? `${base}d` : /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ied` : `${base}ed`
	return { verb: [present, past], rest: rest.join(' ').toLowerCase() || 'a change on the chain' }
}

const KINDS: [test: (name: string, type: string) => boolean, topic: Topic, short: string][] = [
	[(n) => n === 'TextProposal', 'text', 'Asks the community’s opinion'],
	[(n) => n === 'SpotMarketLaunchProposal', 'market', 'Lists a new spot market'],
	[(n) => n === 'PerpetualMarketLaunchProposal', 'market', 'Lists a new perpetual market'],
	[(n) => n === 'ExpiryFuturesMarketLaunchProposal', 'market', 'Lists a new futures market'],
	[(n) => n === 'BinaryOptionsMarketLaunchProposal', 'market', 'Lists a binary options market'],
	[(n) => n === 'MarketForcedSettlementProposal', 'market', 'Closes and settles a market'],
	[(n) => /MarketParamUpdateProposal$|BinaryOptionsMarketParamUpdate/.test(n), 'market', 'Changes a market’s settings'],
	[(n) => /BatchExchangeModification/.test(n), 'market', 'Changes exchange markets'],
	[(n) => n === 'FeeDiscountProposal', 'fees', 'Sets trading fee discounts'],
	[(n) => n === 'TradingRewardCampaignLaunchProposal', 'rewards', 'Starts trading rewards'],
	[(n) => n === 'TradingRewardCampaignUpdateProposal', 'rewards', 'Changes trading rewards'],
	[(n) => n === 'TradingRewardPendingPointsUpdateProposal', 'rewards', 'Changes trading reward points'],
	[(n) => n === 'ExchangeEnableProposal', 'market', 'Turns on trading'],
	[(n) => n === 'UpdateDenomDecimalsProposal', 'token', 'Sets token decimals'],
	[(n) => n === 'DenomMinNotionalProposal', 'market', 'Sets smallest order values'],
	[(n) => MONEY_TYPES.has(n), 'money', 'Pays out of the community pool'],
	[(n) => /^Cancel|MsgCancelUpgrade/.test(n), 'upgrade', 'Cancels a planned upgrade'],
	[(n) => UPGRADE_TYPES.has(n), 'upgrade', 'Upgrades the chain’s software'],
	[(n) => /StoreCode/.test(n) && !/Migrate|Instantiate/.test(n), 'contract', 'Uploads contract code'],
	[(n) => /Instantiate/.test(n), 'contract', 'Creates a contract'],
	[(n) => /Migrate/.test(n), 'contract', 'Switches a contract to new code'],
	[(n) => /Pin/.test(n), 'contract', 'Keeps contract code loaded'],
	[(n) => /Sudo/.test(n), 'contract', 'Changes a contract'],
	[(n) => /ContractRegistration|ContractDeregistration/.test(n), 'contract', 'Changes which contracts run every block'],
	[(n) => CONTRACT_TYPES.has(n), 'contract', 'Changes a contract'],
	[(n) => n === 'MsgAddCodeUploadParamsAddresses', 'access', 'Lets more addresses upload code'],
	[(n) => n === 'MsgRemoveCodeUploadParamsAddresses', 'access', 'Stops addresses uploading code'],
	[(n) => /Band/.test(n), 'prices', 'Changes Band price feeds'],
	[(n) => ORACLE_TYPES.has(n), 'prices', 'Changes who publishes prices'],
	[(n) => IBC_TYPES.has(n), 'bridge', 'Restores a connection to another chain'],
	[(n) => /DenomMetadata/.test(n), 'token', 'Sets a token’s name and decimals'],
	[(n) => n === 'MsgCreateTokenPair', 'token', 'Links a token to the EVM'],
	[(n) => n === 'MsgDeleteTokenPair', 'token', 'Unlinks a token from the EVM'],
	[(n) => /Namespace|ActorRoles/.test(n), 'access', 'Changes a token’s permissions'],
	[(n) => n === 'ParameterChangeProposal', 'setting', 'Changes chain settings'],
]

const MODULE_SHORT: Record<string, [Topic, string]> = {
	exchange: ['market', 'Changes exchange settings'],
	mint: ['staking', 'Changes INJ minting'],
	staking: ['staking', 'Changes staking settings'],
	distribution: ['staking', 'Changes reward settings'],
	slashing: ['staking', 'Changes validator penalties'],
	gov: ['setting', 'Changes governance rules'],
	consensus: ['setting', 'Changes block settings'],
	txfees: ['fees', 'Changes transaction fees'],
	evm: ['setting', 'Changes EVM settings'],
	wasm: ['access', 'Changes who can upload code'],
	wasmx: ['setting', 'Changes contract automation'],
	auction: ['money', 'Changes the burn auction'],
	peggy: ['bridge', 'Changes the Ethereum bridge'],
	oracle: ['prices', 'Changes price feed settings'],
	tokenfactory: ['token', 'Changes token creation'],
	insurance: ['setting', 'Changes insurance funds'],
	erc20: ['token', 'Changes ERC-20 settings'],
	permissions: ['access', 'Changes token permissions'],
}

/** One type's topic and words; undefined when nothing here knows it. */
function kindOfType(type: string): { topic: Topic; short: string } | undefined {
	const t = type.replace(/^\//, '')
	const name = t.split('.').pop() ?? t
	if (name === 'MsgUpdateParams') {
		const [topic, short] = MODULE_SHORT[moduleOf(t)] ?? ['setting', 'Changes chain settings']
		return { topic, short }
	}
	const hit = KINDS.find(([test]) => test(name, t))
	return hit ? { topic: hit[1], short: hit[2] } : undefined
}

/**
 * What a proposal does in a few words, from its type names alone (the list has no more): "Lists a new spot market",
 * "Pays out of the community pool". `fallback` labels a type nothing here knows (the explorer's label).
 */
export function plainKind(types: string[], fallback: (type: string) => string = (t) => t.split('.').pop() ?? t): { topic: Topic; short: string } {
	if (!types.length) return { topic: 'text', short: 'Asks the community’s opinion' }
	const kinds = types.map((t) => kindOfType(t) ?? { topic: 'setting' as Topic, short: fallbackPhrase(fallback(t)).verb[0].replace(/^./, (c) => c.toUpperCase()) + ' ' + fallbackPhrase(fallback(t)).rest })
	const shorts = [...new Set(kinds.map((k) => k.short))]
	const short = shorts.length === 1 ? shorts[0] : shorts.length === 2 ? `${shorts[0]} and ${shorts[1].charAt(0).toLowerCase()}${shorts[1].slice(1)}` : `${shorts[0]} and more`
	return { topic: kinds[0].topic, short }
}
