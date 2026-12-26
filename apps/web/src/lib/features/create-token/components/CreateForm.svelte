<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import Check from '$lib/components/Check.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtSmall, toHuman } from '$lib/format'
	import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import ImageIcon from '$lib/icons/image-line.svelte'
	import { INJ_DENOM } from '$lib/injective/config'
	import { broadcast, estimateFee, type TxResult } from '$lib/injective/tx'
	import { resource } from '$lib/resource.svelte'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { copycat } from '$lib/tokens/copycat'
	import { resolveTokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { Radio, RadioGroup } from '@ui-sdk/svelte/radio'
	import { untrack } from 'svelte'
	import { fetchCreationFee } from '../chain'
	import { draft } from '../draft.svelte'
	import {
		DEFAULT_DECIMALS,
		MAX_DECIMALS,
		MAX_DESCRIPTION,
		MAX_SUBDENOM,
		caretAfterGrouping,
		createPlan,
		decimalsProblem,
		denomOf,
		descriptionProblem,
		grouped,
		injFee,
		logoProblem,
		nameProblem,
		partsOf,
		subdenomFrom,
		subdenomProblem,
		supplyToBase,
		symbolProblem,
	} from '../token'
	import Created, { type Made } from './Created.svelte'
	import NextSteps from './NextSteps.svelte'
	import TokenFace from './TokenFace.svelte'

	// Create: the form on the left fills the card on the right as it's typed. One transaction makes the denom, sets what
	// wallets show, mints the supply and, for a fixed supply, hands control to nobody. Its cost is simulated before the
	// wallet opens. Once made, the form gives way to the new token and what to do with it.
	// Props: created (the denoms this account made: their subdenoms can't be used again; undefined while unknown),
	// oncreated() (the list of "Yours" is read again).
	let { created, oncreated }: { created: string[] | undefined; oncreated: () => void } = $props()

	const SIMULATE_DELAY_MS = 500
	const PRESETS = [
		{ label: '1M', value: '1,000,000' },
		{ label: '100M', value: '100,000,000' },
		{ label: '1B', value: '1,000,000,000' },
	]

	const fee = resource(() => 'create-token:fee', fetchCreationFee)
	const creationFee = $derived(fee.value ? injFee(fee.value) : undefined)

	let made = $state<Made>()
	let advanced = $state(draft.decimals !== DEFAULT_DECIMALS || draft.subdenom !== '')

	const creator = $derived(wallet.injectiveAddress)
	const symbol = $derived(draft.symbol.trim())
	const subdenom = $derived(draft.subdenom || subdenomFrom(draft.symbol))
	const taken = $derived((created ?? []).map((d) => partsOf(d)?.subdenom ?? ''))
	const denom = $derived(creator && subdenom ? denomOf(creator, subdenom) : '')
	const supply = $derived(supplyToBase(draft.supply, draft.decimals))

	// The logo as the browser loads it: a link that answers no picture is said to be broken.
	let logoLoaded = $state<{ url: string; ok: boolean }>()
	const logoUrl = $derived(logoProblem(draft.logo) ? '' : draft.logo.trim())
	const logoState = $derived(!logoUrl ? undefined : logoLoaded?.url === logoUrl ? (logoLoaded.ok ? 'ok' : 'broken') : 'loading')

	const problems = $derived({
		name: nameProblem(draft.name),
		symbol: symbolProblem(draft.symbol),
		logo: logoProblem(draft.logo) || (logoState === 'broken' ? 'No picture at this link' : ''),
		description: descriptionProblem(draft.description),
		decimals: decimalsProblem(draft.decimals),
		subdenom: subdenomProblem(subdenom, taken),
		supply: typeof supply === 'string' ? supply : '',
	})
	// Shown under a field once there's something in it; an empty field is named by the button.
	const shown = $derived({
		name: draft.name.trim() ? problems.name : '',
		symbol: draft.symbol.trim() ? problems.symbol : '',
		subdenom: subdenom ? problems.subdenom : '',
		supply: draft.supply.trim() ? problems.supply : '',
	})
	const fake = $derived(!problems.symbol && copycat({ denom: '', symbol, name: '', decimals: 0, kind: 'factory', verified: false, sources: [] }))

	const missing = $derived([!draft.name.trim() && 'a name', !symbol && 'a symbol', !draft.supply.trim() && 'a supply'].filter((m) => m !== false))
	const valid = $derived(Object.values(problems).every((p) => !p) && logoState !== 'loading')

	const token = $derived(
		creator && valid && typeof supply === 'bigint'
			? { creator, subdenom, name: draft.name, symbol, logo: draft.logo, description: draft.description, decimals: draft.decimals, supply, keepControl: draft.keepControl, adminBurn: draft.adminBurn }
			: undefined,
	)
	const plan = $derived(token ? createPlan(token) : undefined)

	// The network fee, simulated a moment after the last change. Kept with what it was simulated for.
	const planKey = $derived(plan ? JSON.stringify(plan, (_, v) => (typeof v === 'bigint' ? v.toString() : v)) : '')
	let estimate = $state.raw<{ of: string; fee?: bigint; error?: string }>()
	const current = $derived(estimate?.of === planKey ? estimate : undefined)
	$effect(() => {
		const key = planKey
		const steps = untrack(() => plan)
		if (!key || !steps) return
		let live = true
		const timer = setTimeout(async () => {
			try {
				const { msgsOf } = await import('../create-msgs')
				const { fee } = await estimateFee(msgsOf(steps))
				if (live) estimate = { of: key, fee }
			} catch (err) {
				if (live) estimate = { of: key, error: err instanceof Error ? err.message : String(err) }
			}
		}, SIMULATE_DELAY_MS)
		return () => {
			live = false
			clearTimeout(timer)
		}
	})

	const inj = $derived(knownBalance(INJ_DENOM))
	const needed = $derived(creationFee === undefined ? undefined : creationFee + (current?.fee ?? 0n))
	const short = $derived(inj !== undefined && needed !== undefined && inj < needed)

	/** The one thing to say above the button, the most pressing first. */
	const notice = $derived.by((): { tone: 'destructive'; text: string } | undefined => {
		if (fee.error && !fee.value) return { tone: 'destructive', text: 'Couldn’t read the creation fee.' }
		if (short && needed !== undefined)
			return { tone: 'destructive', text: current?.fee !== undefined ? `Not enough INJ: it costs ${fmtInj(needed)} INJ with the network fee.` : `Not enough INJ: it costs ${fmtInj(needed)} INJ and a network fee.` }
		if (current?.error) return { tone: 'destructive', text: current.error }
		return undefined
	})

	const disabledReason = $derived(
		missing.length ? `Add ${missing[0]}`
		: !valid ? 'Fix what’s marked'
		: fee.error && !fee.value ? 'Fee unknown'
		: short ? 'Not enough INJ'
		: current?.error ? 'It would fail'
		: undefined,
	)

	function fmtInj(raw: bigint) {
		return fmtSmall(toHuman(raw, 18))
	}

	function typeSupply(event: Event & { currentTarget: HTMLInputElement }) {
		const field = event.currentTarget
		const caret = field.selectionStart ?? field.value.length
		const kept = field.value.slice(0, caret).replace(/,/g, '').length
		const next = grouped(field.value)
		const plain = next.replace(/,/g, '')
		// Digits with one point, and no more decimals than the token has; anything else is undone.
		if (!/^\d*\.?\d*$/.test(plain) || (plain.split('.')[1]?.length ?? 0) > draft.decimals) {
			field.value = draft.supply
			return
		}
		draft.supply = next
		field.value = next
		const at = caretAfterGrouping(next, kept)
		field.setSelectionRange(at, at)
	}

	function typeDecimals(event: Event & { currentTarget: HTMLInputElement }) {
		const n = Number(event.currentTarget.value)
		draft.decimals = event.currentTarget.value === '' || !Number.isInteger(n) ? DEFAULT_DECIMALS : Math.min(Math.max(n, 0), MAX_DECIMALS)
	}

	async function run(): Promise<TxResult> {
		if (!plan) throw new Error('Fill in the form first.')
		const { msgsOf } = await import('../create-msgs')
		return broadcast(msgsOf(plan))
	}

	function done(result: TxResult) {
		if (!token) return
		made = { denom: denomOf(token.creator, token.subdenom), symbol: token.symbol, name: token.name.trim(), logo: token.logo.trim(), supply: token.supply, decimals: token.decimals, fixed: !token.keepControl, txHash: result.txHash }
		oncreated()
		// So the rest of the app knows its symbol and decimals at once.
		resolveTokens([made.denom]).catch(() => {})
	}

	const label = 'text-muted-foreground text-xs leading-4'
	const error = 'text-destructive text-xs leading-4'
	// A group's title bar, like a Section's.
	const heading = 'flex h-9 items-center border-b px-3 leading-5 font-medium'
</script>

{#if made}
	<Created token={made} onagain={() => (made = undefined)} />
{:else}
	<div class="grid items-start gap-3 lg:grid-cols-[1fr_20rem]">
		<Card bodyClass="p-0">
			<!-- 1. The token -->
			<fieldset>
				<legend class="contents"><h2 class={heading}>The token</h2></legend>
				<div class="flex flex-col gap-3 px-3 pt-2.5 pb-3">
					<div class="grid grid-cols-[1fr_9rem] gap-2">
						<label class="flex min-w-0 flex-col gap-1">
							<span class={label}>Name</span>
							<input class="field" bind:value={draft.name} placeholder="Shroom" maxlength={80} autocomplete="off" aria-invalid={!!shown.name} data-autofocus />
							{#if shown.name}<span class={error}>{shown.name}</span>{/if}
						</label>
						<label class="flex min-w-0 flex-col gap-1">
							<span class={label}>Symbol</span>
							<input
								class="field uppercase placeholder:normal-case"
								value={draft.symbol}
								oninput={(e) => (draft.symbol = e.currentTarget.value.toUpperCase())}
								placeholder="SHROOM"
								maxlength={12}
								autocomplete="off"
								spellcheck="false"
								aria-invalid={!!shown.symbol}
							/>
							{#if shown.symbol}<span class={error}>{shown.symbol}</span>{/if}
						</label>
					</div>
					{#if fake}
						<p class="text-warning -mt-1 text-xs leading-4">{symbol} is a listed token: people will take yours for a fake.</p>
					{/if}

					<div class="flex flex-col gap-1">
						<span class="flex items-center gap-1 {label}">
							Logo <span class="text-muted-foreground/70">optional</span>
							<InfoTip text="A square picture under 100 kB works best. It can’t be uploaded here: put it online first (your site, or IPFS through an https gateway) and paste its link." label="About the logo" />
						</span>
						<div class="flex items-center gap-2">
							<span class="bg-muted text-muted-foreground relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full">
								{#if logoUrl}
									{#key logoUrl}
										<img
											src={logoUrl}
											alt=""
											class={['size-full object-cover', logoState !== 'ok' && 'invisible']}
											onload={() => (logoLoaded = { url: logoUrl, ok: true })}
											onerror={() => (logoLoaded = { url: logoUrl, ok: false })}
										/>
									{/key}
								{/if}
								{#if logoState !== 'ok'}<ImageIcon class="absolute size-4" aria-hidden="true" />{/if}
							</span>
							<input class="field" type="url" bind:value={draft.logo} placeholder="https://…/logo.png" autocomplete="off" spellcheck="false" aria-label="Logo link" aria-invalid={!!problems.logo} />
						</div>
						{#if problems.logo}<span class={error}>{problems.logo}</span>{/if}
					</div>

					<label class="flex flex-col gap-1">
						<span class="flex items-center justify-between {label}">
							<span>Description <span class="text-muted-foreground/70">optional</span></span>
							{#if draft.description}<span class={['tabular-nums', problems.description && 'text-destructive']}>{draft.description.trim().length}/{MAX_DESCRIPTION}</span>{/if}
						</span>
						<textarea class="field h-auto min-h-16 resize-y py-1.5 leading-5" rows="2" bind:value={draft.description} placeholder="What it’s for" aria-invalid={!!problems.description}></textarea>
					</label>
				</div>
			</fieldset>

			<!-- 2. Supply -->
			<fieldset class="border-t">
				<legend class="contents"><h2 class={heading}>Supply</h2></legend>
				<div class="flex flex-col gap-3 px-3 pt-2 pb-3">
					<div class="flex flex-col gap-1.5">
						<div class="flex items-center justify-between gap-2">
							<label for="create-supply" class={label}>How many to make now</label>
							<div class="flex gap-1">
								{#each PRESETS as p (p.label)}
									<Button variant="secondary" size="xs" class="px-2 tabular-nums" aria-pressed={draft.supply === p.value} onclick={() => (draft.supply = p.value)}>{p.label}</Button>
								{/each}
							</div>
						</div>
						<label class="field h-10 text-[17px]" aria-invalid={!!shown.supply}>
							<input id="create-supply" value={draft.supply} oninput={typeSupply} inputmode="decimal" placeholder="1,000,000,000" autocomplete="off" class="tabular-nums" />
							{#if symbol}<span class="text-muted-foreground shrink-0 text-[13px]">{symbol}</span>{/if}
						</label>
						{#if shown.supply}<span class={error}>{shown.supply}</span>{/if}
					</div>

					<div>
						<button
							type="button"
							class="text-muted-foreground hover:text-foreground focus-visible:ring-ring -mx-1 -my-1 inline-flex h-6 items-center gap-1 rounded-sm px-1 text-xs outline-none focus-visible:ring-2"
							aria-expanded={advanced}
							onclick={() => (advanced = !advanced)}
						>
							Advanced <ArrowDownIcon class={['size-3.5 transition-transform duration-150', advanced && 'rotate-180']} aria-hidden="true" />
						</button>
						{#if advanced}
							<div class="appear mt-3 grid grid-cols-[6rem_1fr] gap-2">
								<label class="flex flex-col gap-1">
									<span class="flex items-center gap-1 {label}">
										Decimals
										<InfoTip text="How finely it divides: with 6 decimals, the smallest amount anyone can send is 0.000001." label="About decimals" />
									</span>
									<input class="field tabular-nums" type="number" min="0" max={MAX_DECIMALS} step="1" value={draft.decimals} oninput={typeDecimals} aria-invalid={!!problems.decimals} />
								</label>
								<label class="flex min-w-0 flex-col gap-1">
									<span class="flex items-center gap-1 {label}">
										Subdenom
										<InfoTip text="The last part of its denom, which can’t change later. Made from the symbol unless you choose one." label="About the subdenom" />
									</span>
									<input
										class="field font-mono text-xs"
										value={draft.subdenom || subdenom}
										oninput={(e) => (draft.subdenom = e.currentTarget.value.trim())}
										placeholder={subdenomFrom(draft.symbol) || 'shroom'}
										maxlength={MAX_SUBDENOM}
										autocomplete="off"
										spellcheck="false"
										aria-invalid={!!shown.subdenom}
									/>
									{#if shown.subdenom}<span class={error}>{shown.subdenom}</span>{/if}
								</label>
							</div>
						{:else if shown.subdenom}
							<p class="{error} mt-2">{shown.subdenom}: choose another subdenom under Advanced.</p>
						{/if}
					</div>
				</div>
			</fieldset>

			<!-- 3. Control -->
			<fieldset class="border-t">
				<legend class="contents"><h2 class={heading}>Control</h2></legend>
				<div class="flex flex-col gap-3 p-3">
					<RadioGroup aria-label="Who controls it" value={draft.keepControl ? 'keep' : 'nobody'} onValueChange={(v) => v && (draft.keepControl = v === 'keep')} class="@container grid gap-1.5">
						<div class="grid grid-cols-1 gap-1.5 @[30rem]:grid-cols-2">
							{#each [{ value: 'keep', title: 'I keep control', what: 'I can make more later and change its details.', buyers: 'Buyers trust you not to make more.' }, { value: 'nobody', title: 'Nobody controls it', what: 'The supply is fixed for good.', buyers: 'Buyers know nobody can make more or change it.' }] as c (c.value)}
								<Radio value={c.value}>
									{#snippet render({ props, state })}
										<button
											{...props}
											class={[
												// text-foreground, border-0: ui-sdk's own radio style would colour and outline the tile like a radio dot.
												'tile text-foreground flex h-full w-full min-w-0 flex-col items-stretch justify-start gap-1 border-0 px-3 py-2.5 text-left inset-ring transition-[background-color,box-shadow] duration-100 outline-none focus-visible:ring-2 focus-visible:ring-ring',
												state.checked ? 'inset-ring-ring' : 'hover:bg-raised/60 inset-ring-transparent',
											]}
										>
											<span class="flex items-center gap-2 font-medium">
												<span class={['flex size-3.5 shrink-0 items-center justify-center rounded-full border', state.checked ? 'border-foreground' : 'border-input']} aria-hidden="true">
													{#if state.checked}<span class="bg-foreground size-1.5 rounded-full"></span>{/if}
												</span>
												{c.title}
											</span>
											<span class="text-xs leading-4">{c.what}</span>
											<span class="text-muted-foreground text-xs leading-4">{c.buyers}</span>
										</button>
									{/snippet}
								</Radio>
							{/each}
						</div>
					</RadioGroup>
					{#if draft.keepControl}
						<Check bind:checked={draft.adminBurn}>
							Let me burn anyone’s tokens
							<span class="text-warning block text-xs leading-4">People distrust tokens that allow this.</span>
						</Check>
					{/if}
				</div>
			</fieldset>

			<div class="flex flex-col gap-3 border-t px-3 pt-3 pb-2.5">
				{#if notice}
					<Notice tone={notice.tone}>
						{notice.text}
						{#if fee.error && !fee.value}<button type="button" class="ml-1 underline underline-offset-2" onclick={() => fee.refresh()}>Retry</button>{/if}
					</Notice>
				{/if}
				<TxButton label="Create {symbol || 'token'}" {run} disabled={!!disabledReason} {disabledReason} successTitle="{symbol} created" onSuccess={done} class="w-full" />
				<dl class="rows">
					<div>
						<dt>Creation fee</dt>
						<dd>{#if creationFee !== undefined}{fmtInj(creationFee)} INJ{:else if fee.loading}<span class="skeleton inline-block h-3 w-14 rounded align-middle"></span>{:else}–{/if}</dd>
					</div>
					{#if current?.fee !== undefined}
						<div>
							<dt>Network fee</dt>
							<dd>{fmtInj(current.fee)} INJ</dd>
						</div>
					{/if}
					{#if typeof supply === 'bigint'}
						<div>
							<dt>You receive</dt>
							<dd class="truncate">{grouped(toHuman(supply, draft.decimals))} {symbol}</dd>
						</div>
					{/if}
				</dl>
			</div>
		</Card>

		<div class="lg:sticky lg:top-3">
			<Card title="How it looks" bodyClass="flex flex-col gap-3">
				<TokenFace {denom} {symbol} name={draft.name.trim()} logo={logoState === 'ok' ? logoUrl : ''} supply={typeof supply === 'bigint' ? supply : undefined} decimals={draft.decimals} fixed={!draft.keepControl} />
				<NextSteps />
			</Card>
		</div>
	</div>
{/if}
