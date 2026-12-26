// A module's settings in words (MsgUpdateParams, and the old ParameterChangeProposal): every field's plain name, unit
// and purpose, and what really changes. A MsgUpdateParams carries the whole set: it's compared with the chain now while
// the proposal is open, and with the last earlier passed proposal of the same kind once it ended, when nothing (no
// software upgrade) could have changed the settings in between. With nothing certain to compare with, only the few
// settings that matter most are listed, and the meaning says the whole set is written again.
import { isObj, str, type Value } from './fields'
import { emptyPart, type Ctx, type Msg, type Part, type Phrase, tensed, unchanged, type Word } from './say'
import type { Change, Topic } from './types'
import { addr, cap, clean, duration, group, isDecimal, leverage, list, num, pct, plural, shiftDec, toHumanAmount, trimDec, uncap, when } from './words'

type Unit =
	| 'pct'
	| 'fee'
	| 'hourly'
	| 'leverage'
	| 'inj'
	| 'coin'
	| 'coins'
	| 'seconds'
	| 'duration'
	| 'ms'
	| 'ns'
	| 'count'
	| 'blocks'
	| 'gas'
	| 'bytes'
	| 'bool'
	| 'height'
	| 'addresses'
	| 'markets'
	| 'list'
	| 'text'
	| 'enum'
	| 'gasPrice'
	| 'times'
	| 'json'
	| 'access'
	| 'skip'

type Field = {
	what: string
	unit: Unit
	why?: string
	/** How much it matters to a holder, 1 first: listed first, and alone when nothing is known to compare with. */
	rank?: number
	/** A sentence for the meaning when it changes. */
	means?: string
	word?: Word
	/** A list's item, for "Adds 2 exchange admins". */
	item?: string
}

const ENUMS: Record<string, string> = {
	Everybody: 'Anyone',
	Nobody: 'Nobody',
	AnyOfAddresses: 'Only listed addresses',
	OnlyAddress: 'One address',
	SmartContractsOnly: 'Smart contracts only',
	BeginBlockerSmartContractsOnly: 'Contracts run each block only',
	Everyone: 'Anyone',
	Unspecified: 'Not set',
	DURATION_10M: '10 minutes',
	DURATION_1M: '1 minute',
	DURATION_30M: '30 minutes',
	DURATION_1H: '1 hour',
	DURATION_2M: '2 minutes',
	DURATION_5M: '5 minutes',
}

