// Contracts (and a few protocol accounts) the explorer knows by name, keyed by inj1… address. An address part shows this
// name; any other contract shows its on-chain label. Names come only from this app's own code, docs/research and the
// contracts' on-chain labels and events: what the protocol calls the contract, nothing invented.

// --- Contracts the wasm describers recognize by role ---------------------------------------------------------------------

/** Helix's atomic swap contract (features/swap/helix.ts). */
export const HELIX_SWAP = 'inj1psk3468yr9teahgz73amwvpfjehnhczvkrhhqx'
/** Injective's CW20 adapter: CW20 ⇄ factory/<adapter>/<cw20> (features/portfolio/actions.ts). */
export const CW20_ADAPTER = 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk'
/** Choice's CosmWasm DEX aggregator (features/swap/choice-vet.ts). */
export const CHOICE_AGGREGATOR = 'inj1520rsss9aykhkfmuf89nh5hp2jww770z4u3eu0'
/** TrueCurrent's RFQ contract (features/rfq/config.ts). */
const TRUECURRENT_RFQ = 'inj12stwq95jet57edcu4a65r48r46s9rzrs938n8k'
/** Community BuyBack (features/buyback/contract.ts). */
export const BUYBACK = 'inj10n78w79xhxmytnuhjcck633nj4e7hrqaglgnfz'
/** Hydro Lending's market (features/lend/lending.ts). */
export const HYDRO_LOAN = 'inj1nuw6ala2ra7t457tg4g04k67r94v55mdyq9klr'
/** Neptune's lending market (docs/research/hydro.md §2e; LCD label "Neptune Market"). */
export const NEPTUNE_MARKET = 'inj1nc7gjkf2mhp34a6gquhurg8qahnw5kxs5u3s4u'
/** Hydro liquid staking (features/liquid/hydro.ts). */
export const HYDRO = {
	lsdMain: 'inj1cq3rfmdf3y498fchl237wgjarqs99tjf433phw',
	lsdProxy: 'inj1uezlz9qmyznzcqps8zht6tswuh9nq2lhje96l9',
	rewardStaking: 'inj1uq9spcnum8z2lz54tzrsx99e4hdywsqxvxwa4a',
	hinj: 'inj18luqttqyckgpddndh8hvaq25d5nfwjc78m56lc',
	yinj: 'inj14uqj744gah8hmdzjgkkcj6cs9knqtys0hm32pu',
} as const

