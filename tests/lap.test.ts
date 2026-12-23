import { expect, test } from 'vitest'
import { clockSkew, msLeft, settleTaps } from '../src/lib/lap'

test('a tapped total stays until the loaded data has caught up', () => {
  const taps = { total: 3, saved: false }
  expect(settleTaps(taps, 1)).toBe(taps) // a friend's update reloaded the screen in between
  expect(settleTaps(taps, 3)).toBeUndefined()
  expect(settleTaps({ total: 3, saved: true }, 2)).toBeUndefined() // another device had the last word
  expect(settleTaps(undefined, 2)).toBeUndefined()
})

test('the day ends by the server clock, even when the phone clock is wrong', () => {
  const phone = Date.parse('2026-03-02T23:50:00Z') // ten minutes slow
  const skew = clockSkew('2026-03-03T00:00:00Z', phone)
  expect(msLeft('2026-03-03T00:00:00Z', skew, phone)).toBe(0)
  expect(msLeft('2026-03-03T00:00:00Z', 0, phone)).toBe(600_000)
})