const EXCHANGE: Record<string, Field> = {
	spot_market_instant_listing_fee: { what: 'Fee to list a spot market without a vote', unit: 'coin', rank: 3, why: 'Anyone can open a spot market by paying this fee instead of asking governance.' },
	derivative_market_instant_listing_fee: { what: 'Fee to list a derivative market without a vote', unit: 'coin', rank: 3, why: 'Anyone can open a perpetual or futures market by paying this fee, when that’s allowed.' },
	binary_options_market_instant_listing_fee: { what: 'Fee to list a binary options market', unit: 'coin', rank: 4 },
	default_spot_maker_fee_rate: { what: 'Maker fee for new spot markets', unit: 'fee', rank: 2, word: 'makerTaker', why: 'Used by spot markets that are opened without fees of their own.' },
	default_spot_taker_fee_rate: { what: 'Taker fee for new spot markets', unit: 'fee', rank: 2, word: 'makerTaker', why: 'Used by spot markets that are opened without fees of their own.' },
	default_derivative_maker_fee_rate: { what: 'Maker fee for new derivative markets', unit: 'fee', rank: 2, word: 'makerTaker' },
	default_derivative_taker_fee_rate: { what: 'Taker fee for new derivative markets', unit: 'fee', rank: 2, word: 'makerTaker' },
	default_initial_margin_ratio: { what: 'Most leverage for new derivative markets', unit: 'leverage', rank: 3, word: 'leverage' },
	default_maintenance_margin_ratio: { what: 'Liquidation margin for new derivative markets', unit: 'pct', rank: 4, word: 'liquidation' },
	default_reduce_margin_ratio: { what: 'Margin to reduce a position on new markets', unit: 'pct', rank: 5 },
	default_funding_interval: { what: 'How often funding is paid', unit: 'seconds', rank: 4, word: 'funding' },
	funding_multiple: { what: 'Funding times line up on multiples of', unit: 'seconds', rank: 6 },
	relayer_fee_share_rate: { what: 'Share of fees paid to the app that sent the order', unit: 'pct', rank: 3 },
	default_hourly_funding_rate_cap: { what: 'Most funding per hour on new markets', unit: 'hourly', rank: 4, word: 'funding' },
	default_hourly_interest_rate: { what: 'Interest part of funding on new markets', unit: 'hourly', rank: 5, word: 'funding' },
	max_derivative_order_side_count: { what: 'Most orders one account can have on each side of a derivative market', unit: 'count', rank: 5 },
	inj_reward_staked_requirement_threshold: { what: 'Staked INJ needed for full trading rewards', unit: 'inj', rank: 3, word: 'rewardPoints' },
	trading_rewards_vesting_duration: { what: 'Time before trading rewards can be claimed', unit: 'seconds', rank: 4 },
	liquidator_reward_share_rate: { what: 'Share of what’s left of a liquidated position paid to the liquidator', unit: 'pct', rank: 4, word: 'liquidation' },
	atomic_market_order_access_level: { what: 'Who can place orders that fill within the same transaction', unit: 'enum', rank: 5 },
	spot_atomic_market_order_fee_multiplier: { what: 'Fee multiplier for spot orders that fill at once in a contract call', unit: 'times', rank: 6 },
	derivative_atomic_market_order_fee_multiplier: { what: 'Fee multiplier for derivative orders that fill at once in a contract call', unit: 'times', rank: 6 },
	binary_options_atomic_market_order_fee_multiplier: { what: 'Fee multiplier for binary options orders that fill at once in a contract call', unit: 'times', rank: 6 },
	minimal_protocol_fee_rate: { what: 'Smallest protocol fee per trade', unit: 'fee', rank: 3 },
	is_instant_derivative_market_launch_enabled: { what: 'listing derivative markets without a vote', unit: 'bool', rank: 3 },
	post_only_mode_height_threshold: {
		what: 'Orders only wait in the book until',
		unit: 'height',
		rank: 4,
		why: 'Until then orders can be placed but don’t trade at once, so the order books fill up again after an upgrade.',
		means: 'For a short while after the planned block, orders only wait in the book: nothing trades at once.',
	},
	post_only_mode_blocks_amount: { what: 'Blocks of waiting-only orders after an upgrade', unit: 'blocks', rank: 5 },
	min_post_only_mode_downtime_duration: { what: 'Chain halt that starts waiting-only orders', unit: 'enum', rank: 6 },
	post_only_mode_blocks_amount_after_downtime: { what: 'Blocks of waiting-only orders after a halt', unit: 'blocks', rank: 6 },
	margin_decrease_price_timestamp_threshold_seconds: { what: 'Oldest price allowed when taking margin out', unit: 'seconds', rank: 6 },
	exchange_admins: { what: 'Exchange admins', unit: 'addresses', rank: 2, item: 'exchange admin', why: 'Accounts that can change some market settings without a vote.', means: 'Exchange admins can change some market settings without a vote.' },
	inj_auction_max_cap: { what: 'Most INJ the exchange adds to each burn auction', unit: 'inj', rank: 4, word: 'burnAuction' },
	fixed_gas_enabled: { what: 'fixed gas for exchange messages', unit: 'bool', rank: 2, word: 'gas', means: 'Trading transactions use the same amount of gas every time, so their fees are predictable.' },
	emit_legacy_version_events: { what: 'old-style exchange event records', unit: 'bool', rank: 7, why: 'For apps that still read the exchange’s older event format.' },
	white_knight_liquidators: {
		what: 'White-knight liquidators',
		unit: 'addresses',
		rank: 1,
		item: 'white-knight liquidator',
		why: 'Accounts allowed to take over positions that are being liquidated.',
		means: 'These accounts may take over positions that are being liquidated, rather than have them closed on the market.',
	},
	white_knight_liquidator_reward_share_rate: { what: 'Share of the liquidation reward paid to a white-knight liquidator', unit: 'pct', rank: 3, word: 'whiteKnight' },
	'cross_margin_params.positive_upnl_haircut_rate': { what: 'Share of unrealized profit not counted as margin', unit: 'pct', rank: 4 },
	'cross_margin_params.fees_buffer': { what: 'Margin kept aside for fees', unit: 'pct', rank: 6 },
	'cross_margin_params.perpetual_enabled': { what: 'cross margin on perpetual markets', unit: 'bool', rank: 3 },
	'cross_margin_params.expiry_enabled': { what: 'cross margin on futures markets', unit: 'bool', rank: 3 },
	'cross_margin_params.max_active_derivative_markets_per_pool': { what: 'Most markets in one cross-margin account', unit: 'count', rank: 5 },
	'cross_margin_params.emergency_paused': { what: 'the emergency pause of cross margin', unit: 'bool', rank: 2 },
	'cross_margin_params.backstop_margin_ratio': { what: 'Margin at which the backstop takes over a cross-margin account', unit: 'pct', rank: 5 },
	'cross_margin_params.partial_liquidation_ratio': { what: 'Share of a position closed in a partial liquidation', unit: 'pct', rank: 5 },
	'cross_margin_params.liquidation_cooldown_blocks': { what: 'Blocks between two liquidations of one account', unit: 'blocks', rank: 6 },
	'cross_margin_params.max_cross_margin_spot_orders_per_subaccount_per_denom': { what: 'Most cross-margin spot orders per account and token', unit: 'count', rank: 6 },
	'cross_margin_params.util_ratio': { what: 'Share of cross margin that can be in use', unit: 'pct', rank: 5 },
	'cross_margin_params.max_isolated_active_derivative_markets_per_subaccount_per_denom': { what: 'Most isolated-margin markets per account and token', unit: 'count', rank: 6 },
	'cross_margin_params.liquidation_rfq_contract_address': { what: 'Contracts that liquidate by request for quote', unit: 'addresses', rank: 6, item: 'contract' },
	'swap_params.enabled': { what: 'swaps on the exchange', unit: 'bool', rank: 3 },
	'swap_params.allowed_markets': { what: 'Markets swaps can go through', unit: 'markets', rank: 4, item: 'market' },
	'outflow_guard_params.enabled': { what: 'the outflow guard', unit: 'bool', rank: 2, why: 'It limits how much can leave the exchange in a short time.' },
	'outflow_guard_params.max_outflow_ratio': { what: 'Most that can leave the exchange in one period', unit: 'pct', rank: 3 },
	'outflow_guard_params.tracked_denoms': { what: 'Tokens the outflow guard watches', unit: 'json', rank: 4 },
	'cross_margin_params.enabled_quote_denoms': { what: 'Tokens cross margin works in', unit: 'list', rank: 5, item: 'token' },
	deprecated_enforced_restrictions_contracts: { what: 'Old list of restricted contracts', unit: 'list', rank: 8, item: 'contract' },
	min_expiry_futures_market_duration_seconds: { what: 'Shortest life of a new futures market', unit: 'seconds', rank: 6 },
}

