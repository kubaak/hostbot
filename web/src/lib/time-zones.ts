/** IANA time zones the browser knows about, for the time zone picker. */
export const timeZones: readonly string[] = (() => {
  const zones = Intl.supportedValuesOf('timeZone');

  // Some engines list only canonical zones and leave out UTC.
  return zones.includes('UTC') ? zones : [...zones, 'UTC'];
})();

const timeZoneSet = new Set(timeZones);

export function isSupportedTimeZone(value: string): boolean {
  return timeZoneSet.has(value);
}

/** The browser's own time zone, or Europe/Prague if it isn't in the list. */
export function defaultTimeZone(): string {
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return isSupportedTimeZone(browserZone) ? browserZone : 'Europe/Prague';
}
