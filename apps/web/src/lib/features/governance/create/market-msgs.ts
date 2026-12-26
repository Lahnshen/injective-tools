// The market launch messages, built with sdk-ts for broadcast(). The forms import this module with import() when the
// user submits, so the create page itself doesn't load sdk-ts. market.ts has the values and their units.
//
// - Spot proposal: MsgSubmitProposalSpotMarketLaunch, a v1beta1 MsgSubmitProposal with an exchange v1beta1
//   SpotMarketLaunchProposal (v1 chain format; sdk-ts has no v2 builder). The chain wraps it in a gov v1 proposal with one
//   MsgExecLegacyContent, as on proposals 708 and 712.
// - Perpetual proposal: MsgSubmitProposalPerpetualMarketLaunchV2, a v1beta1 MsgSubmitProposal with an exchange v2
//   PerpetualMarketLaunchProposal (human values, reduce margin ratio, open notional cap…). Not the v1beta1 class: its
//   toProto leaves the price tick unscaled, and it can't carry the fields v2 markets have.
// - Instant listing: MsgInstantSpotMarketLaunchV2 (exchange v2, human values), sent by the lister, who pays the fee.
import { MsgInstantSpotMarketLaunchV2, MsgSubmitProposalPerpetualMarketLaunchV2, MsgSubmitProposalSpotMarketLaunch, OracleType } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'
import { plain, spotChainFormat, type FeeValues, type PerpMarketValues, type SpotMarketValues } from './market'

type Proposal = { proposer: string; title: string; description: string; deposit: bigint }

const depositOf = (amount: bigint) => ({ denom: INJ_DENOM, amount: amount.toString() })

/** A spot market launch proposal. */
export function spotProposalMsg(p: Proposal, m: SpotMarketValues & FeeValues) {
	const chain = spotChainFormat(m)
	return MsgSubmitProposalSpotMarketLaunch.fromJSON({
		proposer: p.proposer,
		deposit: depositOf(p.deposit),
		market: {
			title: p.title,
			description: p.description,
			ticker: m.ticker,
			baseDenom: m.baseDenom,
			quoteDenom: m.quoteDenom,
			minPriceTickSize: plain(chain.minPriceTickSize),
			minQuantityTickSize: plain(chain.minQuantityTickSize),
			minNotional: plain(chain.minNotional),
			makerFeeRate: plain(m.makerFee),
			takerFeeRate: plain(m.takerFee),
			baseDecimals: m.baseDecimals,
			quoteDecimals: m.quoteDecimals,
		},
	})
}

/** A perpetual market launch proposal. Like every live perpetual: no admin, oracle scale factor 0, no cross margin. */
export function perpProposalMsg(p: Proposal, m: PerpMarketValues) {
	return MsgSubmitProposalPerpetualMarketLaunchV2.fromJSON({
		proposer: p.proposer,
		deposit: depositOf(p.deposit),
		market: {
			title: p.title,
			description: p.description,
			ticker: m.ticker,
			quoteDenom: m.quoteDenom,
			oracleBase: m.oracleBase,
			oracleQuote: m.oracleQuote,
			oracleScaleFactor: 0,
			oracleType: OracleType[m.oracleType],
			initialMarginRatio: plain(m.initialMarginRatio),
			maintenanceMarginRatio: plain(m.maintenanceMarginRatio),
			reduceMarginRatio: plain(m.reduceMarginRatio),
			makerFeeRate: plain(m.makerFee),
			takerFeeRate: plain(m.takerFee),
			minPriceTickSize: plain(m.priceTick),
			minQuantityTickSize: plain(m.quantityTick),
			minNotional: plain(m.minNotional),
			openNotionalCap: m.openNotionalCap && plain(m.openNotionalCap),
			crossMarginEligible: false,
			// sdk-ts leaves the field out when it's falsy ("0"): the chain reads that as zero too.
			syntheticTradeFeeRate: m.syntheticFee.gt(0) ? plain(m.syntheticFee) : undefined,
		},
	})
}

/** An instant spot listing from `sender`, who pays the listing fee. The chain gives it the default fee rates. */
export function instantListingMsg(sender: string, m: SpotMarketValues) {
	return MsgInstantSpotMarketLaunchV2.fromJSON({
		proposer: sender,
		market: {
			ticker: m.ticker,
			baseDenom: m.baseDenom,
			quoteDenom: m.quoteDenom,
			minPriceTickSize: plain(m.priceTick),
			minQuantityTickSize: plain(m.quantityTick),
			minNotional: plain(m.minNotional),
			baseDecimals: m.baseDecimals,
			quoteDecimals: m.quoteDecimals,
		},
	})
}