/** Every module's fields, by the module's name in its type ('cosmos.mint.v1beta1' → 'mint'). */
const MODULES: Record<string, Record<string, Field>> = {
	exchange: EXCHANGE,
	mint: {
		mint_denom: { what: 'Token minted', unit: 'skip' },
		inflation_rate_change: { what: 'Fastest the inflation rate can move in a year', unit: 'pct', rank: 3, word: 'inflation' },
		inflation_max: {
			what: 'Highest yearly inflation',
			unit: 'pct',
			rank: 1,
			word: 'inflation',
			means: 'Inflation is the new INJ paid to stakers: a lower ceiling means lower staking rewards and slower supply growth.',
		},
		inflation_min: { what: 'Lowest yearly inflation', unit: 'pct', rank: 1, word: 'inflation', means: 'A lower floor lets staking rewards fall further when much INJ is staked.' },
		goal_bonded: { what: 'Target share of INJ staked', unit: 'pct', rank: 2, why: 'Inflation rises while less than this is staked and falls while more is.' },
		blocks_per_year: { what: 'Blocks a year that inflation is spread over', unit: 'count', rank: 4, why: 'New INJ is minted a little every block; this tells the chain how many blocks a year has.' },
	},
	staking: {
		unbonding_time: { what: 'Time to unstake', unit: 'duration', rank: 1, word: 'staking', means: 'Unstaked INJ stays locked, without rewards, for this long.' },
		max_validators: {
			what: 'Number of validators',
			unit: 'count',
			rank: 1,
			word: 'validator',
			means: 'Only the validators with the most stake make blocks; stakers whose validator drops out stop earning rewards until they move their stake.',
		},
		max_entries: { what: 'Most unstakes in progress at once with one validator', unit: 'count', rank: 4 },
		historical_entries: { what: 'Past validator sets the chain keeps', unit: 'count', rank: 6 },
		bond_denom: { what: 'Token staked', unit: 'skip' },
		min_commission_rate: { what: 'Lowest commission a validator may charge', unit: 'pct', rank: 2, word: 'validator' },
	},
	distribution: {
		community_tax: { what: 'Share of rewards that goes to the community pool', unit: 'pct', rank: 1, word: 'communityPool', means: 'Stakers get a little more or less of the rewards, and the community pool the rest.' },
		base_proposer_reward: { what: 'Base reward for the validator that makes a block', unit: 'pct', rank: 4 },
		bonus_proposer_reward: { what: 'Bonus reward for the validator that makes a block', unit: 'pct', rank: 4 },
		withdraw_addr_enabled: { what: 'sending rewards to another address', unit: 'bool', rank: 4 },
	},
	slashing: {
		signed_blocks_window: { what: 'Blocks over which validators’ uptime is counted', unit: 'blocks', rank: 3 },
		min_signed_per_window: { what: 'Least share of blocks a validator must sign', unit: 'pct', rank: 2 },
		downtime_jail_duration: { what: 'Time a validator is suspended for downtime', unit: 'duration', rank: 3 },
		slash_fraction_double_sign: { what: 'Stake cut for signing two blocks at once', unit: 'pct', rank: 1, means: 'Stakers of a validator that misbehaves lose this share of their stake.' },
		slash_fraction_downtime: { what: 'Stake cut for downtime', unit: 'pct', rank: 1, means: 'Stakers of a validator that goes offline lose this share of their stake.' },
	},
	gov: {
		min_deposit: { what: 'Deposit a proposal needs', unit: 'coins', rank: 1 },
		expedited_min_deposit: { what: 'Deposit an expedited proposal needs', unit: 'coins', rank: 2, word: 'expedited' },
		max_deposit_period: { what: 'Time to collect the deposit', unit: 'duration', rank: 3 },
		voting_period: { what: 'Voting time', unit: 'duration', rank: 1 },
		expedited_voting_period: { what: 'Voting time of an expedited proposal', unit: 'duration', rank: 2, word: 'expedited' },
		quorum: { what: 'Share of staked INJ that must vote', unit: 'pct', rank: 1 },
		threshold: { what: 'Share of Yes votes needed to pass', unit: 'pct', rank: 1 },
		expedited_threshold: { what: 'Share of Yes votes an expedited proposal needs', unit: 'pct', rank: 2, word: 'expedited' },
		veto_threshold: { what: 'Share of No with veto that rejects a proposal', unit: 'pct', rank: 2 },
		min_initial_deposit_ratio: { what: 'Share of the deposit needed when submitting', unit: 'pct', rank: 3 },
		min_deposit_ratio: { what: 'Smallest deposit one account may add', unit: 'pct', rank: 4 },
		burn_vote_quorum: { what: 'burning deposits of proposals that miss the quorum', unit: 'bool', rank: 3 },
		burn_proposal_deposit_prevote: { what: 'burning deposits of proposals that never reach a vote', unit: 'bool', rank: 3 },
		burn_vote_veto: { what: 'burning deposits of vetoed proposals', unit: 'bool', rank: 3 },
		proposal_cancel_ratio: { what: 'Share of the deposit lost when a proposal is cancelled', unit: 'pct', rank: 5 },
		proposal_cancel_dest: { what: 'Where cancelled deposits go', unit: 'text', rank: 6 },
		min_deposit_ratio_for_expedited: { what: 'Smallest deposit for an expedited proposal', unit: 'pct', rank: 6 },
	},
	consensus: {
		'block.max_bytes': { what: 'Largest block', unit: 'bytes', rank: 3 },
		'block.max_gas': { what: 'Most gas a block can hold', unit: 'gas', rank: 1, word: 'gas', means: 'Each block can fit more (or fewer) transactions.' },
		'evidence.max_age_num_blocks': { what: 'Blocks during which evidence of misbehaviour counts', unit: 'blocks', rank: 4 },
		'evidence.max_age_duration': { what: 'Time during which evidence of misbehaviour counts', unit: 'duration', rank: 4 },
		'evidence.max_bytes': { what: 'Most evidence in one block', unit: 'bytes', rank: 5 },
		'validator.pub_key_types': { what: 'Key types validators may use', unit: 'list', rank: 5 },
		'abci.vote_extensions_enable_height': { what: 'Vote extensions start at', unit: 'height', rank: 5 },
		'version.app': { what: 'App version', unit: 'skip' },
	},
	txfees: {
		max_gas_wanted_per_tx: { what: 'Most gas one transaction may use', unit: 'gas', rank: 2, word: 'gas' },
		high_gas_tx_threshold: { what: 'Gas above which a transaction counts as heavy', unit: 'gas', rank: 4 },
		min_gas_price_for_high_gas_tx: { what: 'Lowest gas price for heavy transactions', unit: 'gasPrice', rank: 4 },
		mempool1559_enabled: { what: 'a gas price that follows demand', unit: 'bool', rank: 2, why: 'Like Ethereum’s: the price rises while blocks are full and falls while they aren’t.' },
		min_gas_price: { what: 'Lowest gas price', unit: 'gasPrice', rank: 1, word: 'gas', means: 'Transaction fees are gas times the gas price.' },
		default_base_fee_multiplier: { what: 'Starting gas price as a multiple of the lowest', unit: 'times', rank: 5 },
		max_base_fee_multiplier: { what: 'Highest gas price as a multiple of the lowest', unit: 'times', rank: 3 },
		reset_interval: { what: 'Blocks between gas price resets', unit: 'blocks', rank: 5 },
		max_block_change_rate: { what: 'Most the gas price may move in one block', unit: 'pct', rank: 5 },
		target_block_space_percent_rate: { what: 'Block fullness the gas price aims for', unit: 'pct', rank: 5 },
		recheck_fee_low_base_fee: { what: 'Fee recheck factor at low prices', unit: 'times', rank: 7 },
		recheck_fee_high_base_fee: { what: 'Fee recheck factor at high prices', unit: 'times', rank: 7 },
		recheck_fee_base_fee_threshold_multiplier: { what: 'Price above which the high recheck factor applies', unit: 'times', rank: 7 },
	},
	evm: {
		evm_denom: { what: 'Token used for EVM gas', unit: 'skip' },
		enable_create: { what: 'deploying EVM contracts', unit: 'bool', rank: 2, word: 'evm' },
		enable_call: { what: 'calling EVM contracts', unit: 'bool', rank: 2, word: 'evm' },
		extra_eips: { what: 'Extra Ethereum improvements turned on', unit: 'list', rank: 5 },
		chain_config: { what: 'Ethereum fork settings', unit: 'json', rank: 5 },
		allow_unprotected_txs: { what: 'transactions without a chain id', unit: 'bool', rank: 4, why: 'An older transaction format that could be replayed on other chains.' },
		authorized_deployers: {
			what: 'Who may deploy EVM contracts',
			unit: 'addresses',
			rank: 1,
			item: 'deployer',
			word: 'evm',
			means: 'On Injective’s EVM only listed accounts may deploy contracts.',
		},
		permissioned: { what: 'deploying EVM contracts only from listed accounts', unit: 'bool', rank: 1, word: 'evm' },
		history_serve_window: { what: 'Past blocks EVM contracts can look up', unit: 'count', rank: 6 },
	},
	wasm: {
		code_upload_access: { what: 'Who may upload contract code', unit: 'access', rank: 1, word: 'contractCode' },
		instantiate_default_permission: { what: 'Who may create contracts from new code by default', unit: 'enum', rank: 2, word: 'contractCode' },
	},
	wasmx: {
		is_execution_enabled: { what: 'contracts that run every block', unit: 'bool', rank: 1 },
		max_begin_block_total_gas: { what: 'Most gas for contracts run at the start of a block', unit: 'gas', rank: 2 },
		max_contract_gas_limit: { what: 'Most gas one such contract may use', unit: 'gas', rank: 3 },
		min_gas_price: { what: 'Lowest gas price for them', unit: 'gasPrice', rank: 3 },
		register_contract_access: { what: 'Who may register contracts to run every block', unit: 'access', rank: 2 },
	},
	auction: {
		auction_period: { what: 'Time between burn auctions', unit: 'seconds', rank: 1, word: 'burnAuction' },
		min_next_bid_increment_rate: { what: 'Smallest raise over the last bid', unit: 'pct', rank: 3 },
		inj_basket_max_cap: { what: 'Most INJ worth of fees in each auction', unit: 'inj', rank: 2, word: 'burnAuction' },
		bidders_whitelist: { what: 'Who may bid in burn auctions', unit: 'addresses', rank: 1, item: 'bidder', means: 'Only accounts on this list may bid in the burn auction.' },
	},
	peggy: {
		peggy_id: { what: 'Bridge id', unit: 'text', rank: 7 },
		contract_source_hash: { what: 'Bridge contract code hash', unit: 'text', rank: 7 },
		bridge_ethereum_address: { what: 'Bridge contract on Ethereum', unit: 'text', rank: 2, word: 'bridge' },
		bridge_chain_id: { what: 'Ethereum chain id', unit: 'count', rank: 7 },
		signed_valsets_window: { what: 'Blocks validators have to sign bridge validator sets', unit: 'blocks', rank: 4 },
		signed_batches_window: { what: 'Blocks validators have to sign outgoing bridge batches', unit: 'blocks', rank: 4 },
		signed_claims_window: { what: 'Blocks validators have to confirm deposits from Ethereum', unit: 'blocks', rank: 4 },
		target_batch_timeout: { what: 'Time before an outgoing bridge batch expires', unit: 'ms', rank: 3 },
		average_block_time: { what: 'Injective’s average block time as the bridge counts it', unit: 'ms', rank: 6 },
		average_ethereum_block_time: { what: 'Ethereum’s average block time as the bridge counts it', unit: 'ms', rank: 6 },
		slash_fraction_valset: { what: 'Stake cut for not signing a bridge validator set', unit: 'pct', rank: 3 },
		slash_fraction_batch: { what: 'Stake cut for not signing a bridge batch', unit: 'pct', rank: 3 },
		slash_fraction_claim: { what: 'Stake cut for not confirming a deposit', unit: 'pct', rank: 3 },
		slash_fraction_conflicting_claim: { what: 'Stake cut for confirming a wrong deposit', unit: 'pct', rank: 3 },
		unbond_slashing_valsets_window: { what: 'Blocks a leaving validator still answers for', unit: 'blocks', rank: 5 },
		slash_fraction_bad_eth_signature: { what: 'Stake cut for a bad Ethereum signature', unit: 'pct', rank: 3 },
		cosmos_coin_denom: { what: 'Injective’s own token on the bridge', unit: 'skip' },
		cosmos_coin_erc20_contract: { what: 'INJ’s contract on Ethereum', unit: 'text', rank: 5 },
		claim_slashing_enabled: { what: 'stake cuts for missed deposit confirmations', unit: 'bool', rank: 3 },
		bridge_contract_start_height: { what: 'Ethereum block the bridge contract started at', unit: 'count', rank: 7 },
		valset_reward: { what: 'Reward for relaying a validator set', unit: 'coin', rank: 5 },
		segregated_wallet_address: { what: 'Separate bridge wallet', unit: 'text', rank: 4 },
		admins: { what: 'Bridge admins', unit: 'addresses', rank: 1, item: 'bridge admin', means: 'Bridge admins can pause the bridge and block addresses.' },
	},
	oracle: {
		pyth_contract: { what: 'Pyth contract', unit: 'text', rank: 2, word: 'oracle' },
		chainlink_verifier_proxy_contract: { what: 'Chainlink price check contract', unit: 'text', rank: 2, word: 'oracle' },
		chainlink_data_streams_verification_gas_limit: { what: 'Most gas to check a Chainlink price', unit: 'gas', rank: 4 },
		pyth_pro_verifier_contract: { what: 'Pyth Pro price check contract', unit: 'text', rank: 2, word: 'oracle' },
		pyth_pro_verification_gas_limit: { what: 'Most gas to check a Pyth Pro price', unit: 'gas', rank: 4 },
		pyth_pro_verification_fee: { what: 'Fee to check a Pyth Pro price', unit: 'count', rank: 4 },
		'seda_fast_params.public_key': { what: 'SEDA public key', unit: 'text', rank: 4 },
		'seda_fast_params.simple_program_ids': { what: 'SEDA price programs', unit: 'list', rank: 4, item: 'program' },
		'seda_fast_params.json_program_ids': { what: 'SEDA data programs', unit: 'list', rank: 4, item: 'program' },
	},
	tokenfactory: {
		denom_creation_fee: { what: 'Fee to create a token', unit: 'coins', rank: 1 },
		denom_creation_gas_consume: { what: 'Gas to create a token', unit: 'gas', rank: 3 },
	},
	insurance: {
		default_redemption_notice_period_duration: { what: 'Notice before taking money out of an insurance fund', unit: 'duration', rank: 1 },
	},
	erc20: {
		denom_creation_fee: { what: 'Fee to create an ERC-20 link', unit: 'coin', rank: 1, word: 'erc20' },
	},
	permissions: {
		wasm_hook_query_max_gas: { what: 'Most gas for a token’s permission check', unit: 'gas', rank: 2 },
	},
	ibc: {
		max_expected_time_per_block: { what: 'Longest time IBC expects a block to take', unit: 'ns', rank: 2, word: 'ibc' },
		allowed_clients: { what: 'Kinds of chains IBC may connect to', unit: 'list', rank: 2 },
	},
	transfer: {
		send_enabled: { what: 'sending tokens to other chains', unit: 'bool', rank: 1, word: 'ibc' },
		receive_enabled: { what: 'receiving tokens from other chains', unit: 'bool', rank: 1, word: 'ibc' },
	},
	icahost: {
		host_enabled: { what: 'accounts controlled from other chains', unit: 'bool', rank: 1 },
		allow_messages: { what: 'What accounts controlled from other chains may do', unit: 'list', rank: 1, item: 'action', word: 'ibc' },
	},
}

