<script lang="ts">
  import { goto } from '$app/navigation'
  import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
  import { app } from '$lib/bridge/app.svelte'

  // The tabs of each Bridge form (Transfer, Get INJ, Track), for its Widget's first line: each one is a route, so the
  // address bar, back and forward follow them.
  let { disabled = false }: { disabled?: boolean } = $props()

  // Get INJ is there only when it's offered (offers.ts) and the server swaps. The bridge form's link keeps its route.
  const tabs = $derived(
    [
      { value: 'bridge', label: 'Transfer', href: `/bridge${app.bridgeQuery}` },
      { value: 'swap', label: 'Get INJ', href: '/bridge/get-inj' },
      { value: 'track', label: 'Track', href: '/bridge/track' },
    ].filter((tab) => tab.value !== 'swap' || !app.config || app.config.swap),
  )
  // A tab shows its form, as a link does, rather than a transfer opened from the list.
  function show(view: string) {
    const tab = tabs.find((t) => t.value === view)
    if (!tab) return
    app.open = undefined
    void goto(tab.href)
  }
</script>

<SegmentedTabs size="text" label="Bridge pages" options={tabs} value={app.view ?? ''} {disabled} onchange={show} />
