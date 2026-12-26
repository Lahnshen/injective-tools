<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity'
	import { getAddress } from 'viem'
	import { page } from '$app/state'
	import Address from '$lib/components/Address.svelte'
	import ConnectPrompt from '$lib/components/ConnectPrompt.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { apiGet } from '$lib/api'
	import { parseAccount, type Account } from '$lib/features/portfolio/address'
	import { fmtUsd, short } from '$lib/format'
	import { canSendEvm, type TxResult } from '$lib/injective/tx'
	import { still } from '$lib/motion'
	import { resource } from '$lib/resource.svelte'
	import { usdValue } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { approvalKey, byRisk, totalAtRisk, type Price } from '../exposure'
	import { groupGrants, loadFeeAllowances, loadGrants, ownGrantees, type FeeAllowance, type GrantGroup } from '../grants'
	import { approvalRisk, grantRisk, isExpired, RANK } from '../risk'
	import { revokeAllowances, revokeApproval, revokeGrants } from '../revoke'
	import type { Approval, Approvals } from '../types'
	import AddressField from './AddressField.svelte'
	import FeesTab from './FeesTab.svelte'
	import GrantsTab from './GrantsTab.svelte'
	import RevokeAllModal from './RevokeAllModal.svelte'
	import TokensTab from './TokensTab.svelte'

	// Who can spend from an account, how much is exposed, and taking it back: token approvals (from the app's API), authz
	// grants and fee allowances (from the LCD). The connected account, or any account with ?address= (read-only).

	const param = $derived(page.url.searchParams.get('address')?.trim() || undefined)
	const connectedAccount = $derived<Account | undefined>(
		wallet.injectiveAddress && wallet.evmAddress ? { injective: wallet.injectiveAddress, evm: getAddress(wallet.evmAddress) } : undefined,
	)
	const account = $derived(param ? parseAccount(param) : connectedAccount)
	const inj = $derived(account?.injective)
	const own = $derived(!!inj && inj === wallet.injectiveAddress)
	const evmBlocked = $derived(!canSendEvm())

	const READ_MS = 60_000
	// After a revoke the API is asked to read the chain again (fresh=1) instead of answering from its cache.
	let fresh = false
	const tokenData = resource(
		() => inj && `approvals:${inj}`,
		(signal) => {
			const query = fresh ? '?fresh=1' : ''
			fresh = false
			// The first look at a busy account goes through all it ever sent.
			return apiGet<Approvals>(`/approvals/${inj}${query}`, { signal }, READ_MS)
		},
		{ timeout: READ_MS },
	)
	const grantData = resource(
		() => inj && `grants:${inj}`,
		(signal) => loadGrants(inj!, signal),
	)
	const feeData = resource(
		() => inj && `fees:${inj}`,
		(signal) => loadFeeAllowances(inj!, signal),
	)

	// Rows taken back here fold away at once; the reads that follow confirm it.
	const hidden = new SvelteSet<string>()
	$effect(() => {
		void inj
		hidden.clear()
	})
	const feeKey = (f: FeeAllowance) => `f:${f.granter}:${f.grantee}`

	const now = Date.now()
	const price: Price = (denom, raw) => usdValue(denom, raw)
	const approvals = $derived((tokenData.value?.approvals ?? []).filter((a) => !hidden.has(`a:${approvalKey(a)}`)))
	// Most at risk first: by level, then by what could be taken (USD).
	const sorted = $derived(byRisk(approvals, price, now).sort((a, b) => RANK[approvalRisk(b, now).level] - RANK[approvalRisk(a, now).level]))
	const allGroups = $derived(groupGrants(grantData.value ?? [], now))
	const ownSet = $derived(ownGrantees(allGroups))
	// The riskiest first, then what lasts longest.
	const lasts = (g: GrantGroup) => g.expiresAt ?? Number.MAX_SAFE_INTEGER
	const groups = $derived(
		allGroups
			.filter((g) => !hidden.has(`g:${g.grantee}`))
			.sort((a, b) => RANK[grantRisk(b, now).level] - RANK[grantRisk(a, now).level] || Number(a.expired) - Number(b.expired) || lasts(b) - lasts(a)),
	)
	const given = $derived((feeData.value?.given ?? []).filter((f) => !hidden.has(feeKey(f))))
	const received = $derived(feeData.value?.received ?? [])

	const total = $derived(totalAtRisk(approvals, price, now))
	const unlimited = $derived(approvals.filter((a) => a.unlimited && !isExpired(a.expiresAt, now)).length)
	const tokensLoading = $derived(!tokenData.value && !tokenData.error)
	const grantsLoading = $derived(!grantData.value && !grantData.error)
	const feesLoading = $derived(!feeData.value && !feeData.error)

	// The one warning the page gives: high risks, tokens first.
	const highTokens = $derived(sorted.filter((a) => approvalRisk(a, now).level === 'high'))
	const highGrants = $derived(groups.filter((g) => grantRisk(g, now).level === 'high'))
	const symbols = (list: Approval[]) => {
		const names = [...new Set(list.map((a) => a.symbol ?? a.name ?? short(a.token, 6, 4)))]
		return names.length > 3 ? `${names.slice(0, 3).join(', ')} and more` : names.join(names.length === 2 ? ' and ' : ', ')
	}
	const warning = $derived.by(() => {
		if (highTokens.length) {
			const n = highTokens.length
			return { tab: 'tokens', text: `${n} approval${n === 1 ? ' lets a personal wallet' : 's let personal wallets'} take your ${symbols(highTokens)}.` }
		}
		if (highGrants.length) {
			const n = highGrants.length
			const what = grantRisk(highGrants[0], now).why.replace(/^May /, '').replace(/^./, (c) => c.toLowerCase())
			return { tab: 'grants', text: n === 1 ? `1 grant lets ${short(highGrants[0].grantee, 10, 6)} ${what}.` : `${n} grants let others move your funds or act for you without a limit.` }
		}
		return undefined
	})

	// The first tab that has something opens by itself, once all three are in and unless one was chosen by then.
	let tab = $state('tokens')
	let chosen = false
	$effect(() => {
		void inj
		chosen = false
		tab = 'tokens'
	})
	$effect(() => {
		if (chosen || !tokenData.value || !grantData.value || !feeData.value) return
		chosen = true
		tab = approvals.length ? 'tokens' : groups.length ? 'grants' : given.length || received.length ? 'fees' : 'tokens'
	})
	// A count only once it's known: none while loading or when the read failed.
	const count = (known: unknown, n: number) => (known ? n : undefined)
	const tabs = $derived([
		{ value: 'tokens', label: 'Tokens', count: count(tokenData.value, approvals.length) },
		{ value: 'grants', label: 'Grants', count: count(grantData.value, groups.length) },
		{ value: 'fees', label: 'Fees', count: count(feeData.value, given.length + received.length) },
	])

	function show(target: string) {
		chosen = true
		tab = target
		document.getElementById('approvals-list')?.scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' })
	}

	// --- Taking back ---

	function afterTokens(list: Approval[]) {
		// One lockdown takes every Permit2 allowance back.
		const gone = list.some((a) => a.kind === 'permit2') ? [...list, ...approvals.filter((a) => a.kind === 'permit2')] : list
		for (const a of gone) hidden.add(`a:${approvalKey(a)}`)
		fresh = true
		void tokenData.refresh()
	}
	function afterGrants(list: GrantGroup[]) {
		for (const g of list) hidden.add(`g:${g.grantee}`)
		void grantData.refresh()
	}
	function afterFees(list: FeeAllowance[]) {
		for (const f of list) hidden.add(feeKey(f))
		void feeData.refresh()
	}

	const revokeToken = (a: Approval) => revokeApproval(a, account!, approvals)
	const revokeGroups = (list: GrantGroup[]) => revokeGrants(list, inj!)
	const revokeFees = (list: FeeAllowance[]) => revokeAllowances(list.map((f) => f.grantee), inj!)

	let revokeAllOpen = $state(false)
	/** Taking back this app's own trading rights asks first. */
	let ask = $state<{ grants: GrantGroup[]; fees: FeeAllowance[] } | undefined>()
	let askOpen = $state(false)
	function confirm(grants: GrantGroup[], fees: FeeAllowance[]) {
		ask = { grants, fees }
		askOpen = true
	}
	const runAsk = (): Promise<TxResult> => (ask!.grants.length ? revokeGroups(ask!.grants) : revokeFees(ask!.fees))
	function afterAsk() {
		if (ask?.grants.length) afterGrants(ask.grants)
		else if (ask) afterFees(ask.fees)
		askOpen = false
	}

	const atRiskInfo =
		'Per token, the most a spender could take now: the smaller of what you hold and what it may take. A token approved to several spenders counts once. NFTs, expired approvals and grants aren’t counted.'
