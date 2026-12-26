<script lang="ts">
  import usdcLogo from '../../assets/usdc.svg'
  import CoinsIcon from '$lib/icons/coins-line.svelte'
  import { cn } from '$lib/utils'

  // A token's logo, on a muted disc while it loads; coins on that disc when it has none (or it fails to load).
  let { token, class: className = '' }: { token: { symbol: string; logo?: string }; class?: string } = $props()
  let failed = $state(false)
  const src = $derived(token.logo ?? (token.symbol === 'USDC' ? usdcLogo : undefined))
  $effect(() => {
    void src
    failed = false
  })
</script>

{#if src && !failed}
  <img {src} alt="" class={cn('bg-muted size-5 shrink-0 rounded-full object-cover', className)} onerror={() => (failed = true)} />
{:else}
  <span class={cn('bg-muted text-muted-foreground inline-flex size-5 shrink-0 items-center justify-center rounded-full', className)} aria-hidden="true">
    <CoinsIcon class="size-[60%]" />
  </span>
{/if}