// What a module's settings are called in a sentence: "exchange settings".
const MODULE_WORDS: Record<string, string> = {
	exchange: 'exchange',
	mint: 'INJ minting',
	staking: 'staking',
	distribution: 'reward',
	slashing: 'validator penalty',
	gov: 'governance',
	consensus: 'block',
	txfees: 'transaction fee',
	evm: 'EVM',
	wasm: 'smart contract',
	wasmx: 'contract automation',
	auction: 'burn auction',
	peggy: 'Ethereum bridge',
	oracle: 'price feed',
	tokenfactory: 'token creation',
	insurance: 'insurance fund',
	erc20: 'ERC-20',
	permissions: 'token permission',
	ibc: 'IBC',
	transfer: 'IBC transfer',
	icahost: 'interchain account',
}

const MODULE_TOPICS: Record<string, Topic> = {
	exchange: 'market',
	mint: 'staking',
	staking: 'staking',
	distribution: 'staking',
	slashing: 'staking',
	peggy: 'bridge',
	ibc: 'bridge',
	transfer: 'bridge',
	icahost: 'bridge',
	oracle: 'prices',
	wasm: 'access',
	tokenfactory: 'token',
	erc20: 'token',
	permissions: 'token',
	auction: 'money',
}

/** 'injective.exchange.v2.MsgUpdateParams' → 'exchange'; 'cosmwasm.wasm.v1…' → 'wasm'. */
export const moduleOf = (type: string) => type.replace(/^\//, '').split('.').slice(-3, -2)[0] ?? ''

// --- Values -------------------------------------------------------------------------------------------------------------------

/** Settings flattened to dotted paths: { 'block.max_gas': '150000000', exchange_admins: ['inj1…'] }. */
function flatten(o: Value, prefix = '', out: Record<string, unknown> = {}, keep = new Set<string>()): Record<string, unknown> {
	for (const [k, v] of Object.entries(o)) {
		const path = prefix ? `${prefix}.${k}` : k
		// Some objects are one setting (a fee, an access rule, the EVM's fork table).
		if (isObj(v) && !keep.has(path)) flatten(v, path, out, keep)
		else out[path] = v
	}
	return out
}

/** Paths that are one value even though they're objects. */
function wholes(fields: Record<string, Field>): Set<string> {
	return new Set(Object.entries(fields).filter(([, f]) => ['coin', 'access', 'json'].includes(f.unit)).map(([k]) => k))
}

/** One value as text to compare: decimals trimmed, lists sorted, addresses lower-cased. */
function normal(v: unknown): string {
	if (v === null || v === undefined) return ''
	if (typeof v === 'string') {
		if (isDecimal(v)) return trimDec(v)
		const text: string = v
		// "1814400s" and "1814400" are the same duration.
		return /^\d+s$/.test(text) ? text.slice(0, -1) : text
	}
	if (typeof v === 'number' || typeof v === 'boolean') return String(v)
	if (Array.isArray(v)) return JSON.stringify(v.map((x) => (typeof x === 'string' ? x.toLowerCase() : x)).sort())
	if (isObj(v)) return JSON.stringify(Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, normal(x)])))
	return String(v)
}

