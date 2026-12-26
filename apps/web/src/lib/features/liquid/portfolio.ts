import { fmtDay } from '$lib/dates'
import { INJ_DENOM } from '$lib/injective/config'
import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { loadTokens, tokens, usdValue } from '$lib/tokens/tokens.svelte'
import {
	HDRO_DENOM,
	HINJ_BANK_DENOM,
	HINJ_DENOM,
	HYDRO,
	YINJ_DENOM,
	bankBalance,
	cw20Balance,
	hdroBaseUnits,
	hinjRewards,
	withdrawals,
	yinjState,
	yinjToInj,
} from './hydro'

const HREF = '/stake?view=liquid'

// Hydro liquid staking: hINJ (CW20 and its adapter bank form), yINJ, INJ unbonding from either, unclaimed hINJ rewards.
// hINJ is worth 1 INJ; yINJ is valued at its on-chain rate, so both use the INJ price.
export const provider: PortfolioProvider = async (address) => {
	const [hinj, hinjBank, yinj, rewards, hinjOut, yinjOut] = await Promise.all([
		cw20Balance(HYDRO.hinj, address),
		bankBalance(address, HINJ_BANK_DENOM),
		bankBalance(address, YINJ_DENOM),
		hinjRewards(address),
		withdrawals('hinj', address),
		withdrawals('yinj', address),
	])
	const yinjRate = yinj > 0n ? await yinjState() : undefined
	if (!tokens.loaded) await loadTokens()
	const injUsd = (raw: bigint) => usdValue(INJ_DENOM, raw)

	const holdings: Holding[] = []
	if (hinj > 0n) holdings.push({ id: 'hinj', label: 'hINJ', sublabel: 'Hydro', denom: HINJ_DENOM, amount: hinj.toString(), usd: injUsd(hinj), inWallet: true, href: HREF })
	if (hinjBank > 0n)
		holdings.push({ id: 'hinj-bank', label: 'hINJ', sublabel: 'Hydro, bank token', denom: HINJ_BANK_DENOM, amount: hinjBank.toString(), usd: injUsd(hinjBank), inWallet: true, href: HREF })
	if (yinj > 0n && yinjRate) {
		const inj = yinjToInj(yinj, yinjRate)
		holdings.push({ id: 'yinj', label: 'yINJ', sublabel: 'Hydro, auto-compounding', denom: YINJ_DENOM, amount: yinj.toString(), usd: injUsd(inj), inWallet: true, href: HREF })
	}
	for (const w of [...hinjOut, ...yinjOut]) {
		holdings.push({
			id: `unstake-${w.product}-${w.batchId}`,
			label: 'INJ unstaking',
			sublabel: `From ${w.product === 'hinj' ? 'hINJ' : 'yINJ'}`,
			denom: INJ_DENOM,
			amount: w.amount.toString(),
			usd: injUsd(w.amount),
			href: HREF,
			detail: w.ready ? 'Ready to claim' : `Unlocks ${w.executed ? '' : '~'}${fmtDay(w.unlockAt)}`,
			tone: w.ready ? 'long' : undefined,
		})
	}
	if (rewards.pending > 0n) {
		// The reward contract counts HDRO rewards in 18 decimals too (see hinjRewards); HDRO itself has 6.
		const hdro = rewards.rewardType === 'token'
		const amount = hdro ? hdroBaseUnits(rewards.pending) : rewards.pending
		const denom = hdro ? HDRO_DENOM : INJ_DENOM
		holdings.push({ id: 'hinj-rewards', label: 'hINJ rewards', denom, amount: amount.toString(), usd: usdValue(denom, amount), href: HREF })
	}

	if (!holdings.length) return null
	return {
		key: 'liquid-staking',
		title: 'Liquid staking',
		usd: worth(holdings),
		holdings,
		href: HREF,
	}
}
