<script lang="ts">
	import IconTile from '$lib/components/IconTile.svelte'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import ExchangeIcon from '$lib/icons/exchange-line.svelte'
	import LinksIcon from '$lib/icons/links-line.svelte'
	import SendIcon from '$lib/icons/send-plane-line.svelte'

	// What people do with a token once it's made, in three lines under its card.
	const external = { target: '_blank', rel: 'noopener noreferrer' }
	const link = 'hover:text-foreground underline decoration-foreground/25 underline-offset-2 hover:decoration-foreground/60'
</script>

<div class="-mx-3 border-t px-3 pt-2.5">
	<h3 class="text-muted-foreground mb-2 text-xs leading-4">What comes next</h3>
	<ul class="flex flex-col gap-2 text-xs leading-4">
		<li class="flex items-center gap-2">
			<IconTile icon={SendIcon} size="sm" />
			<span><a href="/multisend" class={link}>Send it to many people</a> at once</span>
		</li>
		<li class="flex items-center gap-2">
			<IconTile icon={LinksIcon} size="sm" />
			<span>Give it an ERC-20 address from its row in your <a href="/" class={link}>portfolio</a></span>
		</li>
		<li class="flex items-center gap-2">
			<IconTile icon={ExchangeIcon} size="sm" />
			<span>
				Open a market on
				<a href="https://helixapp.com/" {...external} class="{link} inline-flex items-center gap-0.5">Helix<ArrowUpRightIcon class="size-3" aria-hidden="true" /></a>
				or
				<a href="https://choice.exchange/" {...external} class="{link} inline-flex items-center gap-0.5">Choice<ArrowUpRightIcon class="size-3" aria-hidden="true" /></a>
			</span>
		</li>
	</ul>
</div>
