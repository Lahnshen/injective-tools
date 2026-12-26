# Injective Tools — guide for every agent working here

One web app for everything on Injective **mainnet**: swap (Helix orderbook + Choice AMM + launchpad curves), spot & perps
trading, TrueCurrent RFQ, meme coins (sprout.fun, Runup), staking + liquid staking, lending (Hydro), Community BuyBack,
bridge + consolidate (from Lahn Bridge), an explorer with analytics, governance in plain words, tools (multisend, approvals and grants,
token creation, holder lists, balance checks, moving a wallet, conversions), and a portfolio of everything (NFTs included: transfer here, buy
and sell on Talis via links; the app has no NFT pages and never lists NFTs).

The architect owns every design decision. Executors implement their brief exactly. If the brief is impossible or wrong,
do not invent a different design: finish what you can, and report the conflict clearly in your final message.

## Layout

```
apps/web   SvelteKit 3 (Svelte 5 runes, TS strict), adapter-static SPA (ssr = false), Tailwind v4, ui-sdk
apps/api   Hono 5 on Bun: aggregation, caching, third-party protocol APIs. Mounted at /api.
docs/research/*.md   verified protocol facts (addresses, messages, endpoints). Read the one for your feature. Not in git: only on
           the maker's machine.
deploy/    puts the committed code on a server (README, "On a server"). Only the architect runs it.
.github/   every push to main goes live by itself (README, "From GitHub"). Only the architect pushes, when the user asks.
```

Run (pick the port your brief gives you; other agents run servers at the same time):

```sh
cd apps/web && API_PORT=<api port> bun run dev --port <port> --bypass-lock   # /api proxies to localhost:$API_PORT (default 8790);
                                                   # --bypass-lock: Vite 8 refuses a second dev server in one project without it
cd apps/api && PORT=<port> bun src/index.ts
cd apps/web && bun run check                       # svelte-check: must have 0 errors in files you own
cd apps/web && bun run test                        # the unit tests (*.test.ts next to the code), each file on its own
cd apps/web && bun run build                       # must pass
cd apps/api && bunx tsc --noEmit                   # must pass
```

Each dev server keeps its Vite cache in `node_modules/.vite-<port>` (vite.config.ts), so servers on different ports don't
overwrite each other's prebundled deps. Stop only the servers you started (by their PID, never by port or `pkill`):
other agents' servers are running on the other ports.

The official LCD allows about 1,200 requests a minute per IP, shared by every agent on this machine. `apps/api`'s
`lcd`/`getJson` pace LCD calls and retry 429/502/503/504; in your own scripts, keep LCD loops small and sequential.

## Rules

- **Own only your files.** Your brief lists the files and directories you own. Do not edit anything else. If you need a
  change in a shared file, say so in your final message (what and why) instead of editing it.
- **No new dependencies** unless your brief allows it. Available in apps/web: `@injectivelabs/sdk-ts` `networks` `utils`
  `exceptions` (1.21.7), `viem`, `@ui-sdk/svelte` + `@ui-sdk/core`, `lightweight-charts`, `tailwind-variants`, `cn` (merges
  classes; import it from `$lib/utils`). In apps/api: `hono`, `viem`.
- **Mainnet only.** Chain reads go to the official endpoints (`$lib/injective/config.ts` / `apps/api/src/config.ts`).
  A protocol's own API (Choice, Talis, sprout.fun, TrueCurrent…) is fine for that protocol's data, called from apps/api. So is
  DefiLlama, for what the chain doesn't keep: past token prices, TVL, stablecoin supply.
  The one exception to mainnet is Multisend's "Try on testnet" (`features/multisend/network.svelte.ts`).
- **Blockscout is optional**: it was down for most of December 2026, then came back with an empty index and answered "no
  tokens" for full wallets. It may add to a page (a contract's name and source), no page may need it, and it counts only while
  it says it has read the whole chain (`hasWholeChain()` in the API; `blockscout()` in `features/explorer/evm.ts` checks by
  itself). The same goes for every source that isn't the chain's own: say what still works without it, and ask how you would
  notice that its answer is short.
