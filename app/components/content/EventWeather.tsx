import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, Sun, type LucideIcon } from 'lucide-react';
import type { Dictionary } from '@/lib/dictionary-types';
import { fmt } from '@/lib/format';
import { getEventForecast, type WeatherKind } from '@/lib/weather';

const ICONS: Record<WeatherKind, LucideIcon> = { clear: Sun, cloudy: Cloud, fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, snow: CloudSnow, showers: CloudRain, thunder: CloudLightning };

/** Předpověď pro venkovní akci (EVT-056). Bez dat (daleko, chyba služby, chybí GPS) se nevykreslí nic. */
export default async function EventWeather({ lat, lng, startsAt, dict }: { lat: number | null; lng: number | null; startsAt: string; dict: Dictionary }) {
  if (lat === null || lng === null) return null;
  const forecast = await getEventForecast(lat, lng, startsAt);
  if (!forecast) return null;
  const t = dict.eventsPage.weather;
  const Icon = ICONS[forecast.kind];
  return (
    <section aria-labelledby="event-weather" className="space-y-2 rounded-[2rem] border-2 border-black p-6 dark:border-white">
      <h2 id="event-weather" className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
        <Icon size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
        {t.title}
      </h2>
      <p className="font-bold text-black dark:text-white">
        {t.kinds[forecast.kind]}, {fmt(t.temps, { max: forecast.tempMax, min: forecast.tempMin })}
        {forecast.rainChance !== null ? `, ${fmt(t.rain, { percent: forecast.rainChance })}` : ''}
      </p>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{t.source}</p>
    </section>
  );
}
