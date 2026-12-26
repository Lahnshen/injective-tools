// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { formatToken, formatTokenDown } from './evm'

describe('formatTokenDown', () => {
  test('rounds down where formatToken rounds up', () => {
    expect(formatToken(1_234_567n, 6)).toBe('1.23457')
    expect(formatTokenDown(1_234_567n, 6)).toBe('1.23456')
    expect(formatToken(999_999_999n, 6)).toBe('1,000')
    expect(formatTokenDown(999_999_999n, 6)).toBe('999.999')
    expect(formatTokenDown(12_345_678_999n, 6)).toBe('12,345.67')
  })
  test('dust keeps 6 significant digits', () => {
    // 0.000123456789 of an 18-decimal token
    expect(formatTokenDown(123_456_789_000_000n, 18)).toBe('0.000123456')
    expect(formatTokenDown(1n, 18)).toBe('0.000000000000000001')
  })
  test('0 decimals and zero', () => {
    expect(formatTokenDown(42n, 0)).toBe('42')
    expect(formatTokenDown(0n, 6)).toBe('0')
  })
})