async function show(ctx: Ctx, f: Field, v: unknown): Promise<string> {
	const s = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
	switch (f.unit) {
		case 'pct':
			return pct(s)
		case 'fee':
			return s.trim().startsWith('-') ? `${pct(s.trim().slice(1))} rebate` : pct(s)
		case 'hourly':
			return `${pct(s)} an hour`
		case 'leverage':
			return leverage(s) ?? pct(s)
		case 'inj':
			return `${num(toHumanAmount(s, 18))} INJ`
		case 'coin':
		case 'coins': {
			const coins = (Array.isArray(v) ? v : [v]).filter(isObj)
			const said = await Promise.all(
				coins.map(async (c) => {
					const t = await ctx.env.token(str(c, 'denom')).catch(() => undefined)
					return `${num(toHumanAmount(str(c, 'amount'), t?.decimals ?? 0))} ${t?.symbol || addr(str(c, 'denom'))}`
				}),
			)
			return said.join(', ') || 'None'
		}
		case 'seconds':
			return duration(Number(s))
		case 'duration':
			return duration(Number(s.replace(/s$/, '')))
		case 'ms':
			return duration(Number(s) / 1000)
		case 'ns':
			return duration(Number(s) / 1e9)
		case 'count':
			return num(s)
		case 'blocks':
			return plural(Number(s), 'block')
		case 'gas': {
			const n = Number(s)
			return n >= 1e6 && n % 1e5 === 0 ? `${num(n / 1e6)} million gas` : `${group(s)} gas`
		}
		case 'bytes': {
			const n = Number(s)
			return n >= 1024 * 1024 ? `${num(n / 1024 / 1024)} MB` : n >= 1024 ? `${num(n / 1024)} KB` : `${group(s)} bytes`
		}
		case 'bool':
			return s === 'true' ? 'On' : 'Off'
		case 'height': {
			const h = Number(s)
			if (!h) return 'Off'
			const t = await ctx.env.blockTime(h).catch(() => undefined)
			return t ? `Block ${group(s)} (${t.estimated ? 'about ' : ''}${when(t.at, ctx.env.now())})` : `Block ${group(s)}`
		}
		case 'addresses':
		case 'markets':
		case 'list': {
			const items = Array.isArray(v) ? v : []
			return items.length ? plural(items.length, f.unit === 'markets' ? 'market' : f.unit === 'addresses' ? 'account' : (f.item ?? 'item')) : 'None'
		}
		case 'enum':
			return ENUMS[s] ?? clean(s.replace(/_/g, ' ').toLowerCase(), 40)
		case 'gasPrice':
			// In base units (10^-18 INJ) per unit of gas; people write it in gwei (10^-9 INJ), as on any EVM chain.
			return `${num(shiftDec(trimDec(s), -9))} gwei`
		case 'times':
			return `${num(trimDec(s))}x`
		case 'access': {
			const o = isObj(v) ? v : {}
			const who = ENUMS[str(o, 'permission')] ?? clean(str(o, 'permission'), 30)
			const all = [...(Array.isArray(o.addresses) ? o.addresses.map(String) : []), ...(str(o, 'address') ? [str(o, 'address')] : [])]
			if (all.length === 1) return addr(all[0])
			return all.length ? `${who}: ${plural(all.length, 'address', 'addresses')}` : who
		}
		case 'json':
			return Array.isArray(v) ? plural(v.length, 'entry', 'entries') : 'Set'
		case 'text':
			return /^(inj1|0x)[0-9a-zA-Z]{30,}$/.test(s) ? addr(s) : clean(s, 60) || 'None'
		default:
			return clean(s, 60)
	}
}

