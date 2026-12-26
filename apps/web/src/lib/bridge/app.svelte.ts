import { goto } from '$app/navigation'
import { page } from '$app/state'
import { getConfig, INJECTIVE, type Chain, type Config, type EvmChain } from './api'
import { restoreCosmos } from './cosmos-wallet.svelte'
import { safeHttps } from './safe-url'
import { trackRecent } from './transfers.svelte'

type View = 'bridge' | 'onboard' | 'swap' | 'track'

// Each view is a page of the app (the onboard view is Consolidate, named after Lahn Bridge's API). Other apps can deep
// link to a lookup: /bridge/track?q=<address or tx hash>.
const PATHS: Record<View, string> = { bridge: '/bridge', onboard: '/consolidate', swap: '/bridge/get-inj', track: '/bridge/track' }
const viewAt = (path: string) => (Object.keys(PATHS) as View[]).find((view) => PATHS[view] === path.replace(/\/+$/, ''))

class App {
  config = $state<Config>()
  chains = $state<Chain[]>([]) // every chain the bridges reach: CCTP's first (Injective first), then by how many bridges reach them
  error = $state('')
  open = $state<string>() // key of the recent transfer shown instead of the bridge form (see recentKey)
  bridgeQuery = $state('') // the bridge form's route, kept in its URL so it can be shared (see setBridgeQuery)
  // The view on screen follows the page (undefined away from the Bridge and Consolidate pages). Every view stays mounted
  // while its page is open (see BridgeShell.svelte), so components check it to know whether they're shown.
  get view() {
    return viewAt(page.url.pathname)
  }
}
export const app = new App()

// The lookup a link to Track asks for (its ?q=).
export const linkedQuery = () => (app.view === 'track' ? (page.url.searchParams.get('q')?.trim() ?? '') : '')

// Changes the address bar without navigating. SvelteKit's entry (history.state) is kept, so back and forward still work;
// page.url keeps the path the page was opened at, which is all app.view reads.
export const replaceUrl = (url: string) => history.replaceState(history.state, '', url)

export const chainOf = (domain?: number) => (domain === undefined ? undefined : app.chains.find((chain) => chain.domain === domain))
// By id, as in links (/bridge?from=arbitrum&to=injective) and the logo files. Injective's Cosmos side has its own, for
// the transfers that start or end there (see listedChain).
export function chainById(id?: string | null): Chain | undefined {
  const key = id?.toLowerCase()
  if (!key) return
  return app.chains.find((chain) => chain.id === key) ?? app.chains.flatMap((c) => (c.kind === 'evm' && c.cosmos?.id === key ? [c.cosmos] : []))[0]
}
// The chain the picker lists: a Cosmos side's chain for the side itself (old links to injective-cosmos).
export const listedChain = (chain?: Chain) => (chain && app.chains.find((c) => c.kind === 'evm' && c.cosmos?.id === chain.id)) ?? chain
// A transfer's chain: by id, or by CCTP domain for transfers saved before chains had ids.
export const chainFor = (id?: string, domain?: number) => chainById(id) ?? chainOf(domain)
export const injective = () => chainOf(INJECTIVE) as EvmChain & { domain: number; usdc: `0x${string}` }
// Injective, EVM or Cosmos side. The app bridges to and from Injective only, so one side of a route is always this.
export const isInjective = (chain?: Chain) => !!chain && listedChain(chain)?.domain === INJECTIVE
// The explorer template comes from the bridge API: only an https link comes out of it.
export const txLink = (chain: Chain | undefined, hash?: string) => safeHttps(chain?.explorer && hash ? chain.explorer.replace('{tx}', hash) : undefined)

// The bridge form's route as a query string, '' to leave it out. Kept in the address bar while the form is on screen.
export function setBridgeQuery(query: string) {
  app.bridgeQuery = query
  const url = PATHS.bridge + query
  if (app.view === 'bridge' && location.pathname + location.search !== url) replaceUrl(url)
}

// Once, when the first Bridge or Consolidate page opens (and again from Try again after a failure).
let loading = false
export async function loadConfig() {
  if (app.config || loading) return
  loading = true
  app.error = ''
  try {
    const config = await getConfig()
    app.chains = config.networks as Chain[]
    app.config = config
    void trackRecent(config.autoRedeem)
    restoreCosmos(app.chains.flatMap((c) => (c.kind === 'evm' && c.cosmos ? [c, c.cosmos] : [c])))
  } catch (err) {
    app.error = (err as Error).message
  } finally {
    loading = false
  }
}

// A view's address: the bridge form's keeps its route, and Track the lookup on screen (?q=) until another replaces it.
const pathOf = (view: View) =>
  view === 'bridge' ? PATHS.bridge + app.bridgeQuery : view === 'track' && app.view === 'track' ? PATHS.track + location.search : PATHS[view]

// open: a recent transfer to show in place of the bridge form. replace: no new history entry.
export function navigate(view: View, open?: string, replace = false) {
  app.open = open
  const url = pathOf(view)
  if (url !== location.pathname + location.search) void goto(url, { replace })
  scrollTo({ top: 0 })
}