export const KNOWN_CONTRACTS: Record<string, string> = {
	// Helix (features/swap/helix.ts; the second one has the same LCD label "Helix Swap Contract" and admin).
	[HELIX_SWAP]: 'Helix swap',
	inj12yj3mtjarujkhcp6lg3klxjjfrx2v7v8yswgp9: 'Helix swap',

	// Choice (features/swap/choice-vet.ts, clmm.ts; docs/research/choice.md §2 and its pair list).
	[CHOICE_AGGREGATOR]: 'Choice aggregator',
	inj1a4qvqym6ajewepa7v8y2rtxuz9f92kyq2zsg26: 'Choice aggregator v1',
	inj1vhu5z87dcuyyuz9e725kasecqygprl6jpkj7hx: 'Choice arbitrage aggregator',
	inj1k9lcqtn3y92h4t3tdsu7z8qx292mhxhgsssmxg: 'Choice factory',
	inj1ne2durmsx2jurvy4wgnhegv3xt6789up8xgum3: 'Choice router',
	inj1tcl59pywlnkjgx33pempyluy8fyunmp02jdn6a: 'Choice orderbook swap',
	inj1k58yqvsww97asl6eajx0lja6np03naddfc6cs7: 'Choice CLMM factory',
	inj1eag2kjzs5ma5sflxvlhaacdxxpvdjg4ny7yg3g: 'Choice CLMM positions',
	inj17tvqalm2u06a7vjpn8p62czukzyvy8m07sf6c5: 'Choice zap',
	inj1yr7srge0lku4h3gd473qdlpdfw63ejdjwkh4c0: 'Choice burn manager',
	inj1c2yleauy9say73tsx3dk5tvlgwwzdh96r76zv4: 'Choice treasury',
	inj1d5xuqkrj8kwqvwyxss4q5w0dkduywqq3uucv87: 'Choice INJ/USDT pool',
	inj1583lyh82kgflpwe25lsvsmw5t343hawyef5ppw: 'Choice INJ/USDC pool',
	inj14zl8s70wr7n5wknzupy5t3wypvwv84hu76ynag: 'Choice USDC/USDT pool',
	inj1uyjjnykz0slq0w4n6k2xgleykqk9k5qkfctmw5: 'Choice SHROOM/INJ pool',
	inj1cjxzdufzuj33chqn5n68a8pkjjjw94n54h5xmj: 'Choice SHROOM/USDC pool',
	inj1xdx2rqk3lermp5j9xru7lk9hjsnzs6m5pmh2kd: 'Choice hINJ/INJ pool',
	inj13h39d5m3yhz2a2var6ufrn9y8yx55jevpgz69c: 'Choice CYGNX/USDC pool',

	// Injective's CW20 adapter (features/portfolio/actions.ts; LCD label "Injective CW20 Adapter").
	[CW20_ADAPTER]: 'CW20 adapter',

	// TrueCurrent (features/rfq/config.ts; docs/research/truecurrent.md).
	[TRUECURRENT_RFQ]: 'TrueCurrent RFQ',
	inj1h0al4r880qqzkq8kwhrylzums336ggzhsdanyr: 'TrueCurrent referral',
	inj143vxmkxvcn5tlsgxqd27kwm0zrfmkfw43w8p4e: 'TrueCurrent SigAuth registry',
	inj1ehxcakmxm8a0qrm690yckmdw4fk0fmzyc94ngf: 'TrueCurrent fee recipient',

	// Community BuyBack (features/buyback/contract.ts; LCD label "Auction").
	[BUYBACK]: 'Community BuyBack',

	// Hydro (features/liquid/hydro.ts, features/lend/lending.ts; docs/research/hydro.md §0).
	[HYDRO.lsdMain]: 'Hydro hINJ staking',
	[HYDRO.lsdProxy]: 'Hydro hINJ stake proxy',
	[HYDRO.rewardStaking]: 'Hydro hINJ rewards',
	[HYDRO.hinj]: 'hINJ token',
	[HYDRO.yinj]: 'Hydro yINJ staking',
	inj1mgvmfup2878hdvt7gvxnpwwehh8rta4shnltkc: 'fhINJ token',
	inj17w07xu2qqlsrjvupd8t6pwenuuvzrs8ymmqxqw: 'Hydro farm',
	[HYDRO_LOAN]: 'Hydro Lending',
	inj1yjmayxadndc90wfp3dr2qg5dm6zddsykkvjwc3: 'Hydro Lending incentives',
	inj1tqugp3fmsccqunquuyf9sqgx703m48an9g549l: 'Hydro Lending liquidator',
	inj1edgjqy3fmqg26n0mz7vjttr09u7r2czz79ppu9: 'Hydro hINJ asset manager',
	inj140pncnnj48fnm9fav84swk0kfm6l0wsukhl9n6: 'Hydro fhINJ asset manager',
	inj1a2klvlxa3ax0sh7ym9grv96ckmane89mkc4m37: 'Hydro Loop Stake vault',
	inj1s6cm7x5lwusj9yrkkxtkv304qqku4vng5ccule: 'xINJ token',
	inj1wp2lj8ynv6z6g3dslj5m656ajeffn7u05tyr54: 'Hydro Loop unstake manager',
	inj1xa0er6u20ael4425knhrtd96sy9trkr8y428ks: 'Hydro fixed swap',
	inj1mjcg8a73904rj4w7t5qkgn0apua98n059nufma: 'Hydro AutoCompound',
	inj1h9g2nf4sqdcnk3947w4tle6fmxwap5w70kzpj6: 'Hydro governance',
	inj1etz0laas6h7vemg3qtd67jpr6lh8v7xz7gfzqw: 'Hydro deployer',
	inj1r8lc3dfxqxs65rkng70ngvgdr8myvu9y7q2pru: 'Mito swap',

	// Neptune (docs/research/hydro.md §2e; LCD labels "Neptune Market", "Neptune Liquidator", "Neptune Interest Model").
	[NEPTUNE_MARKET]: 'Neptune Market',
	inj1r5tspzw8pzcu3f7akfhdpjmhqvwn2cwx7xcysn: 'Neptune Liquidator',
	inj1ftech0pdjrjawltgejlmpx57cyhsz6frdx2dhq: 'Neptune interest model',

	// Talis, CosmWasm (docs/research/nfts.md; collections from apps/api/src/lib/nfts/constants.ts).
	inj1l9nh9wv24fktjvclc4zgrgyzees7rwdtx45f54: 'Talis marketplace',
	inj16naevyffqm33znyf5aky86z8s09zvpyg8u8vtl: 'Talis auctions',
	inj1v77y5ttah96dc9qkcpc88ad7rce8n88e99t3m5: 'Talis offers',
	inj1u2l88u94h056z7lz0vkksxgwkdwn35x23r5dg8: 'Talis escrow',
	inj16m9n05n80uylxaafk32qyha38fmwcfpssnpfak: 'INJ BOYS',
	inj1f6dl2qxjtezaxfdglt4lvvt32c4zrh0glla4am: 'Injective Doges',
	inj1p0kdm00l0j0mk7r7nt6ufkhj2cg8yxqwtrkpm3: 'Destiny Punks',
	inj1hp0vhyz9z7gqks8v0h2anzavla5mu3fg7nvtv3: 'Injective Swords',
	inj1nqqezaamz68z2hwacm5w0xet2md80tkq33vtgu: 'Injective Pepes',
	inj1csjpkan0jtt8k587gtlqtcxzpcdfntqex372m7: 'Ninjaverse',
	inj19ly43dgrr2vce8h02a8nw0qujwhrzm9yv8d75c: 'The Ninjas (legacy CW721)',

	// Runup (docs/research/memes.md §2.2; LCD label "RUNUP native factory v4").
	inj1g3q77t7xqmjy766h86xr4ajku38vg7a83thevg: 'Runup factory',

	// Spot grid trading bots, among the busiest callers of all: LCD labels "SGT <pair>" / "<pair>-sgt" (code 1656), and
	// their events name the contract "grid".
	inj1xzkeyvg3sgccz83qeq9hdj7ql4n2yewnpazcku: 'Spot grid WETH/USDC',
	inj1fuftrqrfmuh0xrg50jlgnq4ptarq5dd9f6k450: 'Spot grid WHALE/USDT',
	inj1kulsg0js9n9jhewdgy87g2ccnt3qkl5rkjjp6e: 'Spot grid W/USDT',
	inj1zen7yh00gffkvsxcptqzaslu27msrw0ee933vf: 'Spot grid KUJI/USDT',
	inj195l0hketpha2x2zahckfhlchlkrwckxd74030v: 'Spot grid stINJ/INJ',
	inj1ej7je29ugdqg3ynrza2w30gf5r5rch37rhz53h: 'Spot grid USDTkv/USDT',
	inj1a573wahqyjzrpzs2r9egfenmdfynnwgrje9c6f: 'Spot grid INJ/USDC',
	inj1dxvlc5snn5y02nn82xdhnvwj3y09t9pnh6msf5: 'Spot grid hINJ/INJ',

	// LCD label "TODO"; its events call it "incentives" and its one message appends rewards to a campaign.
	inj1hnlydylhzh329truwkta4e44llv8ya3nxjepdc: 'Incentive campaigns',
}
