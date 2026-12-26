<script lang="ts">
	import type { AbiParameter } from 'viem'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import { fmtDay, fmtExactTime } from '$lib/dates'
	import { evmAddressUrl } from '$lib/injective/config'
	import CodeBlock from '../CodeBlock.svelte'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import Row from '../Row.svelte'
	import { formatValue, withSeparators } from './abi'
	import { licenseLabel, proxyLabel, type ContractData } from './api'
	import BytecodeFunctions from './BytecodeFunctions.svelte'
	import SourceBlock from './SourceBlock.svelte'
	import Value from './Value.svelte'

	// The Contract tab's Code view. Verified: the compiler settings, the decoded constructor arguments, each source file
	// and the ABI as collapsible blocks. Not verified, or not known (Blockscout didn't answer): a line that says which,
	// the bytecode size, and the functions found in the bytecode; a link to verify it on Blockscout when it says it isn't.
	// A proxy's kind and implementation either way. Full width in the address page's tabs box, with no box of its own: the facts are a plain
	// list (Details would draw one), the files rows edge to edge.
	// Props: address, data (loadContract's).
	let { address, data }: { address: string; data: ContractData } = $props()

	const c = $derived(data.contract)
	const files = $derived(
		c.is_verified
			? [...(c.source_code ? [{ file_path: c.file_path || `${c.name ?? 'Contract'}.sol`, source_code: c.source_code }] : []), ...(c.additional_sources ?? [])]
			: [],
	)
	const abiText = $derived(c.abi ? JSON.stringify(c.abi, null, 2) : '')
	const compiler = $derived(c.compiler_version ? `${c.language ? `${c.language[0]!.toUpperCase()}${c.language.slice(1)} ` : ''}${c.compiler_version}` : undefined)
	// Details' grid, without its box.
	const FACTS = 'grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 px-3 leading-5 sm:grid-cols-[8rem_minmax(0,1fr)]'
	const lines = (text: string) => `${withSeparators(BigInt(text.split('\n').length))} lines`
</script>

{#snippet proxyRows()}
	{#if data.proxyType}<Row label="Proxy">{proxyLabel(data.proxyType)}</Row>{/if}
	{#if data.implementation}
		<Row label="Implementation">
			<EvmAddressLink address={{ hash: data.implementation.address, name: data.implementation.name, is_contract: true }} class="inline-block max-w-full align-bottom" />
		</Row>
	{/if}
{/snippet}

{#if !c.is_verified}
	<div class="flex flex-col gap-3 py-3">
		<p class="text-muted-foreground px-3 text-xs">{data.lookedUp ? 'Not verified' : 'Its source code can’t be looked up right now.'}</p>
		<dl class={FACTS}>
			<Row label="Bytecode">{withSeparators(BigInt(data.bytecodeSize))} bytes</Row>
			{@render proxyRows()}
		</dl>
		{#if data.lookedUp}
			<a
				href="{evmAddressUrl(address)}?tab=contract"
				target="_blank"
				rel="noreferrer"
				class="text-muted-foreground hover:text-foreground mx-3 inline-flex w-fit items-center gap-1 text-xs underline-offset-2 hover:underline"
			>
				Verify on Blockscout <ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
			</a>
		{/if}
	</div>
	{#if data.selectors?.length}<BytecodeFunctions selectors={data.selectors} />{/if}
{:else}
	<div class="py-3">
		<dl class={FACTS}>
			{#if c.name}<Row label="Name">{c.name}</Row>{/if}
			{#if compiler}<Row label="Compiler"><span class="[overflow-wrap:anywhere]">{compiler}</span></Row>{/if}
			<Row label="Optimization">
				{#if c.optimization_enabled}Yes{#if c.optimization_runs != null}<span class="text-muted-foreground tabular-nums">{` · ${withSeparators(BigInt(c.optimization_runs))} runs`}</span>{/if}{:else}No{/if}
			</Row>
			{#if c.evm_version}<Row label="EVM version">{c.evm_version}</Row>{/if}
			{#if c.license_type}<Row label="License">{licenseLabel(c.license_type)}</Row>{/if}
			{#if c.verified_at}
				<Row label="Verified"><span title={fmtExactTime(c.verified_at)}>{fmtDay(c.verified_at)}</span>{#if c.is_partially_verified}<span class="text-muted-foreground">{', partial match'}</span>{/if}</Row>
			{/if}
			{@render proxyRows()}
		</dl>
	</div>

	{#if c.decoded_constructor_args?.length}
		<section class="border-t py-3">
			<h3 class="mb-2 px-3 text-sm font-medium">Constructor arguments</h3>
			<dl class={FACTS}>
				{#each c.decoded_constructor_args as [value, param], i (i)}
					<Row label={param.name || `#${i}`}>
						<Value shown={formatValue(param as AbiParameter, value)} />
						<span class="text-muted-foreground ml-1 font-mono text-[11px]">{param.type}</span>
					</Row>
				{/each}
			</dl>
		</section>
	{:else if c.constructor_args && c.constructor_args !== '0x'}
		<section class="border-t px-3 py-3">
			<h3 class="mb-2 text-sm font-medium">Constructor arguments</h3>
			<CodeBlock text={c.constructor_args} label="arguments" class="max-h-40" />
		</section>
	{/if}

	{#if files.length}
		<section class="border-t">
			<h3 class="flex h-9 items-center gap-1.5 px-3 text-sm font-medium">
				Source code<span class="text-muted-foreground text-xs font-normal">{files.length === 1 ? '1 file' : `${files.length} files`}</span>
			</h3>
			<div class="divide-y border-t">
				{#each files as file, i (file.file_path)}
					<SourceBlock path={file.file_path} text={file.source_code} meta={lines(file.source_code)} open={i === 0} />
				{/each}
			</div>
		</section>
	{/if}

	{#if abiText}
		<section class="border-t">
			<SourceBlock path="ABI" text={abiText} meta="{c.abi?.length ?? 0} entries" copyLabel="ABI" />
		</section>
	{/if}
{/if}
