/**
 * Předpověď počasí pro venkovní akce (EVT-056, INT-037): Open-Meteo je zdarma a bez klíče (CUST-005).
 * Ven jdou jen souřadnice zaokrouhlené na 2 desetinná místa (~1 km), žádná data o uživateli ani akci.
 * Chyba nebo timeout = null (stránka bez počasí, nikdy ne chyba).
 */
export const WEATHER_MAX_DAYS = 14;
export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'showers' | 'thunder';
export type DayForecast = { kind: WeatherKind; tempMax: number; tempMin: number; rainChance: number | null };

/** WMO kód počasí → skupina (texty ve slovníku). */
export function weatherKind(code: number): WeatherKind {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2 || code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return code >= 80 ? 'showers' : 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'thunder';
  return 'cloudy';
}

/** Je akce dost blízko, aby měla předpověď smysl (dnes až +14 dní)? */
export function forecastWindow(startsAt: string, now = Date.now()): boolean {
  const t = Date.parse(startsAt);
  if (!Number.isFinite(t)) return false;
  const days = (t - now) / 86_400_000;
  return days > -0.5 && days <= WEATHER_MAX_DAYS;
}

/** Vybere z odpovědi Open-Meteo den akce; neplatná data = null. */
export function pickForecast(raw: unknown, day: string): DayForecast | null {
  const daily = (raw as { daily?: Record<string, unknown> } | null)?.daily;
  const time = daily?.time;
  if (!daily || !Array.isArray(time)) return null;
  const i = time.indexOf(day);
  if (i < 0) return null;
  const num = (key: string) => {
    const arr = daily[key];
    const v = Array.isArray(arr) ? arr[i] : null;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const code = num('weather_code');
  const max = num('temperature_2m_max');
  const min = num('temperature_2m_min');
  if (code === null || max === null || min === null) return null;
  return { kind: weatherKind(code), tempMax: Math.round(max), tempMin: Math.round(min), rainChance: num('precipitation_probability_max') };
}

export async function getEventForecast(lat: number, lng: number, startsAt: string): Promise<DayForecast | null> {
  if (!forecastWindow(startsAt) || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date(startsAt));
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', lat.toFixed(2));
  url.searchParams.set('longitude', lng.toFixed(2));
  url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max');
  url.searchParams.set('timezone', 'Europe/Prague');
  url.searchParams.set('forecast_days', '16');
  try {
    const res = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3000), headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return pickForecast(await res.json(), day);
  } catch {
    return null;
  }
}
