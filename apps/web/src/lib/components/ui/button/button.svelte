<script lang="ts" module>
	import { type VariantProps, tv } from "tailwind-variants";
	import { cn, type WithElementRef } from "$lib/utils.js";
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";

	// default: a form's one main button. outline: any other button. secondary: the same without its line, for a button on a
	// tile. ghost: icons and quiet actions. row: what a table's row does (size xs): words, until the row (class "group") is
	// hovered. long, short: a form's main button that buys or sells.
	export const buttonVariants = tv({
		base: "focus-visible:ring-ring inline-flex shrink-0 items-center justify-center rounded-md border border-transparent text-[13px] font-medium whitespace-nowrap transition-[background-color,border-color,color,scale] duration-100 outline-none select-none focus-visible:ring-2 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		variants: {
			variant: {
				default:
					"bg-primary text-primary-foreground border-0 hover:bg-[color-mix(in_oklch,var(--primary),var(--background)_14%)] disabled:bg-foreground/[0.05] disabled:text-muted-foreground disabled:opacity-100",
				long: "bg-long text-background border-0 hover:bg-[color-mix(in_oklch,var(--long),var(--background)_12%)] disabled:bg-foreground/[0.05] disabled:text-muted-foreground disabled:opacity-100",
				short: "bg-short text-background border-0 hover:bg-[color-mix(in_oklch,var(--short),var(--background)_12%)] disabled:bg-foreground/[0.05] disabled:text-muted-foreground disabled:opacity-100",
				outline: "border-border hover:border-input hover:bg-foreground/[0.05] aria-expanded:bg-foreground/[0.05] bg-transparent",
				secondary: "bg-foreground/[0.06] hover:bg-foreground/[0.1] aria-expanded:bg-foreground/[0.1]",
				ghost: "hover:bg-foreground/[0.06] aria-expanded:bg-foreground/[0.06] bg-transparent",
				row: "text-muted-foreground group-hover:bg-foreground/[0.07] group-hover:text-foreground hover:bg-foreground/[0.13] focus-visible:text-foreground bg-transparent",
				destructive: "bg-destructive/10 text-destructive hover:bg-destructive/[0.17]",
				link: "bg-transparent text-foreground underline-offset-4 hover:underline",
			},
			size: {
				default: "h-8 gap-1.5 px-3",
				xs: "h-6 gap-1 rounded-sm px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
				sm: "h-7 gap-1.5 px-2.5 text-xs",
				lg: "h-9 gap-2 px-4",
				icon: "size-8",
				"icon-xs": "size-6 rounded-sm [&_svg:not([class*='size-'])]:size-3",
				"icon-sm": "size-7",
				"icon-lg": "size-9",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>["variant"];
	export type ButtonSize = VariantProps<typeof buttonVariants>["size"];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	let {
		class: className,
		variant = "default",
		size = "default",
		ref = $bindable(null),
		href = undefined,
		type = "button",
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? "link" : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}
