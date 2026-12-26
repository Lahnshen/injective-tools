<script lang="ts">
	import { still } from '$lib/motion'
	import type { FlowGraph } from '../flow'
	import FlowNode from './FlowNode.svelte'
	import SignedAmount from './SignedAmount.svelte'

	// A transaction's flow, drawn left to right (flow.ts lays it out): small boxes for the addresses, curved 1.5px lines
	// with an arrow between them, the amounts on each line as its label. The lines draw in one after the other in the
	// order the money moved; hovering a node lights its lines and fades the rest. An edge that skips a column runs through a
	// free place in it, its label there; one that goes back (money returning to the signer) runs below. The columns move
	// together to fit the box; wider still, it scrolls sideways.
	// Props: graph, signers (marked).
	let { graph, signers }: { graph: FlowGraph; signers: string[] } = $props()

	const NODE_W = 156
	const NODE_H = 26
	/** Between two columns: room for an amount on the line, and no less than most amounts need. */
	const GAP_X = 150
	const GAP_MIN = 112
	const ROW = 68
	const PAD_X = 16
	const PAD_Y = 30
	const BELOW = 44

	let active = $state<string>()

	let room = $state(0)
	const gap = $derived(room && graph.layers > 1 ? Math.min(GAP_X, Math.max(GAP_MIN, Math.floor((room - PAD_X * 2 - graph.layers * NODE_W) / (graph.layers - 1)))) : GAP_X)

	const hasBack = $derived(graph.edges.some((e) => e.back))
	const width = $derived(PAD_X * 2 + graph.layers * NODE_W + (graph.layers - 1) * gap)
	const height = $derived(PAD_Y + graph.rows * ROW - (ROW - NODE_H) + 14 + (hasBack ? BELOW : 0))

	/** A place's top-left corner; a short column is centred against the tallest. */
	const corner = (p: { layer: number; row: number }) => ({ x: PAD_X + p.layer * (NODE_W + gap), y: PAD_Y + (p.row + (graph.rows - graph.sizes[p.layer]) / 2) * ROW })
	const at = $derived(new Map(graph.nodes.map((n) => [n.id, corner(n)])))
	const bottom = $derived(PAD_Y + graph.rows * ROW - (ROW - NODE_H))

	/** The edges in the order the money moved, each with its path, where its label goes and when it draws in. */
	const edges = $derived.by(() => {
		const ranked = [...graph.edges].sort((a, b) => a.order - b.order)
		const step = still() ? 0 : Math.min(150, 900 / Math.max(1, ranked.length))
		return ranked.map((e, i) => {
			const a = at.get(e.from)!
			const b = at.get(e.to)!
			let d: string
			let label: { x: number; y: number }
			if (e.back) {
				// Out of the bottom of one box, below everything, into the bottom of the other.
				const [x1, x2] = [a.x + NODE_W / 2 + 12, b.x + NODE_W / 2 - 12]
				const [y1, y2] = [a.y + NODE_H, b.y + NODE_H + 4]
				const low = bottom + BELOW - 10
				d = `M${x1},${y1} C${x1},${low} ${x2},${low} ${x2},${y2}`
				label = { x: (x1 + x2) / 2, y: low - 6 }
			} else {
				// From box to box, straight through each place it passes on the way.
				const [x1, y1] = [a.x + NODE_W, a.y + NODE_H / 2]
				const through = e.via.map(corner).map((p) => ({ x: p.x, y: p.y + NODE_H / 2 }))
				const [x2, y2] = [b.x - 4, b.y + NODE_H / 2]
				const curve = (fromX: number, fromY: number, toX: number, toY: number) => {
					const bend = Math.max(40, (toX - fromX) / 2)
					return `C${fromX + bend},${fromY} ${toX - bend},${toY} ${toX},${toY}`
				}
				let [x, y] = [x1, y1]
				d = `M${x},${y}`
				for (const p of through) {
					d += ` ${curve(x, y, p.x, p.y)} H${p.x + NODE_W}`
					;[x, y] = [p.x + NODE_W, p.y]
				}
				d += ` ${curve(x, y, x2, y2)}`
				label = through.length ? { x: through[0].x + NODE_W / 2, y: through[0].y } : { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }
			}
			return { ...e, key: `${e.from}>${e.to}`, d, label, delay: i * step, duration: step }
		})
	})

	const touches = (e: { from: string; to: string }) => active === undefined || e.from === active || e.to === active
	const near = (id: string) => active === undefined || id === active || graph.edges.some((e) => (e.from === active && e.to === id) || (e.to === active && e.from === id))
</script>

<div class="fade-x overflow-x-auto" bind:clientWidth={room}>
	<div class="relative mx-auto" style:width="{width}px" style:height="{height}px">
		<svg class="absolute inset-0 overflow-visible" {width} {height} aria-hidden="true">
			<defs>
				{#each ['dim', 'lit'] as tone (tone)}
					<marker id="flow-arrow-{tone}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
						<path d="M0,0.5 L7.5,4 L0,7.5 Z" class={tone === 'lit' ? 'fill-foreground' : 'fill-muted-foreground'} />
					</marker>
				{/each}
			</defs>
			{#each edges as e (e.key)}
				{@const lit = active !== undefined && touches(e)}
				<path
					d={e.d}
					pathLength="1"
					fill="none"
					stroke-width="1.5"
					marker-end="url(#flow-arrow-{lit ? 'lit' : 'dim'})"
					class={['draw transition-opacity duration-100', lit ? 'stroke-foreground' : 'stroke-muted-foreground/70', !touches(e) && 'opacity-15']}
					style:animation-delay="{e.delay}ms"
					style:animation-duration="{e.duration}ms"
				/>
			{/each}
		</svg>
		{#each edges as e (e.key)}
			<div
				class={['label bg-card absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center px-1 text-xs leading-4 transition-opacity duration-100', !touches(e) && 'opacity-15']}
				style:left="{e.label.x}px"
				style:top="{e.label.y}px"
				style:animation-delay="{e.delay + e.duration}ms"
			>
				{#each e.amounts as c (c.denom)}<SignedAmount denom={c.denom} amount={c.amount} sign={false} />{/each}
				{#if e.more}<span class="text-muted-foreground">+{e.more}</span>{/if}
			</div>
		{/each}
		{#each graph.nodes as n (n.id)}
			{@const p = at.get(n.id)!}
			<div
				class="absolute"
				style:left="{p.x}px"
				style:top="{p.y}px"
				style:width="{NODE_W}px"
				role="presentation"
				onpointerenter={() => (active = n.id)}
				onpointerleave={() => (active = undefined)}
				onfocusin={() => (active = n.id)}
				onfocusout={() => (active = undefined)}
			>
				<FlowNode id={n.id} signer={signers.includes(n.id)} dim={!near(n.id)} />
			</div>
		{/each}
	</div>
</div>

<style>
	/* A line draws from its start to its arrow; its label shows once it has. Reduced motion: app.css cuts the durations,
	   and the delays are 0 then (still()). */
	.draw {
		stroke-dasharray: 1;
		stroke-dashoffset: 1;
		animation: draw linear both;
	}
	/* Hidden until its turn, so its arrow doesn't stand there before its line. */
	@keyframes draw {
		0% {
			opacity: 0;
		}
		1% {
			opacity: 1;
		}
		100% {
			stroke-dashoffset: 0;
		}
	}
	.label {
		animation: show 120ms ease-out both;
	}
	@keyframes show {
		from {
			opacity: 0;
		}
	}
</style>