</script>

<svelte:head><title>Approvals · Injective Tools</title></svelte:head>

{#snippet field()}<AddressField />{/snippet}

<PageHeader title="Approvals" actions={field} />

<div class="mx-auto flex w-full max-w-7xl flex-col gap-3">
	{#if !account}
		<div class="surface">
			{#if param}
				<EmptyState title="Not an address" body="“{param}” isn’t an inj1… or 0x… address." class="py-14 break-all" />
			{:else}
				<ConnectPrompt what="see who can spend from your account" class="py-14" />
			{/if}
		</div>
	{:else}
		{#if !own}
			<p class="text-muted-foreground -mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
				<span>Read-only</span>
				<Address address={account.injective} explorer />
				{#if connectedAccount}<a href="/approvals" class="hover:text-foreground ml-auto underline-offset-2 hover:underline">Show yours</a>{/if}
			</p>
		{/if}

		<Stats>
			<Stat
				label="At risk from approvals"
				info={atRiskInfo}
				value={tokenData.value ? fmtUsd(total.usd) : '–'}
				beside={total.unpriced ? `and ${total.unpriced} without a price` : undefined}
				tone={highTokens.length ? 'short' : 'default'}
				live
				loading={tokensLoading}
			/>
			<Stat label="Token approvals" value={tokenData.value ? String(approvals.length) : '–'} beside={unlimited ? `${unlimited} unlimited` : undefined} live loading={tokensLoading} />
			<Stat label="Grants" value={grantData.value ? String(groups.length) : '–'} live loading={grantsLoading} />
			<Stat label="Fee allowances" value={feeData.value ? String(given.length + received.length) : '–'} live loading={feesLoading} />
		</Stats>

		{#if warning}
			<Notice tone="destructive">
				<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
					<span>{warning.text}</span>
					<Button size="xs" variant="outline" onclick={() => show(warning.tab)}>Show</Button>
				</div>
			</Notice>
		{/if}

		<div id="approvals-list" class="scroll-mt-14">
			<Section>
				{#snippet header()}
					<SegmentedTabs label="What to show" size="text" bind:value={tab} options={tabs} onchange={() => (chosen = true)} />
				{/snippet}
				{#snippet actions()}
					{#if tab === 'grants'}<InfoTip text="Injective’s public nodes don’t answer who gave grants to you." label="About grants" />{/if}
					{#if own && tab === 'tokens' && approvals.length >= 2}
						<Button size="sm" variant="outline" onclick={() => (revokeAllOpen = true)}>Revoke all</Button>
					{:else if own && tab === 'grants' && groups.length >= 2}
						{#if groups.some((g) => g.own)}
							<Button size="sm" variant="outline" onclick={() => confirm(groups, [])}>Revoke all</Button>
						{:else}
							<TxButton label="Revoke all" variant="outline" size="sm" run={() => revokeGroups(groups)} onSuccess={() => afterGrants(groups)} />
						{/if}
					{:else if own && tab === 'fees' && given.length >= 2}
						{#if given.some((f) => ownSet.has(f.grantee))}
							<Button size="sm" variant="outline" onclick={() => confirm([], given)}>Revoke all</Button>
						{:else}
							<TxButton label="Revoke all" variant="outline" size="sm" run={() => revokeFees(given)} onSuccess={() => afterFees(given)} />
						{/if}
					{/if}
				{/snippet}

				{#if tab === 'tokens'}
					<TokensTab
						rows={sorted}
						scanned={tokenData.value?.scanned}
						loading={tokensLoading}
						error={tokenData.error}
						onretry={() => tokenData.refresh()}
						{own}
						{evmBlocked}
						onrevoke={revokeToken}
						onrevoked={(a) => afterTokens([a])}
					/>
				{:else if tab === 'grants'}
					<GrantsTab
						{groups}
						loading={grantsLoading}
						error={grantData.error}
						onretry={() => grantData.refresh()}
						{own}
						onrevoke={(g) => revokeGroups([g])}
						onrevoked={(g) => afterGrants([g])}
						onask={(g) => confirm([g], [])}
					/>
				{:else}
					<FeesTab
						{given}
						{received}
						loading={feesLoading}
						error={feeData.error}
						onretry={() => feeData.refresh()}
						{own}
						isOwn={(grantee) => ownSet.has(grantee)}
						onrevoke={(f) => revokeFees([f])}
						onrevoked={(f) => afterFees([f])}
						onask={(f) => confirm([], [f])}
					/>
				{/if}
			</Section>
		</div>

		{#if own}
			<RevokeAllModal bind:open={revokeAllOpen} approvals={sorted} account={account} {evmBlocked} onrevoked={afterTokens} />
			<Modal bind:open={askOpen} title="Turn off one-click trading" size="sm">
				<p class="mb-3">One-click trading stops until you turn it on again.</p>
				<TxButton label="Revoke" run={runAsk} onSuccess={afterAsk} class="w-full" />
			</Modal>
		{/if}
	{/if}
</div>
