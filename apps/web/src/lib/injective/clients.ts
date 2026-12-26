// The sdk-ts clients the app shares, on Injective mainnet's official endpoints (config.ts), one instance each: import
// these instead of constructing new ones, and add another here when something needs it. Reads that need no sdk-ts go
// through rpc.ts, which doesn't load it.
import {
	ChainGrpcExchangeApiV2,
	ChainRestAuthApi,
	ChainRestTendermintApi,
	IndexerGrpcAccountApi,
	IndexerGrpcDerivativesApi,
	IndexerGrpcSpotApi,
	TxRestApi,
} from '@injectivelabs/sdk-ts'
import { ENDPOINTS } from './config'

/** The exchange module's v2 queries (human-readable prices and quantities), over gRPC-web. */
export const chainExchangeV2 = new ChainGrpcExchangeApiV2(ENDPOINTS.grpc)

// Indexer (exchange API) gRPC-web.
export const indexerSpot = new IndexerGrpcSpotApi(ENDPOINTS.indexer)
export const indexerDerivatives = new IndexerGrpcDerivativesApi(ENDPOINTS.indexer)
export const indexerAccount = new IndexerGrpcAccountApi(ENDPOINTS.indexer)

// Cosmos REST (LCD): what broadcast() (tx.ts, tx-cosmos.ts) signs and broadcasts with.
export const restAuth = new ChainRestAuthApi(ENDPOINTS.lcd)
export const restTendermint = new ChainRestTendermintApi(ENDPOINTS.lcd)
export const txRest = new TxRestApi(ENDPOINTS.lcd)
