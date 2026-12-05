import type { StyleSpecification } from "maplibre-gl";
import { OSM_US_TILEJSON_URL } from "./map";

export type BasemapTheme = "dark" | "street" | "light";

const PUBLIC_GLYPHS_URL =
  "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

export const BASEMAP_ATTRIBUTION = [
  '<a href="https://openstreetmap.us/" target="_blank" rel="noopener noreferrer">OpenStreetMap US</a>',
  '<a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">&copy; OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">&copy; OpenStreetMap contributors</a>',
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>',
].join(" · ");

export function buildRoanokeBasemapStyle(
  theme: BasemapTheme = "dark",
): StyleSpecification {
  const isDark = theme === "dark";
  const isLight = theme === "light";

  const palette = isDark
    ? {
        background: "#23272e",
        park: "#26332d",
        landuse: "#2a2f37",
        water: "#1d2c3d",
        waterLine: "#273d54",
        building: "#333942",
        buildingOutline: "#3f4652",
        minorRoad: "#3d4450",
        minorCasing: "#2c313a",
        majorRoad: "#4c5564",
        majorCasing: "#2c313a",
        highway: "#5b677a",
        highwayCasing: "#2c313a",
        rail: "#4b5563",
        boundary: "#64748b",
        roadLabel: "#cbd5e1",
        placeLabel: "#f1f5f9",
        waterLabel: "#93c5fd",
        halo: "#1f2329",
      }
    : isLight
      ? {
          background: "#f8fafc",
          park: "#e9f3ec",
          landuse: "#f1f5f9",
          water: "#d8e9f5",
          waterLine: "#c4def0",
          building: "#e2e8f0",
          buildingOutline: "#cbd5e1",
          minorRoad: "#ffffff",
          minorCasing: "#e2e8f0",
          majorRoad: "#fefefe",
          majorCasing: "#cbd5e1",
          highway: "#fde68a",
          highwayCasing: "#f59e0b",
          rail: "#cbd5e1",
          boundary: "#94a3b8",
          roadLabel: "#475569",
          placeLabel: "#334155",
          waterLabel: "#3b82f6",
          halo: "#f8fafc",
        }
      : {
          background: "#f1f4f0",
          park: "#d8ebd5",
          landuse: "#e8ece7",
          water: "#b8dcf2",
          waterLine: "#9bcceb",
          building: "#dfe3e8",
          buildingOutline: "#cbd2d9",
          minorRoad: "#ffffff",
          minorCasing: "#d5dce4",
          majorRoad: "#fef3c7",
          majorCasing: "#e5c878",
          highway: "#fdba74",
          highwayCasing: "#ea580c",
          rail: "#b8c2cc",
          boundary: "#94a3b8",
          roadLabel: "#334155",
          placeLabel: "#0f172a",
          waterLabel: "#1d4ed8",
          halo: "#ffffff",
        };

  return {
    version: 8,
    name: isDark
      ? "Roanoke Dark Vector"
      : isLight
        ? "Roanoke Light Vector"
        : "Roanoke Street Vector",
    glyphs: PUBLIC_GLYPHS_URL,
    sources: {
      openmaptiles: {
        type: "vector",
        url: OSM_US_TILEJSON_URL,
        attribution: BASEMAP_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": palette.background,
        },
      },
      {
        id: "landuse-residential",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["residential", "commercial", "industrial", "retail"]],
        ],
        paint: {
          "fill-color": palette.landuse,
          "fill-opacity": 0.6,
        },
      },
      {
        id: "park-fill",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "park",
        paint: {
          "fill-color": palette.park,
          "fill-opacity": 0.75,
        },
      },
      {
        id: "landcover-wood",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]],
        paint: {
          "fill-color": palette.park,
          "fill-opacity": 0.45,
        },
      },
      {
        id: "water",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "water",
        paint: {
          "fill-color": palette.water,
        },
      },
      {
        id: "waterway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "waterway",
        paint: {
          "line-color": palette.waterLine,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            1,
            15,
            3,
          ],
        },
      },
      {
        id: "building",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 13,
        paint: {
          "fill-color": palette.building,
          "fill-outline-color": palette.buildingOutline,
          "fill-opacity": 0.85,
        },
      },
      {
        id: "rail",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["==", ["get", "class"], "rail"],
        paint: {
          "line-color": palette.rail,
          "line-width": 1.25,
          "line-dasharray": [3, 3],
        },
      },
      {
        id: "road-minor-casing",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 12,
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["minor", "service", "track"]],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": palette.minorCasing,
          "line-width": [
            "interpolate",
            ["exponential", 1.5],
            ["zoom"],
            12,
            1.5,
            16,
            8,
          ],
        },
      },
      {
        id: "road-minor",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 12,
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["minor", "service", "track"]],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": palette.minorRoad,
          "line-width": [
            "interpolate",
            ["exponential", 1.5],
            ["zoom"],
            12,
            0.8,
            16,
            6,
          ],
        },
      },
      {
        id: "road-major-casing",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["secondary", "tertiary", "primary"]],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": palette.majorCasing,
          "line-width": [
            "interpolate",
            ["exponential", 1.5],
            ["zoom"],
            10,
            1.8,
            16,
            12,
          ],
        },
      },
      {
        id: "road-major",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["secondary", "tertiary", "primary"]],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": palette.majorRoad,
          "line-width": [
            "interpolate",
            ["exponential", 1.5],
            ["zoom"],
            10,
            1,
            16,
            9.5,
          ],
        },
      },
      {
        id: "road-highway-casing",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": palette.highwayCasing,
          "line-width": [
            "interpolate",
            ["exponential", 1.5],
            ["zoom"],
            9,
            2.2,
            16,
            14,
          ],
        },
      },
      {
        id: "road-highway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": palette.highway,
          "line-width": [
            "interpolate",
            ["exponential", 1.5],
            ["zoom"],
            9,
            1.2,
            16,
            11,
          ],
        },
      },
      {
        id: "boundary-admin",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        filter: ["<=", ["get", "admin_level"], 6],
        paint: {
          "line-color": palette.boundary,
          "line-width": 1,
          "line-dasharray": [4, 2],
          "line-opacity": 0.65,
        },
      },
      {
        id: "water-name",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "water_name",
        minzoom: 12,
        layout: {
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
        },
        paint: {
          "text-color": palette.waterLabel,
          "text-halo-color": palette.halo,
          "text-halo-width": 1.5,
        },
      },
      {
        id: "road-label",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "transportation_name",
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
        },
        paint: {
          "text-color": palette.roadLabel,
          "text-halo-color": palette.halo,
          "text-halo-width": 1.5,
        },
      },
      {
        id: "place-label",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        minzoom: 10,
        layout: {
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            11,
            14,
            14,
          ],
        },
        paint: {
          "text-color": palette.placeLabel,
          "text-halo-color": palette.halo,
          "text-halo-width": 2,
        },
      },
    ],
  };
}
