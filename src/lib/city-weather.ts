import { defaultCoordsForCity, isSupportedCity, normalizeCity } from "./geo";

export interface CityWeather {
  temperature: number;
  code: number;
}

const cache = new Map<string, { expires: number; result: Promise<CityWeather | null> }>();

export function getCityWeather(city: string): Promise<CityWeather | null> {
  const key = normalizeCity(city);
  if (!isSupportedCity(key)) return Promise.resolve(null);
  const existing = cache.get(key);
  if (existing && existing.expires > Date.now()) return existing.result;
  const { lat, lng } = defaultCoordsForCity(key);
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    current: "temperature_2m,weather_code",
    timezone: "Asia/Kolkata",
  });
  const entry = { expires: Date.now() + 10 * 60_000, result: fetchWeather(params) };
  cache.set(key, entry);
  void entry.result.then((weather) => { if (!weather) entry.expires = Date.now() + 60_000; });
  return entry.result;
}

async function fetchWeather(params: URLSearchParams): Promise<CityWeather | null> {
  try {
    const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params, { signal: AbortSignal.timeout(2000) });
    if (!response.ok) return null;
    const { current } = await response.json();
    if (!Number.isFinite(current?.temperature_2m) || !Number.isInteger(current?.weather_code)) return null;
    return { temperature: Math.round(current.temperature_2m), code: current.weather_code };
  } catch {
    return null;
  }
}