- **Never** print, log, store or commit private keys or mnemonics. Do not git commit; the architect commits.
- Every transaction goes through `broadcast()` / `sendEvmTx()` in `$lib/injective/tx.ts`, and every off-chain signature
  (personal_sign, signArbitrary) through `$lib/wallet/sign.ts`. Never sign any other way. Two exceptions: the bridge signs
  its routes' steps itself, once `$lib/bridge/steps-check.ts` has checked them; RFQ's session key signs its own trades
  (`features/rfq/session.ts`).
- Never have a wallet sign what a protocol's API answered as it came: check who is paid, how much, and on which contract
  (`features/swap/choice-vet.ts`, `$lib/bridge/steps-check.ts`).
- A transaction that was sent and isn't confirmed may still go through. Don't call it failed and don't send it again:
  `TxUnconfirmed`, `injective/settle.ts`.
- Every request has a time limit and says so when it runs out. `rpc.ts` and `$lib/api.ts` have one; give any other fetch a
  `deadline(ms)`, and wrap a gRPC call in `withTimeout()`.
- Keep sdk-ts off the critical path: read the chain with `$lib/injective/rpc.ts` where you can, and put sdk-ts message
  builders in a `*-msgs.ts` module that the action loads with `await import(...)` (see `features/stake`).
- Amounts: integers in base units (`bigint` or decimal strings) everywhere; convert only for display/input with
  `toHuman` / `toBase` / `fmt*` from `$lib/format.ts`. Never use JS floats for amounts that go on chain. A token nobody
  lists has 0 decimals: its amounts stay in base units rather than wrong by 10^18.
- Unit tests for what decides about money or signatures (`*.test.ts` next to the code; copy the first line of another one).
- Keep code plain and readable: small modules, comments that say why, no dead code, no `any` unless unavoidable.

## Shared code (import it; don't write it again)

