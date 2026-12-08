/** Provider hard stop checked before a dev web call is created. Five minutes. */
export const providerDurationCeilingMs = 300_000

export const providerDurationCeilingSeconds = providerDurationCeilingMs / 1000

/**
 * How long the browser keeps the local audio connection if the provider has
 * not confirmed an ending. Ten minutes. It is longer than the provider ceiling
 * on purpose, and reaching it does not complete the attempt or pass the test.
 */
export const browserAudioSafeguardSeconds = 600
