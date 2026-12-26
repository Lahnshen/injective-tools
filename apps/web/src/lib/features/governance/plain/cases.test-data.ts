// One trimmed real proposal per family of messages (ids are mainnet's), for plain.test.ts.
import { DENOMS, legacy, MARKET_IDS, proposal } from './fixtures.test-data'
import type { Proposal } from './types'

const GOV = 'inj10d07y265gmmuvt4z0w9aw880jnsr700jstypyt'
const BATCH = '/injective.exchange.v2.MsgBatchExchangeModification'

export const CASES: Record<string, Proposal> = {
	// #708, a legacy launch in base units.
	launch: proposal(708, 'passed', [
		legacy({
			'@type': '/injective.exchange.v1beta1.SpotMarketLaunchProposal',
			title: 'Launch NEXO/WBTC spot market',
			ticker: 'NEXO/WBTC',
			base_denom: DENOMS.nexo,
			quote_denom: DENOMS.wbtc,
			min_price_tick_size: '0.000000000000000001',
			min_quantity_tick_size: '10000000000000000.000000000000000000',
			maker_fee_rate: '-0.000050000000000000',
			taker_fee_rate: '0.000500000000000000',
			min_notional: '100.000000000000000000',
			admin_info: { admin: '', admin_permissions: 0 },
			base_decimals: 18,
			quote_decimals: 8,
		}),
	]),
	// #611 while it was open: the market had 5x.
	update: proposal(611, 'voting', [
		{
			'@type': BATCH,
			sender: GOV,
			proposal: {
				title: 'Update LIT Oracle Feed and Margin Requirements on Injective Exchange dApps',
				derivative_market_param_update_proposals: [
					{
						title: 'LIT/USDT PERP oracle feed update',
						market_id: MARKET_IDS.lit,
						initial_margin_ratio: '0.181818000000000000',
						maintenance_margin_ratio: '0.100000000000000000',
						status: 'Unspecified',
						ticker: '',
						has_disabled_minimal_protocol_fee: 'NoUpdate',
						cross_margin_eligibility: 'CM_ELIGIBILITY_UNSPECIFIED',
					},
				],
			},
		},
	]),
	// #726's settlement.
	settle: proposal(726, 'voting', [
		{
			'@type': BATCH,
			sender: GOV,
			proposal: { title: 'Settle ARKB Perpetuals', market_forced_settlement_proposals: [{ title: 'Settle ARKB/USDC PERP market', market_id: MARKET_IDS.arkb }] },
		},
	]),
	// #723, two of its six payments.
	spend: proposal(723, 'passed', [
		{
			'@type': '/injective.exchange.v2.MsgBatchCommunityPoolSpend',
			sender: GOV,
			proposal: {
				title: 'OLP Reward Disbursement – Epoch 65',
				proposals: [
					{ title: '.', recipient: 'inj1exyaj8xflhqvrs5x30lxms4egya4v527tzu2xq', amount: [{ denom: 'inj', amount: '2835168000000000000000' }] },
					{ title: '.', recipient: 'inj1l364lzl5mmmxqj5zrpymh2ngr2n9nqngxs9tug', amount: [{ denom: 'inj', amount: '2817447000000000000000' }] },
				],
			},
		},
	]),
	// #725.
	upgrade: proposal(725, 'passed', [
		{ '@type': '/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade', authority: GOV, plan: { name: 'v1.21.1', time: '0001-01-01T00:00:00Z', height: '196423000', info: 'v1.21.1' } },
	]),
	// #729, a text proposal.
	text: proposal(729, 'voting', [], 'Injective Frontier: Post-Quantum Testnet Launch'),
	// #702-style upload; the bytes are left out.
	storeCode: proposal(702, 'passed', [
		{ '@type': '/cosmwasm.wasm.v1.MsgStoreCode', sender: GOV, wasm_byte_code: '<204800 chars>', instantiate_permission: { permission: 'Everybody', addresses: [] } },
	]),
	// #472, compared with #443 before it.
	mint: proposal(472, 'passed', [
		{
			'@type': '/cosmos.mint.v1beta1.MsgUpdateParams',
			authority: GOV,
			params: { mint_denom: 'inj', inflation_rate_change: '0.5', inflation_max: '0.08875', inflation_min: '0.04625', goal_bonded: '0.6', blocks_per_year: '63072000' },
		},
	]),
	// #203, a legacy parameter change.
	paramChange: proposal(203, 'passed', [
		legacy({ '@type': '/cosmos.params.v1beta1.ParameterChangeProposal', title: 'Increase the Validator Set to 60', changes: [{ subspace: 'staking', key: 'MaxValidators', value: '60' }] }),
	]),
	// #625.
	oracle: proposal(625, 'passed', [
		legacy({ '@type': '/injective.oracle.v1beta1.GrantProviderPrivilegeProposal', title: 'Merlin Market Testnet Provider Oracle', provider: 'Merlin', relayers: ['inj12pv3kdkeq0pmnh4sftackdppvhc0kfktelfk9v'] }),
	]),
	// #595, two light clients.
	ibc: proposal(595, 'passed', [
		{ '@type': '/ibc.core.client.v1.MsgRecoverClient', subject_client_id: '07-tendermint-135', substitute_client_id: '07-tendermint-320', signer: GOV },
		{ '@type': '/ibc.core.client.v1.MsgRecoverClient', subject_client_id: '07-tendermint-144', substitute_client_id: '07-tendermint-321', signer: GOV },
	]),
	// #594.
	tokenPair: proposal(594, 'passed', [{ '@type': '/injective.erc20.v1beta1.MsgCreateTokenPair', sender: GOV, token_pair: { bank_denom: DENOMS.drugs, erc20_address: '' } }]),
}

/** #443, the mint change before #472. */
export const MINT_BEFORE = proposal(443, 'passed', [
	{
		'@type': '/cosmos.mint.v1beta1.MsgUpdateParams',
		authority: GOV,
		params: { mint_denom: 'inj', inflation_rate_change: '0.5', inflation_max: '0.0925', inflation_min: '0.0475', goal_bonded: '0.6', blocks_per_year: '63072000' },
	},
])

/** #199, the staking change before #203. */
export const STAKING_BEFORE = proposal(199, 'passed', [
	legacy({ '@type': '/cosmos.params.v1beta1.ParameterChangeProposal', title: 'Increase the Validator Set to 50', changes: [{ subspace: 'staking', key: 'MaxValidators', value: '50' }] }),
])