/** What a list gains and loses, by name. */
async function listDiff(ctx: Ctx, f: Field, from: unknown[], to: unknown[]): Promise<{ added: string[]; removed: string[] }> {
	const key = (x: unknown) => (typeof x === 'string' ? x.toLowerCase() : JSON.stringify(x))
	const before = new Set(from.map(key))
	const after = new Set(to.map(key))
	const added = to.filter((x) => !before.has(key(x))).map(String)
	const removed = from.filter((x) => !after.has(key(x))).map(String)
	const name = async (x: string) => {
		if (f.unit === 'markets') {
			const m = await ctx.env.market(x).catch(() => undefined)
			return m ? clean(m.ticker, 30) : addr(x)
		}
		if (/^(inj1|0x)/.test(x)) {
			const n = await ctx.env.addressName(x).catch(() => undefined)
			return n ? clean(n, 30) : addr(x)
		}
		return clean(x.split('.').pop() ?? x, 40)
	}
	const [a, r] = await Promise.all([Promise.all(added.map(name)), Promise.all(removed.map(name))])
	return { added: a, removed: r }
}

// --- Comparing -------------------------------------------------------------------------------------------------------------------

const UPGRADES = ['/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade', '/cosmos.upgrade.v1beta1.SoftwareUpgradeProposal']

/**
 * The settings to compare with: the chain's now while the proposal is open; once it ended, those of the last earlier
 * passed proposal of the same type, unless a software upgrade passed in between (it may have changed them). `pick`
 * finds the settings in a proposal's messages.
 */
async function before(ctx: Ctx, type: string, module: string, pick: (p: Value[]) => Record<string, unknown> | undefined, look = 1): Promise<Record<string, unknown> | undefined> {
	if (ctx.stage === 'open') {
		const now = await ctx.env.params(module).catch(() => undefined)
		return now ? flatten(now, '', {}, wholes(MODULES[module] ?? {})) : undefined
	}
	const ids = await ctx.env.passedBefore(ctx.proposal.id, [type, ...UPGRADES]).catch(() => [] as number[])
	for (const id of ids.slice(0, Math.max(look, 1) * 3)) {
		const p = await ctx.env.proposal(id).catch(() => undefined)
		if (!p) return
		if (p.types.some((t) => UPGRADES.includes(t))) return
		const found = pick(p.messages)
		if (found) return found
		if (--look <= 0) return
	}
}