| File | Exports |
| - | - |
| `$lib/injective/config.ts` | `CHAIN_ID`, `EVM_CHAIN_ID`, `ENDPOINTS` (lcd, grpc, indexer, tm, evmRpc), `INJ_DENOM`, `USDC_DENOM`; `txUrl`, `accountUrl` (the app's own explorer: what every link to a transaction or an address opens), `evmAddressUrl` (Blockscout), `PERMIT2` (the contract Choice takes ERC-20s through); `MAINNET`, `TESTNET` (type `Net`: chain id, lcd, grpc, txUrl) |
| `$lib/injective/tx.ts` | `broadcast(msgs, {memo, net, timeoutBlocks, onsigned})` (simulates, signs, broadcasts, waits; refreshes balances; follows a transaction nobody has confirmed for five minutes, then throws `TxUnconfirmed`), `estimateFee(msgs, {memo, net})` (simulates only: `{used, gas, fee}`), `TooMuchGas` (more than one transaction may hold: 75M gas), `sendEvmTx({to,data,value,gas})` (waits for the receipt, throws on revert; refreshes balances), `canSendEvm()`, `UserRejected`, `ChainError`, `TxResult`, `readableTxError(raw)`, `INJECTIVE_EVM` |
| `$lib/injective/failure.ts` | `toastFailure(what, err, id?)`: how a page that doesn't use `TxButton` says a transaction didn't go through |
| `$lib/injective/settle.ts` | `fateOf({txHash, timeoutHeight}, node, forMs)`: what became of a signed transaction, in a block or `'never'` |
| `$lib/injective/rpc.ts` | `lcd<T>(path, init?, node?)`, `wasmQuery<T>(contract, msg)`, `evmCall(to, data)`, `EvmRevert`: plain fetch, no sdk-ts; tried again when the node is busy or hangs |
| `$lib/injective/clients.ts` | sdk-ts clients: `chainExchangeV2`; `indexerSpot` `indexerDerivatives` `indexerAccount`; `restAuth` `restTendermint` `txRest` (loads sdk-ts: prefer `rpc.ts` for reads) |
| `$lib/injective/gas.ts` | `GAS_RESERVE` (0.01 INJ), `GAS_NOTE`, `spendable(denom, balance)` |
| `$lib/wallet/wallet.svelte.ts` | `wallet` state (`kind`, `injectiveAddress`, `evmAddress`, …), `connected()`, `openWalletPicker()`, `connect()`, `disconnect()`, `walletMessage(err)`, `devKeyEnabled` |
| `$lib/wallet/sign.ts` | `signEvmMessage(text)`, `signCosmosArbitrary(text)` |
| `$lib/tokens/types.ts` | `Token`, `TokenKind`, `Balance` (same shape as the API's) |
| `$lib/tokens/tokens.svelte.ts` | `tokens` (list, byDenom, prices; `listed`: the listed ones and their prices are in, `loaded`: all of them, a moment later), `loadTokens()`, `resolveTokens(denoms)`, `tokenOf(denom)`, `usdValue(denom, raw)` |
| `$lib/tokens/day.svelte.ts` | `dayChange(denom)`, the one 24 h change every page shows (`keepDays(() => denoms)` or `wantDay(denom)` asks for it), `dayPrice(denom)`, `dayLine(denom)` (the day's prices, for a `Spark`) |
| `$lib/tokens/copycat.ts` | `copycat(token)`: not listed, but named like a listed token. Mark it wherever people go by the symbol |
| `$lib/stores/balances.svelte.ts` | `balances` (`partial`: only the bank's are in, the CW20s and ERC-20s come a second later), `knownBalance(denom)` (undefined while it isn't known: what forms use), `balanceOf(denom)` (0 then), `refreshBalances()` |
| `$lib/stores/toasts.svelte.ts` | `toast()`, `updateToast()`, `dismiss()` |
| `$lib/format.ts` | `toHuman`, `toBase`, `ungroup` ("1,234.5" → "1234.5"), `fmtAmount`, `fmtSmall` (dust: 2 significant digits below 0.01), `fmtBrief` ("951.53M": a column of one token's amounts, or little room; the exact amount in a `title`), `fmtShare` (a share of a whole: never "0%" or "100%" for almost), `fmtRaw`, `fmtUsd`, `fmtPrice`, `fmtQuote` (a column of amounts in a market's quote token), `fmtPct`, `short` |
| `$lib/dates.ts` | `fmtDay`, `fmtDayTime`, `fmtClock` ("19:37:43", for what happened just now), `fmtExactTime` (for a `title`), `fmtAge` ("5h"), `fmtLeft` ("2d 4h") |
| `$lib/amount-field.ts` | `typedAmount(event, decimals, before)`: the `oninput` of an amount field that isn't an `AmountInput` |
| `$lib/poll.ts`, `$lib/deadline.ts` | `poll(load, ms)` (while the tab is visible), `afterTx(load)` (what a transaction changed: now, then twice more, since a node can lag), `withTimeout(promise, ms)`; `deadline(ms, signal?)` for a fetch, `timedOut(err)` |
| `$lib/api.ts` | `apiGet<T>(path, init?, timeoutMs?)`, `apiPost<T>(path, body)` for the app's API (`/api/...`), `ApiError` |
| `$lib/features/portfolio/address.ts` | `parseRecipient(text)` (to send to: refuses a wrong 0x checksum), `parseAccount(text)` (to look up); `components/RecipientField.svelte` is the field for one |
| `$lib/features/wrap/winj.ts` | `WINJ_ADDRESS`, `WINJ_DENOM`, `wrapTx(amount)`, `unwrapTx(amount)`, `isWrapPair(a, b)` |
| `$lib/resource.svelte.ts` | `resource(key, load, {every})`: what a component reads from a server, again and again: `value`, `error`, `loading`, `refresh()`. Keeps each key's last value, so a page opened again shows it at once. Use it for every new read. `settled(r)`, for a source that may have nothing: undefined while it may still answer, null when it has none or failed |
| `$lib/page-bar.svelte.ts`, `$lib/motion.ts` | `wide` (from `md` up: the page's title is in the bar); `ms(150)` (a Svelte transition's duration, 0 for who asked for less motion), `still()` |
| `$lib/components/*` | The UI kit, below (each file's header says what it's for and lists its props) |

The UI kit (`/dev/ui` and `/dev/charts` show it, in development: look there before you write any markup):

- Page: `PageHeader` (the page's name and controls, in the bar at the top of the window; `subtitle` may be a snippet), `Section` (the box of a
  table or a list; `count`, `info`, `header`, `actions`, `stack` for a search that goes under the title or the tabs on a phone), `Card` (the same box with padding), `Widget` (the box of a form made of
  tiles; `header` and `actions` are its title bar, like a Section's), `Stats` (a page's figures: one box, a `Stat` in each cell; `beside`: what stands
  beside the figure), `BigStat` (the two or three figures a page is about, at its top, with their buttons), `SegmentedTabs` (`text`, `sm`, `md`).
- Forms: `AmountInput` (`stale`: the last quote, while the next one comes), `TokenSelect` (`field`: a text field's box), `FlipSeam` (between
  two tiles, turns the pair round), `SideSwitch` (Buy or Sell, Long or Short),
  `SearchField` (`sm`, `md`, `lg`), `Check` (a checkbox with its label), `SlippageSetting`, `TxButton`, `Modal`, `ui/button`
  (`Button`: default, outline, secondary, ghost, row, long, short, destructive, link).
- What's shown: `Figure` (a number, its unit smaller), `Rolling` (a number whose digits roll when it changes; `Stat live` and
  `Figure roll` use it), `Change` (`tinted` beside a big figure, plain `text-xs` beside a `Stat`'s), `Badge` (a tag), `Meter` (a share, or how something divides),
  `Steps` (one thing after the other), `IconTile`, `TokenIcon`, `Address`, `InfoTip`, `Notice` (a callout: info, warning, destructive; `action`: its one
  button).
- Charts (`components/charts/`): `ChartCard` (a figure, its change, its chart, its ranges), `TimeChart` (area, line, bars), `Spark` (a line
  in a cell), `Donut`, `BarList` (a ranking), `LiveBars` (something arriving); `Chart` (candles).
- States: `Skeleton`, `ui/spinner` (`Spinner`), `EmptyState` (`icon`), `ConnectPrompt`, `LoadError` ("Couldn’t load your
  orders." and Retry), `More` ("Show more", "Show all 24").
- Utilities in `app.css`: `surface`, `tile`, `raised`, `overlay` (the four layers), `field` (every text field), `rows` (a form's
  details), `tooltip`, `num`, `skeleton`, `fade-x` (a strip that scrolls sideways); motion: `appear`, `rise`, `settle`, `arrive`, `steady`, `flash-up`,
  `flash-down`, `live`.

API side: `apps/api/src/lib/http.ts` (`getJson`, `postJson`, `lcd`, `wasmQuery`, `evmRpc`, `UpstreamError`),
`lib/cache.ts` (`cached(key, ttlMs, load)`, `firstIn(ms, key)`: not again for so long), `lib/limiter.ts` (`limiter(max)`: so many tasks at once), `lib/address.ts` (`parseAccount`, `isAccountAddress`, `isContractAddress`),
`lib/text.ts` (`text(value, max)`: what others wrote, cleaned and cut), `lib/blockscout.ts` (`hasWholeChain()`: whether its lists can be believed),
`lib/evm-holdings.ts` (`orOnChain`: Blockscout then, else balances read on chain), `lib/log.ts` (in production the log has no addresses: use `console` as usual), `lib/history` (`getHistory`: past token prices), `lib/stats` (the network's figures), `types.ts`. Each feature has its own router file
`apps/api/src/routes/<feature>.ts`, mounted in `src/index.ts` at `/api/<feature>`, where its rate limit is too.

Where the thinking is (read the file's header before you change what it decides):

| What | Where |
| - | - |
| What a transaction did, in words | `features/explorer/describe/` (`registry.ts` picks the describer of a message; `permit2.ts` and `evm-trades.ts` for EVM), drawn by `TxSentence` in lists, `MessageRow` on a transaction's and a proposal's page |
| Who paid whom in a transaction | `features/explorer/flow.ts` (moves → each address's change, and the graph `tx/FlowGraph.svelte` draws: money runs left to right, no line passes behind a box) |
| What a proposal does, in plain words | `features/governance/plain/`: `plain.ts` (one decoder per kind of message), `say.ts` (tense: would, did), `layout.ts` (the same change to many markets is said once). Its fixtures are real proposals |
| Where a perps order goes | `features/perps/route.ts` (TrueCurrent's makers or the orderbook), `features/rfq/` (quotes, the one-click session), `features/trade/triggers.ts` (take profit, stop loss) |
| The best way to swap | `features/swap/quotes.ts` (`holds`: the price still stands when it's signed), `choice-vet.ts` (what Choice's API asks to sign) |
| How a payout is split into transactions | `features/multisend/plan.ts`; lists from Token holders and Balance checker arrive through `handoff.ts` |
| What an approval or a grant risks | `features/approvals/risk.ts`, `exposure.ts` |
| Which NFTs an address holds | `apps/api/src/lib/nfts/owners.ts` (its own index of every listed token's owner, since the collections can't list them; each answer is confirmed on chain), `meta-store.ts` (names and pictures, kept once read: their hosts are slow) |
| How several things are sent one after the other | `features/move-wallet/mover.svelte.ts` (all checked first, what's refused is named and left out, nothing twice): Move wallet, and several NFTs (`features/nfts/SendNfts.svelte`, one transaction per collection) |
| Stake that earns nothing | `features/stake/math.ts` (`idleStake`: validators that are jailed, left the active set or keep it all; `mainValidator`: where new stake goes), moved in one transaction by `MoveIdleModal`. A projection is made with what the stake that pays earns (`projection.ts`) |
| A Runup coin's trades, chart and holders | `apps/api/src/lib/memes/log-index.ts` (an index of contracts' logs that we keep: new blocks first, then back to the start, then the stretches the node couldn't read), `runup-trades.ts`, `runup-holders.ts` (who can hold some, then their balances; `missing` is the part of the supply nobody was found for) |
| Who holds a token | `apps/api/src/lib/tokens/holders.ts` for the explorer (the bank's list, a CW20's state, or Runup's index), `features/holders/read.ts` for the Token holders tool, page after page |
| What an EVM contract was used for | `features/explorer/address/contract-txs.ts` (its logs and the node's index of calls), `features/explorer/signatures.ts` (the names of functions and events, by our API from Sourcify's database) |
| What everybody agrees to before they use the app | `features/terms/`: `TermsText.svelte` (the text; it states facts too: nobody's tokens pass through us, no fees), `accepted.ts` (a new `VERSION` asks everybody again). The root layout asks, on every page but `/terms` and `/privacy` |
| What happens with data about people | `features/terms/PrivacyText.svelte`. Every sentence is a fact about the code: whoever makes the app or the API store, log or keep something longer, or ask a new service about an address, changes it there too. Say so in your final message |
| What the bridge can do and the app doesn't offer | `lib/bridge/offers.ts` (Get INJ: the USDC would go through the server's wallet) |
| Money that lies in trading accounts | `features/trade/accounts.ts`: no position and no order holds it, so it's a box of its own, never under Perps |

## Look and feel

Light, sharp and fast: thin lines instead of fills, corners all but square, small type set tight, a lot on the page and nothing heavy.
Things move, quickly, when something happened. The theme is in `apps/web/src/app.css`.

**The window**

- The app's name (JetBrains Mono, beside the mark) has a line under it that runs on across the page: the bar with the page's title on the
  left and its controls on the right (`PageHeader`, 44px). Nothing repeats the title under it. A page that fills the window (Perps) has its own bar at
  the same height. On a phone the title is a line above the page.
- The title is short ("Swap", "Governance / Proposal #729"). A long name (a proposal's title) is an `<h2 class="text-[17px] leading-6 font-medium">` on the page.
- A form is narrow (`max-w-[27rem] mx-auto`; multisend and proposals `max-w-2xl`), a data page `max-w-7xl mx-auto`.

**Layers**

- Page → `surface` (a box, drawn by its hairline) → `tile` (set in a box or a dialog) → `raised` (a control that stands out: the chosen
  tab, the token in an amount). `overlay` floats over the page. Never a box in a box: what's set apart inside one is a `tile`, or has a
  `border-t` above it. A big area of `tile` looks heavy: prefer a hairline.
- Greys only, plus colour that means something: `long`/`short` (gains and losses, sides), `success`, `warning`,
  `destructive`. `chart-1`…`chart-7` in charts and their legends, nowhere else. No accent colour. Only tokens, never raw hex. No
  gradients (an area chart's fade apart), glows, shadows on what doesn't float, or background pictures.
- Corners: 3px on a box, a dialog or a menu (`rounded-lg`; `surface` and `overlay` have it), 2px on everything in it (`rounded-md`,
  `rounded-sm`). Round only what is a circle: logos, dots, step numbers, a slider's thumb. No pills. Pictures (NFTs, meme coins) are square too.

**Layout**

- Everything on a page is in a box, except the loose line under a bar. A table or a list goes in a `Section`, a panel in a `Card`, a form of
  amounts in a `Widget`, a page's figures in `Stats`, a chart in a `ChartCard`.
- `gap-3` between boxes; 4px inside a `Widget`. A page that fills the window (Perps) has no gaps: hairlines divide its panels.
- Text in a box starts 12px in (`px-3`): title bars, cells, tiles, details; in a dialog 16px (`px-4`). Lines, bands and row hovers run from edge to edge of the box.
- `Section` and `Card` draw the line under their title bar: what's inside never starts with a line of its own.
- What stands beside something else goes by its own width: container queries (`@container`, `@max-[30rem]:hidden`), not the
  window's. `Stats` does, and never leaves one cell alone on a row.
- What a page shows is chosen in its bar (`PageHeader` actions, `SegmentedTabs size="sm"`); what a table shows, in the box's title bar
  (`Section` header, `size="text"`). Not more than two switchers on a page; a filter with more than four choices is a Select.
- The main thing first and biggest, what explains it beside or under it. Look at the page and squint: one thing stands out.

**Spacing**

`bun tours.mjs <dir> d --space <page>` in `.research/tools` (where it's there: it isn't in git) measures all of this on a page and lists what's off.

- Margins of a page: 16px on every side, 12px on a phone. The bar's title and loose text on the page start where the boxes do.
- What's seen counts, not the line's box: a line of small text has 4px of air of its own above and below. So a block that starts or ends with text has
  `pt-2.5`/`pb-2.5`, one that starts with a box, a bar or a picture `pt-3`. A line box fits its text (`leading-4` at 12 and 13px, `leading-5` for a 17px figure);
  no fixed height around text.
- What stands on one line stands on one baseline: `items-baseline` for a figure and its change, a title and its subtitle, a label and its value; an icon or
  a `Meter` among them gets `self-center`. A smaller unit inside a line gets `leading-none`: otherwise the line grows by a pixel, and what's under it is lower than beside it.
- Boxes stand on the same columns (a big one and a small one: two thirds and one), so their sides line up from row to row; neighbours are equally tall, their
  title bars too: one line each, so what there's no room for goes (`@max-[40rem]:hidden`), it doesn't wrap.
- What ends a row ends on the box's 12px line: `-mr-2` for a text button (`xs`), `-mr-1.5` for a 28px icon button, `-mr-[3px]` for a 20px copy button.
- A row of figures has a line under every one of them or under none: what only one says stands beside it (`beside`). No line is kept free for what's said only
  sometimes. A figure is never cut off with "…".
- A line inside a `Card` or a tile runs from edge to edge (`-mx-3 border-t px-3`). The rows above a `More` have an element of their own, so the last one has no line.
- In a `Widget` all text starts where the tiles' text does: a note between the tiles and the button `px-3 py-1`, one under the button `px-3 pt-1.5 pb-1`, details
  `px-3 py-2`. The same in a dialog with tiles. An amount's tile is 100px high (`h-25`), one for text (a recipient, a memo) 70px.
- A long form in one box: each group has a title bar (36px, a hairline under it), its fields `px-3 pt-2.5 pb-3`.
- A `BarList` runs from edge to edge, its text 12px in; its rows grow to fill a taller box. What only shows on hover leaves no hole while it doesn't.
- What stands in for something that loads has its size and its parts: a title bar, a figure, a drawing.
- On a phone a dialog and a toast are as wide as the page's boxes, and a full-width button is as far from its box's foot as from its sides.
- A list that scrolls in a dialog shows half a row at its end: there's more.

**Type**

- Allo at 13px for all text; JetBrains Mono for the app's name, hashes, addresses, code and raw data. Weight 400; 500 for a title and what a
  row is about; never more. A box's title is 13px medium, labels and column headers `text-xs text-muted-foreground`. No uppercase, no wide
  letter-spacing.
- A figure's sign and unit are smaller and muted (`Figure`; `Stat` does it). A `Stat` is 17px, an amount being typed 24px; one figure on a page
  may be bigger (30px), where it's the point. Figures are weight 400: size sets them apart, not weight.

**Sizes**

- Buttons: a form's one main button 36px (`size="lg"`), others 32px, in bars and rows 28px (`sm`) or 24px (`xs`). Fields 32px, in a bar 28px.
  A box's title bar 36px, tabs in it as tall. Rows: 36px, two lines 44–48px, an order book's 20px, a menu's 32px. The side menu's are equally tall in whole pixels, 28px or
  less where the window is short.

**Say less**

- No subtitle that repeats the title, no helper sentence unless it prevents a mistake. What needs explaining goes in an
  `InfoTip`; a rule is said once per page. At most one "·" in a line: use columns or a second line.
- No label for what's usual (Native, Active, 0 pending). A state is a `Badge`, only where it matters.
- A row with nothing to say isn't shown: no list of "–" under an empty form, no figures that are all zero, no empty box
  (unless it's what the page is about: then an `EmptyState`).
- One way to do each thing: no second button for what a row or the page's main button already does.
- An empty list is an `EmptyState`: an icon and four words or fewer. A disabled button says why in four words or fewer.
  Dust amounts via `fmtSmall`, the exact value in a `title`.

**A transaction in words** (the explorer, governance)

- One sentence, one weight. As a page's headline it has one colour too (`Parts headline`); in lists the words that only join ("on", "at", "to") are
  muted, so the facts stand out. A logo stands only before what moves: not before a price, a margin or a total, and none in details or tables.
- What nobody reads out (an order's hash, a client's own id) is an `id` part: short, whole on hover, copied by a click.
- Say it once: the headline has said what the only message does, so that one shows its details alone, and no row repeats who signed. Several messages
  are rows (number, sentence, type) that open.
- Many alike are a table (`Group.table`: a batch's orders, a payout, relayed prices), its sections named by what happened ("Placed 6", "Not placed 2",
  each with why).

**Motion**

- 80–120 ms for what's under the pointer, 150–250 ms for what comes, goes or moves, `ease-out`, `transform` and `opacity` only. Nothing waits for an
  animation: a click acts at once.
- A page's boxes rise in one after the other (the layout does it). A dialog or menu grows in from 98 %. The mark of a chosen tab or menu item glides.
- What updates while you look says so: digits roll (`Rolling`), a price flashes in its direction (`flash-up`/`flash-down`), a new row slides in at
  the top while the others move down (`animate:flip`, `in:fade`) and stays lit for a moment (`arrive`), a new bar grows in. A `live` dot stands beside what is
  live. A list holds still while the pointer is on it. Nothing moves that didn't change: a short live list has `steady`, or the browser scrolls the page
  along with its rows.
- A chart draws in once. Another range keeps the old one, faded, until the new one is there.
- All of it off with `prefers-reduced-motion` (`app.css` does CSS, `ms()` Svelte's transitions).
- Fast is part of the look: a page opened before shows its last data at once (`resource`), a form shows its last quote while the next one comes, big
  modules load when they're needed.

**Charts**

- One job each. A single series is `chart-1`, a price `long`/`short` by how it ended (`tone="change"`). Two or more have a legend; more than seven parts end
  in "Other". One value axis. Real data only; an estimate says so in its title or `InfoTip`.
- The figure a chart is about stands above it with its change (`ChartCard`), and follows the pointer.
- In a table, a `Spark` beside the 24 h change says more than another number.

**Forms**

- In a `Widget`: the amount tiles (`AmountInput`), what stops or warns (`Notice`, one at a time), the button, then the details
  (`<dl class="rows px-3 py-2">`). The last line in a tile: what it's worth on the left, the balance or the address on
  the right.
- One primary button per form, `size="lg"`, full width. Everything else is `outline`, `secondary` (on a tile), `ghost` or a
  text link.
- Every dialog is a `Modal`, never a native `<dialog>`: `data-autofocus` on its first field, its button full width at the
  end of its content, no Cancel. While it sends several transactions, only its close button closes it (`dismissible={false}`); what has to be answered first has none (`closable={false}`: the terms). Amounts and figures in it are tiles, `gap-3` between its parts. Rows of a list that spans
  the dialog start at `px-4`, like its title.
- Words: "Connect wallet" on a button, "Connect a wallet to see your orders" in a sentence; "Not enough INJ"; "Retry";
  leverage "5x"; Stake, Unstake and Move (to another validator), never delegate, undelegate, redelegate; "You sell" and
  "You receive" in a swap. A dash between numbers, never in a sentence.
- An `InfoTip` follows its label; in a right-aligned column header it comes first.

**Controls and icons**

- Icons carry meaning: the sidebar, row actions, copy, external links, what kind of thing a row is (`IconTile`), what an
  empty list would hold. None in headings, labels or buttons that already say it. A link that leaves the app ends with
  `arrow-right-up-line`. Remix Icon (https://remixicon.com), `$lib/icons/<name>.svelte`, at `size-4` (`size-3.5` in dense
  rows). To add one, put its Remix name in `apps/web/scripts/icons.ts` and run `bun run icons` in apps/web.
- Pictures only of real things (token logos, NFTs, meme coins). What has none gets an icon on the same muted shape, never
  a letter and never an empty shape: that looks like something that didn't load.
- Shares and progress get a `Meter` where the bar says it faster than the number: a goal, a tally, utilisation, health. Not
  for its own sake, and always with the number.

**Tables**

- Header `h-8 border-b text-xs font-normal text-muted-foreground` (its band is the theme's); rows `h-9` (two lines:
  `py-1.5`, `leading-4`) with `border-b`, none after the last; first and last cells `px-3`; token icons `size-5` or `size-6`;
  hover `hover:bg-foreground/[0.04]` only when the row does something. Numbers right-aligned, `tabular-nums`. What ends a
  list (`More`, a hidden-rows line) is on `bg-band`; so is a group's heading inside one (`h-8`).
- A table goes by its own width, not the window's (`@container`: the same table stands in a wide page and in a narrow panel), and never
  scrolls sideways. With less room it drops the column nobody needs, then gives every row a second, muted line (44px: a trade's
  size under its price). On a phone two or three columns are left and its action still works: the whole row opens it, or
  the button stays in view. A list of transactions gives the sentence the whole line there, with what changed under it.
- A long list shows its first rows, then `More` ("Show all 1,064"): nobody scrolls past a thousand rows to reach the button under them.
- One column, one way to write an amount: `fmtBrief` for all of it, not "5.07B" above "951,533,483.84".
- What a row does: `Button variant="row" size="xs"` (words that become a button when the row, class `group`, is hovered), or
  `size-7` ghost icon buttons with a tooltip in fixed slots (at most 3, the rest in a "More" menu).

**Always**

- Loading: `skeleton` rows the height of the real ones, `Spinner` in the button that's working. Nothing jumps when data
  arrives. When a source fails: one line that says so, with Retry (`LoadError`), in the box the data would be in; never an
  endless skeleton, never "0" for "unknown" (`knownBalance`, "–").
- Dates and times with `$lib/dates.ts`: 24-hour, the year only when it isn't this one, the exact time in a `title`.
- A link to a transaction or an address opens the app's own explorer (`txUrl`, `accountUrl`).
- Works at 360px wide without a sideways scroll of the page. Dark and light (`.dark` on `<html>`). Everything reachable by
  keyboard with a visible focus; icon buttons have an `aria-label`.

## ui-sdk

Before using ui-sdk, follow the ui-sdk skill if it's installed (`apps/web/.agents/skills/ui-sdk/SKILL.md`), and read
`apps/web/node_modules/@ui-sdk/svelte/docs/llms.txt`. To build a new component, also search
`apps/web/node_modules/@ui-sdk/svelte/docs/core.md` by heading, and read `rendering.md` next to it. Use ui-sdk for
interactive primitives (Dialog, Tabs, Select, Popover, Tooltip, Switch, Slider, SegmentedControl, Toast, Menu), styled
with Tailwind classes as described above.

Defaults of its own that show: a trigger has a 6px gap (`gap-0`), a radio group 8px, a Select's trigger is at least 192px
wide (`min-w-0`), a Select's group label is medium weight (`font-normal`).
