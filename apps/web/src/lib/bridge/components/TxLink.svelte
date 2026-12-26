<script lang="ts">
  import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'

  // A step's transaction on its chain's explorer, at the step's right end.
  let { href, label, text = 'Transaction' }: { href: string; label: string; text?: string } = $props()
</script>

<a class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-0.5 rounded-sm outline-none focus-visible:ring-2" {href} target="_blank" rel="noopener noreferrer" title={label}>
  {text}<ArrowUpRightIcon class="size-3" aria-hidden="true" />
</a>