type Diff = { path: string; field: Field; known: boolean; change: Change; added: string[]; removed: string[]; up?: boolean; raw: unknown }

async function diffs(ctx: Ctx, module: string, settings: Record<string, unknown>, old: Record<string, unknown> | undefined): Promise<{ list: Diff[]; unknown: string[] }> {
	const fields = MODULES[module] ?? {}
	const out: Diff[] = []
	const unknown: string[] = []
	for (const [path, v] of Object.entries(settings)) {
		const field = fields[path] ?? fields[path.split('.')[0]]
		if (!field) {
			if (v !== null && v !== undefined) unknown.push(path)
			continue
		}
		if (field.unit === 'skip' || (fields[path] === undefined && out.some((d) => d.path === path.split('.')[0]))) continue
		// chain_config and the like: one row for the whole object.
		const p = fields[path] ? path : path.split('.')[0]
		const value = fields[path] ? v : settings[p] ?? collect(settings, p)
		const prev = old ? (old[p] ?? collect(old, p)) : undefined
		if (old && prev !== undefined && normal(prev) === normal(value)) continue
		if (old && prev === undefined && (value === null || value === undefined)) continue
		const to = await show(ctx, field, value)
		const from = old && prev !== undefined ? await show(ctx, field, prev) : undefined
		let added: string[] = []
		let removed: string[] = []
		if (from !== undefined && Array.isArray(value) && Array.isArray(prev) && ['addresses', 'markets', 'list'].includes(field.unit)) {
			const d = await listDiff(ctx, field, prev, value)
			added = d.added
			removed = d.removed
		}
		const up = from !== undefined && isDecimal(String(prev)) && isDecimal(String(value)) ? Number(value) > Number(prev) : undefined
		out.push({
			path: p,
			field,
			known: old !== undefined,
			change: { what: cap(field.what), ...(from !== undefined ? { from } : {}), to, ...(field.why ? { why: field.why } : {}) },
			added,
			removed,
			up: field.unit === 'leverage' && up !== undefined ? !up : up,
			raw: value,
		})
	}
	return { list: out.sort((a, b) => (a.field.rank ?? 9) - (b.field.rank ?? 9)), unknown }
}

/** An object rebuilt from the dotted paths under `prefix` (for one-row objects in flattened settings). */
function collect(flat: Record<string, unknown>, prefix: string): Value | undefined {
	const entries = Object.entries(flat).filter(([k]) => k.startsWith(`${prefix}.`))
	return entries.length ? Object.fromEntries(entries.map(([k, v]) => [k.slice(prefix.length + 1), v])) : undefined
}

/** A change's rows: the setting, then what a list gained and lost. */
function rowsOf(d: Diff): Change[] {
	const named = (what: string, names: string[]): Change[] => (names.length ? [{ what, to: list(names, 8) }] : [])
	return [d.change, ...named('Added', d.added), ...named('Removed', d.removed)]
}

/** The headline's phrase for one change: "Raises the most gas a block can hold from 75 to 150 million gas". */
function phraseOf(d: Diff): Phrase[] {
	// "the most gas…", but "who may deploy…" without "the".
	const bare = uncap(d.field.what)
	const what = /^(who|what|which|how|whether|when|where|deploying|calling)\b/.test(bare) ? bare : `the ${bare}`
	const c = d.change
	if (d.field.unit === 'bool') return [{ verb: c.to === 'On' ? ['Turns on', 'Turned on'] : ['Turns off', 'Turned off'], rest: what }]
	if (d.added.length || d.removed.length) {
		const item = d.field.item ?? 'entry'
		const out: Phrase[] = []
		if (d.added.length) out.push({ verb: ['Adds', 'Added'], rest: plural(d.added.length, item, item === 'entry' ? 'entries' : undefined) })
		if (d.removed.length) out.push({ verb: ['Removes', 'Removed'], rest: out.length ? String(d.removed.length) : plural(d.removed.length, item) })
		if (!d.field.item) out[out.length - 1].rest += ` ${out.length > 1 ? 'in' : 'to'} ${what}`
		return out
	}
	if (c.from !== undefined && d.up !== undefined) return [{ verb: d.up ? ['Raises', 'Raised'] : ['Lowers', 'Lowered'], rest: `${what} from ${c.from} to ${c.to}` }]
	if (c.from !== undefined) return [{ verb: ['Changes', 'Changed'], rest: `${what} from ${c.from} to ${c.to}` }]
	return [{ verb: ['Sets', 'Set', 'set'], rest: `${what} to ${c.to}` }]
}

