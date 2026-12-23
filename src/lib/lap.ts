/** Taps on +1 that the loaded data does not show yet. */
export interface Taps { total: number; saved: boolean }

/** What is left of the taps once fresh data arrives. Until it includes them, the tapped total stays on screen. */
export const settleTaps = (taps: Taps | undefined, loaded: number) =>
  taps && !taps.saved && taps.total !== loaded ? taps : undefined

/** How far this phone's clock is behind the server's, in ms. */
export const clockSkew = (serverNow: string, phoneNow: number) => Date.parse(serverNow) - phoneNow

/** Milliseconds until the group's day ends; zero or less means what is on screen is yesterday's. */
export const msLeft = (endsAt: string, skew: number, phoneNow: number) => Date.parse(endsAt) - (phoneNow + skew)
