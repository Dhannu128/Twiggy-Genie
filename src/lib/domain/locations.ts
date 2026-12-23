import type { City } from "./types";

export interface Area { name: string; lat: number; lng: number }

/**
 * Addresses need coordinates for the ETA. Rather than depend on a paid geocoder, users pick
 * an area. The first area of each city is the default for test users.
 */
export const AREAS: Record<City, [Area, ...Area[]]> = {
  Bengaluru: [
    { name: "MG Road", lat: 12.9756, lng: 77.6069 },
    { name: "Indiranagar", lat: 12.9784, lng: 77.6408 },
    { name: "Koramangala", lat: 12.9352, lng: 77.6245 },
    { name: "Jayanagar", lat: 12.925, lng: 77.5938 },
    { name: "Malleshwaram", lat: 13.0031, lng: 77.5643 },
  ],
  Mumbai: [
    { name: "Bandra West", lat: 19.0596, lng: 72.8295 },
    { name: "Andheri East", lat: 19.1155, lng: 72.8727 },
    { name: "Dadar", lat: 19.0178, lng: 72.8478 },
    { name: "Powai", lat: 19.1176, lng: 72.906 },
    { name: "Chembur", lat: 19.0522, lng: 72.9005 },
  ],
  Delhi: [
    { name: "Connaught Place", lat: 28.6315, lng: 77.2167 },
    { name: "Karol Bagh", lat: 28.6519, lng: 77.1909 },
    { name: "Lajpat Nagar", lat: 28.5677, lng: 77.2433 },
    { name: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
    { name: "Civil Lines", lat: 28.6814, lng: 77.2226 },
  ],
  Hyderabad: [
    { name: "Banjara Hills", lat: 17.4126, lng: 78.4482 },
    { name: "Abids", lat: 17.392, lng: 78.476 },
    { name: "Secunderabad", lat: 17.4399, lng: 78.4983 },
    { name: "Charminar", lat: 17.3616, lng: 78.4747 },
    { name: "Dilsukhnagar", lat: 17.3688, lng: 78.5247 },
  ],
  Chennai: [
    { name: "Nungambakkam", lat: 13.0569, lng: 80.2425 },
    { name: "T. Nagar", lat: 13.0418, lng: 80.2341 },
    { name: "Mylapore", lat: 13.0368, lng: 80.2676 },
    { name: "Anna Nagar", lat: 13.085, lng: 80.2101 },
    { name: "Egmore", lat: 13.0732, lng: 80.2609 },
  ],
  Pune: [
    { name: "Shivajinagar", lat: 18.5308, lng: 73.8475 },
    { name: "Koregaon Park", lat: 18.5362, lng: 73.894 },
    { name: "Kothrud", lat: 18.5074, lng: 73.8077 },
    { name: "Camp", lat: 18.5122, lng: 73.886 },
    { name: "Swargate", lat: 18.5018, lng: 73.8636 },
  ],
};

export function findArea(city: City, name: string): Area | undefined {
  return AREAS[city].find((a) => a.name === name);
}
