import { z } from "zod";
import type { Weather } from "@/lib/domain/moment";

const answer = z.object({ current: z.object({ temperature_2m: z.number(), weather_code: z.number() }) });

/** WMO codes: 51 to 67 is drizzle and rain, 80 to 82 showers, 95 to 99 thunderstorms. */
const isRain = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

/**
 * The weather near the user from Open-Meteo, which is free and needs no key. The position is rounded to about
 * 10 km, so the service never learns an address. Weather is a nicety: when it is slow or down, the answer is null
 * and suggestions go by the clock.
 */
export async function getWeather({ lat, lng }: { lat: number; lng: number }): Promise<Weather | null> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(1)}&longitude=${lng.toFixed(1)}&current=temperature_2m,weather_code`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500), next: { revalidate: 1800 } } as RequestInit);
    if (!response.ok) return null;
    const { current } = answer.parse(await response.json());
    return { temperature: Math.round(current.temperature_2m), raining: isRain(current.weather_code) };
  } catch {
    return null;
  }
}
