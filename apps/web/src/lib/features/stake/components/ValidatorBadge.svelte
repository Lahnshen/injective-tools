<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import type { Validator } from '../types'

	// A validator's state, only when it isn't the usual one: Jailed (out, and penalised) or Inactive (out of the active
	// set). Either way it earns nothing. An active validator shows nothing.
	let { validator }: { validator: Pick<Validator, 'status' | 'jailed'> } = $props()
</script>

{#if validator.jailed}
	<Badge tone="warning" title="Jailed for downtime or misbehaviour: it earns no rewards">Jailed</Badge>
{:else if validator.status !== 'bonded'}
	<Badge tone="warning" title="Not in the active set: it earns no rewards">Inactive</Badge>
{/if}
