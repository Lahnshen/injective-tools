import type { Recent } from './transfers.svelte'

export type Status = Recent['status']

export const STATUS_LABEL: Record<Status, string> = {
  confirming: 'Confirming',
  pending: 'In transit',
  ready: 'Ready',
  redeemed: 'Complete',
  restricted: 'Restricted',
  failed: 'Failed',
}

// The colour of a status word (a Badge tone). A complete transfer is the usual case and says nothing.
export const STATUS_TONE: Record<Status, 'neutral' | 'warning' | 'success' | 'destructive' | undefined> = {
  confirming: 'warning',
  pending: 'warning',
  ready: 'success',
  redeemed: undefined,
  restricted: 'destructive',
  failed: 'destructive',
}
