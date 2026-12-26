// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { elapsed } from './elapsed'

describe('elapsed', () => {
  test('seconds, then minutes with seconds, then hours', () => {
    expect(elapsed(0)).toBe('0s')
    expect(elapsed(59_999)).toBe('59s')
    expect(elapsed(65_000)).toBe('1m 05s')
    expect(elapsed(3_600_000 + 5 * 60_000)).toBe('1h 05m')
    expect(elapsed(26 * 3_600_000)).toBe('1d 2h')
  })
  test('a clock a little ahead never shows a negative time', () => {
    expect(elapsed(-4000)).toBe('0s')
  })
})