/** A Part for a set of settings of one module. `whole`: the message carries every setting (MsgUpdateParams). */
async function settingsPart(ctx: Ctx, module: string, settings: Record<string, unknown>, old: Record<string, unknown> | undefined, whole: boolean): Promise<Part> {
	const word = MODULE_WORDS[module] ?? clean(module, 20)
	const part = emptyPart(MODULE_TOPICS[module] ?? 'setting', [`the ${word} settings stay as they are`, `the ${word} settings stayed as they were`])
	const { list: all, unknown } = await diffs(ctx, module, settings, old)
	part.complete = unknown.length === 0 && !!MODULES[module]
	if (old && !all.length) {
		part.phrases = [{ verb: ['Writes', 'Wrote', 'written'], rest: `the ${word} settings again without changing any` }]
		part.meaning = [
			tensed(
				ctx.stage,
				'Nothing changes: every setting it carries is what the chain has already.',
				'Nothing changed: every setting it carried was what the chain had already.',
				'Nothing would have changed: every setting it carried was what the chain had already.',
			),
		]
		return part
	}
	if (!old && whole) {
		// Nothing certain to compare with: the few that matter most, and say so.
		const top = all.filter((d) => (d.field.rank ?? 9) <= 2).slice(0, 5)
		const shown = top.length ? top : all.slice(0, 3)
		part.changes = shown.map((d) => d.change)
		const n = Object.keys(settings).length
		part.phrases = [{ verb: ['Sets', 'Set', 'set'], rest: n === 1 ? `the ${word} setting` : n === 2 ? `both ${word} settings` : `all ${n} ${word} settings at once` }]
		part.meaning = [
			tensed(
				ctx.stage,
				`It writes the whole set of ${word} settings again; which of them change isn’t known, so only the main ones are listed.`,
				`It wrote the whole set of ${word} settings again; which of them changed isn’t known, so only the main ones are listed.`,
				`It would have written the whole set of ${word} settings again; which of them would have changed isn’t known, so only the main ones are listed.`,
			),
			...shown.flatMap((d) => (d.field.means ? [d.field.means] : [])).slice(0, 2),
		]
	} else {
		part.changes = all.flatMap(rowsOf)
		if (all.length === 1) part.phrases = phraseOf(all[0])
		else {
			const names = all.slice(0, 3).map((d) => uncap(d.field.what))
			part.phrases = [{ verb: ['Changes', 'Changed'], rest: `${plural(all.length, `${word} setting`)}: ${list(names, 3)}` }]
			part.phrasings = [part.phrases, [{ verb: ['Changes', 'Changed'], rest: plural(all.length, `${word} setting`) }]]
		}
		part.meaning = all.flatMap((d) => (d.field.means ? [d.field.means] : [])).slice(0, 3)
	}
	if (!part.phrasings && part.phrases.length) part.phrasings = [part.phrases, [{ verb: ['Changes', 'Changed'], rest: `the ${word} settings` }]]
	if (all.some((d) => d.path === 'fixed_gas_enabled' || d.field.unit === 'fee') && all.every((d) => ['fee', 'bool'].includes(d.field.unit))) part.topic = 'fees'
	if (module === 'exchange' && !part.meaning.length) {
		const how = 'how Injective’s exchange works for every app built on it'
		part.meaning.push(tensed(ctx.stage, `It changes ${how}; balances stay as they are.`, `It changed ${how}; balances stayed as they were.`, `It would have changed ${how}.`))
	}
	if (!part.meaning.length) part.meaning.push(unchanged(ctx.stage, 'in anyone’s balance or stake'))
	part.words = [...new Set(all.flatMap((d) => (d.field.word ? [d.field.word] : [])))]
	return part
}

// --- Messages -------------------------------------------------------------------------------------------------------------------

/** A MsgUpdateParams: its module's settings, compared with what's certain to have been there before. */
export async function updateParamsPart(ctx: Ctx, msg: Msg): Promise<Part> {
	const module = moduleOf(msg.type)
	const fields = MODULES[module] ?? {}
	const own = isObj(msg.value.params) ? (msg.value.params as Value) : Object.fromEntries(Object.entries(msg.value).filter(([k]) => k !== 'authority' && k !== '@type'))
	const settings = flatten(own, '', {}, wholes(fields))
	const old = await before(ctx, `/${msg.type}`, module, (messages) => {
		const m = messages.find((x) => x['@type'] === `/${msg.type}`)
		if (!m) return
		const p = isObj(m.params) ? (m.params as Value) : Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'authority' && k !== '@type'))
		return flatten(p, '', {}, wholes(fields))
	})
	return settingsPart(ctx, module, settings, old, true)
}

/** 'InflationMin' → 'inflation_min', 'communitytax' → 'community_tax', 'KeyInjRewardStakedRequirementThreshold' → 'inj_reward_…'. */
function snake(key: string): string {
	const known: Record<string, string> = { communitytax: 'community_tax', votingparams: 'votingparams', uploadAccess: 'code_upload_access', PythContract: 'pyth_contract' }
	if (known[key]) return known[key]
	return key
		.replace(/^Key(?=[A-Z])/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
		.toLowerCase()
}

/** A legacy change's value: JSON on chain ('"0.05"', '30', '{…}'). gov's votingparams is an object of its own fields. */
function changeValue(subspace: string, key: string, raw: string): Record<string, unknown> {
	let v: unknown = raw
	try {
		v = JSON.parse(raw)
	} catch {
		// Kept as text.
	}
	if (key === 'votingparams' && isObj(v)) {
		// Legacy gov times are nanoseconds.
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && /^\d+$/.test(x) ? `${Number(x) / 1e9}s` : x]))
	}
	return { [snake(key)]: v }
}

const SUBSPACES: Record<string, string> = { baseapp: 'consensus' }

/** A ParameterChangeProposal: each change by its module, compared with the last earlier change of the same setting. */
export async function paramChangeParts(ctx: Ctx, msg: Msg): Promise<Part[]> {
	const changes = (Array.isArray(msg.value.changes) ? msg.value.changes : []).filter(isObj)
	const byModule = new Map<string, Record<string, unknown>>()
	for (const ch of changes) {
		const module = SUBSPACES[str(ch, 'subspace')] ?? str(ch, 'subspace')
		byModule.set(module, { ...(byModule.get(module) ?? {}), ...changeValue(module, str(ch, 'key'), str(ch, 'value')) })
	}
	const parts: Part[] = []
	for (const [module, settings] of byModule) {
		const old = await before(
			ctx,
			`/${msg.type}`,
			module,
			(messages) => {
				const found: Record<string, unknown> = {}
				for (const m of messages) {
					const c = isObj(m.content) ? (m.content as Value) : undefined
					for (const ch of (Array.isArray(c?.changes) ? c.changes : []).filter(isObj)) {
						if ((SUBSPACES[str(ch, 'subspace')] ?? str(ch, 'subspace')) !== module) continue
						Object.assign(found, changeValue(module, str(ch, 'key'), str(ch, 'value')))
					}
				}
				// Certain only when that proposal set every one of these settings.
				return Object.keys(settings).every((k) => k in found) ? found : undefined
			},
			4,
		)
		parts.push(await settingsPart(ctx, module, settings, old, false))
	}
	return parts
}
