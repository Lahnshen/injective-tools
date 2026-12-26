import adapter from '@sveltejs/adapter-static'
import { sveltekit } from '@sveltejs/kit/vite'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type UserConfig } from 'vite'

// Several dev servers run at once in this project (one per agent, started with --bypass-lock). A shared dependency
// cache gets re-optimized under the others' feet, and pages then load two copies of Svelte's runtime
// (invalid_bundler_config). So each port gets its own cache.
const portArg = process.argv.indexOf('--port')
const cacheDir = portArg > 0 ? `node_modules/.vite-${process.argv[portArg + 1]}` : undefined

// Chunking of the browser build. Rolldown's automatic split makes one chunk per set of routes that shares a module: with
// 20 route nodes that was ~125 files, 55–79 of them loaded by each page (27 of those were single icons of ~300 bytes).
// Two groups merge the small ones:
//   shell  what the root layout imports, directly or not (every page loads it anyway, so merging it costs no bytes),
//          plus all the icons in src/lib/icons (a few KB in all).
//   pages  ui-sdk and the app's own src/lib code that 2+ routes share, by the set of routes using it (entriesAware),
//          sets under 20 KB merged into their nearest neighbour.
// Both take only "light" modules: src/lib code and UI libraries that reach no other library. A group pulls in its
// modules' dependencies, so one sdk-ts import would put sdk-ts in the chunk, and on every page that loads it. (The module
// graph also lists everything a library's index re-exports, tree-shaken or not.) Vite's preload helper (used by every
// dynamic import()) and Rolldown's runtime are pinned to their own chunks first: SvelteKit's start entry imports the
// helper, and must not pull a big chunk in before it initialises.
// Everything else keeps the automatic split: SvelteKit's runtime (its start entry must load the client separately), the
// bridge's code (one big chunk for its own pages) and the heavy libraries (sdk-ts and its protobufs, viem,
// lightweight-charts…), so a page loads those only if it imports them.
type ModuleGraph = { getModuleInfo(id: string): { importedIds: readonly string[] } | null }

const LAYOUT = fileURLToPath(new URL('src/routes/+layout.svelte', import.meta.url))
const PINNED = /^\0(vite[\\/]preload-helper|rolldown[\\/]runtime)\.js$/
const KIT = /[\\/]node_modules[\\/]@sveltejs[\\/]kit[\\/]|[\\/]\.svelte-kit[\\/]|^\0/
const ICONS = /[\\/]src[\\/]lib[\\/]icons[\\/]/
const UI = /[\\/]node_modules[\\/](svelte|esm-env|clsx|cn|tailwind-merge|tailwind-variants|@ui-sdk[\\/][^\\/]+)[\\/]/
const OWN = /[\\/]src[\\/]lib[\\/]/
const HUB = /[\\/]src[\\/]lib[\\/](?!bridge[\\/]|assets[\\/])/
// Small libraries that shared code may bring along.
const LIGHT = /[\\/]node_modules[\\/]@injectivelabs[\\/](networks|ts-types)[\\/]/

// Caches for one build (the config is loaded once per `vite build`).
let shell: Set<string> | undefined
const light = new Map<string, boolean>()

/** The root layout's static imports, all the way down (SvelteKit's runtime left out). */
function inShell(id: string, graph: ModuleGraph): boolean {
	if (!shell) {
		shell = new Set()
		const stack = [...(graph.getModuleInfo(LAYOUT)?.importedIds ?? [])]
		for (let next; (next = stack.pop()) !== undefined; )
			if (!KIT.test(next) && !shell.has(next)) shell.add(next), stack.push(...(graph.getModuleInfo(next)?.importedIds ?? []))
	}
	return shell.has(id)
}

/** Whether a module and everything it imports statically are src/lib code, UI libraries or LIGHT libraries. */
function isLight(id: string, graph: ModuleGraph): boolean {
	const known = light.get(id)
	if (known !== undefined) return known
	if (PINNED.test(id)) return true
	if (!OWN.test(id) && !UI.test(id) && !LIGHT.test(id)) return false
	light.set(id, true) // an import cycle back to this module doesn't change the answer
	const result = (graph.getModuleInfo(id)?.importedIds ?? []).every((dep) => isLight(dep, graph))
	light.set(id, result)
	return result
}

const codeSplitting = {
	groups: [
		{ debugName: 'pinned', name: (id: string) => PINNED.exec(id)?.[1] ?? null, priority: 3 },
		{
			debugName: 'shell',
			name: (id: string, graph: ModuleGraph) => (ICONS.test(id) || (inShell(id, graph) && isLight(id, graph)) ? 'shell' : null),
			priority: 2
		},
		{
			debugName: 'pages',
			name: (id: string, graph: ModuleGraph) => ((UI.test(id) || HUB.test(id)) && isLight(id, graph) ? 'pages' : null),
			minShareCount: 2,
			entriesAware: true,
			entriesAwareMergeThreshold: 20 * 1024,
			priority: 1
		}
	]
}

const config: UserConfig = {
	cacheDir,
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			// A single-page app: every route renders in the browser (see src/routes/+layout.ts), and the API serves index.html for unknown paths.
			adapter: adapter({ fallback: 'index.html', precompress: true }),
			// $lib everywhere (the bridge's code uses it too).
			alias: { $lib: 'src/lib' }
		})
	],
	environments: {
		// Only the browser build: the server build of an SPA is just the fallback page. The licences of the libraries in it, which
		// ask to be passed on with them, go into a file of their own: the terms page links to it.
		client: { build: { rolldownOptions: { output: { codeSplitting } }, license: { fileName: 'licenses.txt' } } }
	},
	server: {
		port: 5173,
		// The Hono API (apps/api) in development (8787 is taken on this machine). API_PORT points a dev server at another API instance.
		proxy: { '/api': { target: `http://localhost:${process.env.API_PORT || 8790}`, changeOrigin: true } }
	}
}

// Tools that load this config with command 'build' only to read it, never to build: `svelte-kit sync` and svelte-check
// (as `vite.resolveConfig(…, 'build')` in development mode, where .env.development.local holds the dev key on purpose),
// and the editor's Svelte language server. Matched on the script they run (process.argv[1]), e.g.
// …/node_modules/.bin/svelte-check or …/node_modules/.bin/svelte-kit for `bun run check`.
const CONFIG_READERS = /[\\/](svelte-check|svelte-kit)(\.js)?$|[\\/]svelte-language-server[\\/]bin[\\/]server\.js$/
const readsConfigOnly = CONFIG_READERS.test(process.argv[1] ?? '')
const HERE = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ command, mode }) => {
	// The dev key (src/lib/wallet/dev.ts) is for `vite dev` only. Any build that can see it (from the shell or an .env file
	// of its mode: `vite build --mode development` reads .env.development.local) could put it in the bundle and ship it to
	// every visitor, so every build refuses before it writes anything. Env files are looked up where vite does (the
	// root, i.e. the cwd) and next to this config.
	const seesDevKey = () =>
		process.env.VITE_DEV_PRIVATE_KEY?.trim() || [process.cwd(), HERE].some((dir) => loadEnv(mode, dir, 'VITE_').VITE_DEV_PRIVATE_KEY?.trim())
	if (command === 'build' && !readsConfigOnly && seesDevKey())
		throw new Error('VITE_DEV_PRIVATE_KEY is visible to this build. It belongs in .env.development.local and only `vite dev` may read it: build in production mode (`bun run build`) with the variable unset.')
	return config
})
