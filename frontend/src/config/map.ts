export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  "https://asset-management-api-u5ij.onrender.com"
).replace(/\/$/, "");

export const MAPBOX_ACCESS_TOKEN = (
  import.meta.env.VITE_MAPBOX_ACCESS_TOKEN ?? ""
).trim();

export const DEFAULT_VIEWPORT = {
  longitude: -79.9414,
  latitude: 37.271,
  zoom: 12.5,
} as const;

export const OSM_US_TILEJSON_URL =
  "https://tiles.openstreetmap.us/vector/openmaptiles.json";
