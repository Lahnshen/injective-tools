<script lang="ts">
	import { short } from '$lib/format'
	import { contractName, EVM_NAMES, type BsAddress } from './evm'
	import { LINK, addressPath } from './links'

	// An EVM address in a table cell or a sentence: a link to its explorer page, showing Blockscout's name for it (a
	// verified contract's, or its implementation's for a proxy), else the short address in mono. The full address is in
	// the title; it stays clickable inside a row that is a link. The zero address reads "Null address" (mints come from it, burns go to it); precompiles get their name.
	// Props: address (Blockscout's BsAddress, or a bare 0x… hash), class?.
	let { address, class: className = '' }: { address: BsAddress | string; class?: string } = $props()

	const ZERO = '0x0000000000000000000000000000000000000000'
	const hash = $derived(typeof address === 'string' ? address : address.hash)
	const name = $derived(hash.toLowerCase() === ZERO ? 'Null address' : (typeof address === 'string' ? undefined : contractName(address)) ?? EVM_NAMES[hash.toLowerCase()])
</script>

<a href={addressPath(hash)} class={[LINK, 'relative z-10 block min-w-0 truncate', !name && 'font-mono text-xs', className]} title={hash}>{name ?? short(hash)}</a>
