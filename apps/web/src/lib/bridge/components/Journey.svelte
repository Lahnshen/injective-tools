<script lang="ts">
  import { duration } from '$lib/bridge/routes'
  import { fmtDayTime, fmtExactTime } from '$lib/dates'
  import ChainIcon from './ChainIcon.svelte'
  import { elapsed } from './elapsed'

  // The top of a transfer's card: what was sent (and what it becomes), the two chains with a line between them along which
  // a dot travels while it's on its way, what's happening now in words, and how long it has taken against how long it
  // usually takes.
  // flow: 'moving' (the dot travels), 'waiting' (stopped half way: someone has to claim it), 'done', 'failed'.
  interface Props {
    source?: { id: string; name: string; logo?: string }
    destination?: { id: string; name: string; logo?: string }
    sourceName: string
    destinationName: string
    amount: string
    sub?: string
    flow: 'moving' | 'waiting' | 'done' | 'failed'
    now?: string
    at?: number
    usual?: number
  }
  let { source, destination, sourceName, destinationName, amount, sub, flow, now, at, usual }: Props = $props()

  // The clock ticks while it moves; a finished transfer says when it was sent instead.
  let clock = $state(Date.now())
  $effect(() => {
    if (flow !== 'moving' || !at) return
    const timer = setInterval(() => (clock = Date.now()), 1000)
    return () => clearInterval(timer)
  })
</script>

<div class="flex flex-col items-center px-3 py-4 text-center">
  <p class="max-w-full truncate text-[17px] leading-6 tabular-nums">{amount}</p>
  {#if sub}<p class="text-muted-foreground max-w-full truncate text-xs leading-4">{sub}</p>{/if}

  <div class="mt-5 flex w-full max-w-80 items-start gap-3">
    <div class="flex w-20 shrink-0 flex-col items-center gap-1.5">
      <ChainIcon chain={source ?? { id: '', name: sourceName }} class="size-9" />
      <span class="text-muted-foreground max-w-full truncate text-xs leading-4">{sourceName}</span>
    </div>
    <!-- The line runs between the two logos' centres (18px down); done, it's drawn in full. -->
    <div class="relative mt-[17.5px] h-px flex-1" aria-hidden="true">
      <span class={['absolute inset-0 transition-colors duration-200', flow === 'done' ? 'bg-success/60' : flow === 'failed' ? 'bg-destructive/40' : 'bg-border']}></span>
      {#if flow === 'moving'}
        <span class="travel absolute inset-0"><span class="bg-foreground absolute top-1/2 -left-1 size-2 -translate-y-1/2 rounded-full"></span></span>
      {:else if flow === 'waiting'}
        <span class="bg-warning absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-full"></span>
      {/if}
    </div>
    <div class="flex w-20 shrink-0 flex-col items-center gap-1.5">
      <ChainIcon chain={destination ?? { id: '', name: destinationName }} class="size-9" />
      <span class="text-muted-foreground max-w-full truncate text-xs leading-4">{destinationName}</span>
    </div>
  </div>

  {#if now}<p class={['mt-5 max-w-full text-[13px] leading-5', flow === 'failed' ? 'text-destructive' : flow === 'waiting' && 'text-warning']}>{now}</p>{/if}
  {#if at}
    <p class="text-muted-foreground text-xs leading-4 tabular-nums" title={fmtExactTime(at)}>
      {#if flow === 'moving'}
        {elapsed(clock - at)} so far{#if usual}, usually {duration(usual)}{/if}
      {:else}
        Sent {fmtDayTime(at)}
      {/if}
    </p>
  {/if}
</div>

<style>
  /* The dot crosses the line and starts again; it stays in the middle for those who asked for less motion. */
  .travel {
    animation: travel 1.8s ease-in-out infinite;
  }
  @keyframes travel {
    from {
      transform: translateX(0);
      opacity: 0;
    }
    15%,
    85% {
      opacity: 1;
    }
    to {
      transform: translateX(100%);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .travel {
      animation: none;
      transform: translateX(50%);
    }
  }
</style>
