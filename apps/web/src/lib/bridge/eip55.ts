import { getAddress } from 'viem'

// Whether a 0x… address was mistyped or altered: in mixed case its capitals are a checksum (EIP-55), and these don't
// match. In one case only it carries none.
export function wrongChecksum(input: string) {
  const text = input.trim()
  return /^0x[0-9a-fA-F]{40}$/.test(text) && /[a-f]/.test(text) && /[A-F]/.test(text) && getAddress(text) !== text
}
