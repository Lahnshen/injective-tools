<script lang="ts" module>
  // A way to bridge: Circle CCTP or one of the other bridges' quotes, in destination token units.
  // id: the bridge's, or with the side for one of Injective's two (see routeKey in Bridge). tag: a note shown by the name.
  // fee is already taken out of `out` (absent when the bridge doesn't say); extra is paid on top, in the source chain's gas
  // token; net is `out` less that.
  export type RouteOption = { id: string; provider: string; name: string; tag?: string; via?: string; out: bigint; min: bigint; net: bigint; seconds: number; time: string; fee?: string; extra?: string }
</script>

<script lang="ts">
  import CheckIcon from '$lib/icons/check-line.svelte'
  import { formatToken } from '$lib/bridge/evm'
  import { providerLogo } from '$lib/bridge/routes'
  import type { Token } from '$lib/bridge/api'

  // Every route for the transfer, best first, to pick one: what it delivers, how long it takes and what it charges.
  let { options, selected, token, onselect, disabled = false }: { options: RouteOption[]; selected: string; token: Token; onselect: (id: string) => void; disabled?: boolean } = $props()
</script>

<div class="flex flex-col" role="radiogroup" aria-label="Route">
  {#each options as option (option.id)}
    {@const logo = providerLogo(option.provider)}
    <button
      type="button"
      role="radio"
      aria-checked={option.id === selected}
      {disabled}
      class="hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04] flex w-full items-center gap-2.5 px-4 py-2 text-left outline-none transition-colors"
      onclick={() => onselect(option.id)}
    >
      {#if logo}<img src={logo} alt="" class="size-5 shrink-0 rounded-full object-cover" />{:else}<span class="size-5 shrink-0"></span>{/if}
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-1.5 text-[13px] leading-4 font-medium">
          <span class="truncate">{option.name}</span>
          {#if option.tag}<span class="text-muted-foreground shrink-0 text-xs font-normal">{option.tag}</span>{/if}
          {#if option.id === selected}<CheckIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />{/if}
        </span>
        <span class="text-muted-foreground block truncate text-xs leading-4">{option.time}{option.fee ? `, ${option.fee}` : ''}{option.extra ? ` + ${option.extra}` : ''}{option.via ? `, via ${option.via}` : ''}</span>
      </span>
      <span class="shrink-0 text-right text-[13px] tabular-nums">{formatToken(option.out, token.decimals)} <span class="text-muted-foreground">{token.symbol}</span></span>
    </button>
  {/each}
</div>
