<script lang="ts" module>
	// One state for every toggle on the page (the sidebar's and the mobile menu's), so their icons agree.
	const theme = $state({ dark: document.documentElement.classList.contains('dark') })
</script>

<script lang="ts">
	import MoonIcon from '$lib/icons/moon-line.svelte'
	import SunIcon from '$lib/icons/sun-line.svelte'

	function toggle() {
		theme.dark = !theme.dark
		document.documentElement.classList.toggle('dark', theme.dark)
		try {
			localStorage.setItem('theme', theme.dark ? 'dark' : 'light')
		} catch {
			// Storage can be blocked; the choice then lasts for this visit.
		}
	}
</script>

<button
	class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] flex size-6 items-center justify-center rounded-md transition-colors duration-100"
	aria-label={theme.dark ? 'Switch to light mode' : 'Switch to dark mode'}
	onclick={toggle}
>
	{#if theme.dark}<SunIcon class="size-3.5" />{:else}<MoonIcon class="size-3.5" />{/if}
</button>
