// Fixed facts for the NFTs feature (docs/research/nfts.md). Addresses are lowercase so they compare as plain strings.

export const BLOCKSCOUT = 'https://blockscout.injective.network/api/v2'
/** The only IPFS gateway that answered reliably in research (ipfs.io and dweb.link rate-limit with 429). */
export const IPFS_GATEWAY = 'https://gateway.pinata.cloud'

/** Talis's collection factories; their CollectionCreated logs list every Talis collection on Injective EVM. */
export const TALIS_FACTORIES = ['0xf7025e41677037d82f090bd944704b8fe3f08b2f', '0xd0602659535d430105dc82f92336066efab38d18']
/** keccak256('CollectionCreated(address,address,address,string,uint8,bytes32)'); topic1 is the collection. */
export const COLLECTION_CREATED_TOPIC = '0xb80461999c8b1c3be723f5cd57cfd9030ab7322c5d675c12cfec1c76f9faf6e8'
/** Talis's RoyaltyRegistry: isWhitelisted(collection) is what Talis's zone checks before any sale. */
export const ROYALTY_REGISTRY = '0x73e57544c006c665c4b86a226891abbd9ee978d4'

/**
 * Talis's whitelisted EVM collections (2026-12-25), so all of them are listed even when factory discovery (Blockscout's
 * logs) fails; a collection whitelisted later comes with the next discovery that works.
 */
export const SEED_EVM_COLLECTIONS = [
	'0x7e40adc60dd349b9fa6d594c8b68ca957532d8f1', // Poulpa
	'0x01e6b82986405d0b4b81a86b209f4dba2b31a5a9', // Divine Beings
	'0xdc74469ac8f03094ab97f28559644c26cff5ed80', // In the middle of nightmares and memories
	'0x770357445d73dd6e35c01a5e02a561da5d5fcb4b', // Out of mind
	'0x1e7b51955f28c4dc81ed144c7b5c8f338cdfe19f', // Bored Ape Injective Club
	'0x76c1dec0c642714a9072fceec90b829315d81b8e', // In The Hood
	'0x1261dd735b77955cd750d8195483bd82e0793404', // Colourful sadness
	'0x82b4d7900d7e4877418d9b0f0f6772288dbd6f4c', // culd ob nonja
	'0xbebc9891f9ba0d98b2431e343c543182c476dc97', // Untitled jokes
	'0x7dae327aaa8a09157a31b224da8899c878930283', // Untitled By Najme Kazazi
	'0xfdfccc2b51f1420259af11294657d9f43cda3e01', // Debris
	'0x1ca049503fe3ea13513006c3a3c417dd2e10ff9e', // sacks
	'0xd4deb507bc90ecc2b5d0104d4d9d836da30a4810', // Visual archetypes
	'0xc9bf825f910c4540a0fe99ce1ea430c59651756b', // Baby Kira
	'0x8858094605fb441df256322fba5b5a54f7f7f89a', // Pastil
	'0x6990e25276af2becb6915d3543215f3d8ecb6640', // Tendi & Tryon
	'0xb154decca319656cbb52813464884baf45c1b65d', // Bad Hand Drawing
	'0xaf87766b49fb42e0b28f16e99727e28b51637c20', // Void Vision
	'0x9a1e3ef28fa8ec7339c37160bb5a1261ba6af6ff', // Trapped Colors/Released Colors
	'0x76453ae8c30ab8612e6a1e9b9f635d5fb1d1e3e6', // Skulls
	'0x73dd65bd8559b0e28f420e9e47597cba2ab380e0', // Yume no Michi
	'0xa632e6a5e9df6215219b41a811b941f86fc0383f', // Numbers
	'0x2639ce83edc5c1df6ec7b017e82b5c869789607a', // Birth, life, death
	'0xa7603252c0712375cfe4484dfbaa08c574556f70', // New Chapter of Life But Still F***…
	'0x8841cd860ef11df6580d62f426baffeabc5d9b38', // Humanity
	'0x030a8cba782aa2958cc638a0e07159cfbebaebae', // CATALYST
	'0x8e932266dbca4ea0aaf1042a1cec227f5150c1aa', // Untitled By Tisape
	'0xb949a2a69e1fce677b7009ff2197573f0a3bbfb2', // The RugBerbs
	'0xc35d045ee0bc792474ff62602d46234cb8bb1765', // BlockCLAYn
	'0x011fc8a1b5a1fe3da6e3f5a1c3f19a91f45b8933', // Hobos
	'0x688fec0e5291b8352b81d0b025f874468c3e3b4b', // The Beasts
	'0x478840ec56a88fa1a060c31c56c864eb5a104485', // Toxic Aliens
	'0xf7dfceddf17f96f660d4a78d593b7619f6dcf451', // Kilio Dao
	'0x76d894e98416c771a0b0f2a9a7dd02ed69e8fbed', // $DRUGS -Neon Saints
	'0x51ea29af170692ae7fe3583a8f7516001aa482c4', // Injective Quants
	'0xbb737ceae12d243c0c86533c802a979d3de80c2f', // Pedro
	'0x33070f250d6c3987e8b5b0e2ddeff98b2c7d3905', // The InjHallas
	'0xdb10ff50e35d17476f7d87f10e8a11dc4265712d', // Cult of Anons
	'0x3c795ec44dba0338f254902cae42b558eef4a54f', // Aliens On Injective
	'0x3afdcf99fff66d3030a3d89a5ebc43de9946d9bf', // The Ninjas
	'0x0f7be0e435c9286540b14e97e5322b56d824c487', // MASKED
	'0x60527d7a8f8fbc447aaec48c02c989d18fe49da1', // Panda Warrior
	'0xc7723f1434c17e9d904bbbc8b8f148979c2791d6', // injape
	'0x428af8b003f8770b3ea9a35d925c63fc7cdef435', // injc
	'0xbcee5a5ffbd8f1d9f99187d00f600fbc79306814', // sun
]

/**
 * Talis CW721 collections that were never moved to EVM. Their trading is halted on Talis since the 2026-10-31 exploit
 * of its CosmWasm market. Legacy CW721 copies of migrated collections (e.g. The Ninjas' inj19ly43…75c) are left out on
 * purpose: they still mirror the EVM owners and would count every NFT twice.
 */
export const LEGACY_CW721 = [
	'inj16m9n05n80uylxaafk32qyha38fmwcfpssnpfak', // INJ BOYS
	'inj1f6dl2qxjtezaxfdglt4lvvt32c4zrh0glla4am', // Injective Doges
	'inj1p0kdm00l0j0mk7r7nt6ufkhj2cg8yxqwtrkpm3', // Destiny Punks
	'inj1hp0vhyz9z7gqks8v0h2anzavla5mu3fg7nvtv3', // Injective Swords
	'inj1nqqezaamz68z2hwacm5w0xet2md80tkq33vtgu', // Injective Pepes
	'inj1csjpkan0jtt8k587gtlqtcxzpcdfntqex372m7', // Ninjaverse
]

// Talis's item page URL, from its bundle's path helper Ir(contract, tokenId) = `/nft/${contract}/${encodeURIComponent(tokenId)}`,
// absolute via "https://app.talis.art". `chain` is a search param the root route keeps on every page.
const TALIS_APP = 'https://app.talis.art'
export const TALIS_HOME = `${TALIS_APP}/?chain=injective`
export const talisTokenUrl = (address: string, tokenId: string) => `${TALIS_APP}/nft/${address}/${encodeURIComponent(tokenId)}?chain=injective`
