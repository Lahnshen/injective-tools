// What the bridge's server can do and the app doesn't offer.

/**
 * Get INJ: USDC on Injective to INJ for gas, for a wallet that has none. Off: the USDC would go through the wallet of
 * whoever runs the bridge's server, and in this app nobody's tokens pass through us. Turned on, the terms and the privacy
 * policy say what it does by themselves; they need a new version then (features/terms/accepted.ts).
 */
export const GET_INJ: boolean = false
