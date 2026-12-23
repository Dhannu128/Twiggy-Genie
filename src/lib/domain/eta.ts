const EARTH_RADIUS_KM = 6371;
/** Streets are longer than a straight line; 1.3 is a common city detour factor. */
const ROAD_FACTOR = 1.3;
const RIDER_KMH = 25;

export interface Point { lat: number; lng: number }

export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil(((distanceKm(from, to) * ROAD_FACTOR) / RIDER_KMH) * 60);
}
