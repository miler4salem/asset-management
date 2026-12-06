import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Crosshair,
  Download,
  FileText,
  Filter,
  Layers,
  MapPin,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import * as maplibregl from "maplibre-gl";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  MapLayerMouseEvent,
} from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchAssetTypes } from "../../api/admin";
import {
  createAsset,
  deleteAsset,
  downloadAssetsExport,
  fetchAssetDetail,
  fetchAssetsGeoJson,
  fetchMetricsSummary,
  fetchNearbyAssets,
  updateAsset,
} from "../../api/gis";
import { fetchPermitDetail, fetchPermitsGeoJson } from "../../api/permitting";
import {
  buildRoanokeBasemapStyle,
  type BasemapTheme,
} from "../../config/basemapStyle";
import { DEFAULT_VIEWPORT } from "../../config/map";
import { useAuthDomain } from "../../contexts/AuthDomainContext";
import type {
  AssetCreateInput,
  AssetDetail,
  AssetFeatureCollection,
  AssetFilterParams,
  AssetGeoJsonFeature,
  AssetStatus,
  AssetUpdateInput,
  MetricsSummary,
  OperationsSection,
  TemporaryPermitGraphic,
} from "../../types/gis";
import type { PermitGeoJsonCollection } from "../../types/permitting";
import { escapeHtml } from "../../utils/format";
import { AssetDetailDrawer } from "./AssetDetailDrawer";
import { AssetFormModal } from "./AssetFormModal";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

type ColorMode = "type" | "condition";
type InteractionMode = "inspect" | "place" | "nearby";
type ConditionBucket = "all" | "poor" | "fair" | "good";

const EMPTY_FC: AssetFeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

const TYPE_COLOR_EXPR: ExpressionSpecification = [
  "coalesce",
  ["get", "asset_type_color"],
  "#3b82f6",
];

const CONDITION_COLOR_EXPR: ExpressionSpecification = [
  "match",
  ["coalesce", ["get", "condition_score"], 0],
  5,
  "#10b981",
  4,
  "#22c55e",
  3,
  "#f59e0b",
  2,
  "#f97316",
  1,
  "#ef4444",
  "#94a3b8",
];

const CONDITION_LEGEND = [
  { label: "5 · Excellent", color: "#10b981" },
  { label: "4 · Good", color: "#22c55e" },
  { label: "3 · Fair", color: "#f59e0b" },
  { label: "2 · Poor", color: "#f97316" },
  { label: "1 · Critical", color: "#ef4444" },
  { label: "Uninspected", color: "#94a3b8" },
];

function createCircleFeatureCollection(
  lon: number,
  lat: number,
  radiusMeters: number,
  steps = 64,
): Parameters<GeoJSONSource["setData"]>[0] {
  const coords: Array<[number, number]> = [];
  const latRad = (lat * Math.PI) / 180;
  const metersPerDegLat = 111_320;
  const metersPerDegLon = 111_320 * Math.max(0.1, Math.cos(latRad));

  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    const dx = (radiusMeters * Math.cos(angle)) / metersPerDegLon;
    const dy = (radiusMeters * Math.sin(angle)) / metersPerDegLat;
    coords.push([lon + dx, lat + dy]);
  }

  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [coords],
        },
        properties: {},
      },
    ],
  };
}

export function MapView() {
  const { authUser, activeDomainId, theme, notify } = useAuthDomain();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();

  const { data: assetTypes = [] } = useQuery({
    queryKey: ["asset-types", activeDomainId],
    queryFn: fetchAssetTypes,
    enabled: Boolean(authUser),
  });

  const canWriteAssets =
    authUser?.permissions.includes("assets:write") ?? false;
  const canExportData =
    authUser?.permissions.includes("data:export") ?? false;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [basemapTheme, setBasemapTheme] = useState<BasemapTheme>(
    theme === "light" ? "street" : "dark",
  );
  const basemapThemeRef = useRef<BasemapTheme>(basemapTheme);
  basemapThemeRef.current = basemapTheme;

  useEffect(() => {
    setBasemapTheme(theme === "light" ? "street" : "dark");
  }, [theme]);
  const [colorMode, setColorMode] = useState<ColorMode>("type");
  const [interactionMode, setInteractionMode] =
    useState<InteractionMode>("inspect");

  // Filter state
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedTypeCode, setSelectedTypeCode] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [conditionBucket, setConditionBucket] =
    useState<ConditionBucket>("all");
  const [bboxFilter, setBboxFilter] = useState<string | null>(null);

  // Nearby search state
  const [nearbyRadiusM, setNearbyRadiusM] = useState<number>(250);
  const [nearbyPoint, setNearbyPoint] = useState<[number, number] | null>(null);
  const [nearbyFeatures, setNearbyFeatures] = useState<AssetGeoJsonFeature[]>(
    [],
  );
  const [loadingNearby, setLoadingNearby] = useState(false);

  // Map data + selection
  const [geoJson, setGeoJson] = useState<AssetFeatureCollection>(EMPTY_FC);
  const [loadingMapData, setLoadingMapData] = useState(true);
  const [metrics, setMetrics] = useState<MetricsSummary | null>(null);

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<AssetDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Asset Create/Edit Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [draftCoords, setDraftCoords] = useState<[number, number] | null>(null);
  const [editingAsset, setEditingAsset] = useState<AssetDetail | null>(null);
  const [exporting, setExporting] = useState<"geojson" | "csv" | null>(null);

  // Temporary Permit Graphic Layer state (no GIS asset records created)
  const [activeTempPermitGraphic, setActiveTempPermitGraphic] =
    useState<TemporaryPermitGraphic | null>(null);
  const [showTempPermitsOverlay, setShowTempPermitsOverlay] = useState(false);
  const [overlayPermitsGeoJson, setOverlayPermitsGeoJson] =
    useState<PermitGeoJsonCollection | null>(null);
  const [loadingPermitsOverlay, setLoadingPermitsOverlay] = useState(false);

  const tempPermitFeatureCollection = useMemo(() => {
    const features: Array<{
      type: "Feature";
      id: string;
      geometry: { type: "Point"; coordinates: [number, number] };
      properties: Record<string, unknown>;
    }> = [];

    if (showTempPermitsOverlay && overlayPermitsGeoJson) {
      for (const feat of overlayPermitsGeoJson.features) {
        features.push({
          type: "Feature",
          id: feat.id,
          geometry: feat.geometry,
          properties: {
            ...feat.properties,
            is_focused: activeTempPermitGraphic?.id === feat.properties.id,
          },
        });
      }
    }

    if (
      activeTempPermitGraphic &&
      !features.some(
        (item) => item.properties.id === activeTempPermitGraphic.id,
      )
    ) {
      features.push({
        type: "Feature",
        id: activeTempPermitGraphic.id,
        geometry: {
          type: "Point",
          coordinates: [
            activeTempPermitGraphic.longitude,
            activeTempPermitGraphic.latitude,
          ],
        },
        properties: {
          id: activeTempPermitGraphic.id,
          permit_number: activeTempPermitGraphic.permit_number,
          title: activeTempPermitGraphic.title,
          status: activeTempPermitGraphic.status,
          site_address: activeTempPermitGraphic.site_address,
          permit_subtype_name: activeTempPermitGraphic.permit_subtype_name,
          longitude: activeTempPermitGraphic.longitude,
          latitude: activeTempPermitGraphic.latitude,
          is_focused: true,
        },
      });
    }

    return {
      type: "FeatureCollection" as const,
      features,
    };
  }, [activeTempPermitGraphic, showTempPermitsOverlay, overlayPermitsGeoJson]);

  // Refs to avoid stale closures and out-of-order responses
  const geoJsonReqIdRef = useRef(0);
  const detailReqIdRef = useRef(0);
  const nearbyReqIdRef = useRef(0);
  const geoJsonRef = useRef<AssetFeatureCollection>(geoJson);
  geoJsonRef.current = geoJson;
  const tempPermitFeaturesRef = useRef(tempPermitFeatureCollection);
  tempPermitFeaturesRef.current = tempPermitFeatureCollection;
  const colorModeRef = useRef<ColorMode>(colorMode);
  colorModeRef.current = colorMode;
  const selectedAssetIdRef = useRef<string | null>(selectedAssetId);
  selectedAssetIdRef.current = selectedAssetId;
  const interactionModeRef = useRef<InteractionMode>(interactionMode);
  interactionModeRef.current = interactionMode;
  const nearbyRadiusRef = useRef<number>(nearbyRadiusM);
  nearbyRadiusRef.current = nearbyRadiusM;
  const nearbyPointRef = useRef<[number, number] | null>(nearbyPoint);
  nearbyPointRef.current = nearbyPoint;
  const draftCoordsRef = useRef<[number, number] | null>(draftCoords);
  draftCoordsRef.current = draftCoords;
  const selectedTypeCodeRef = useRef<string>(selectedTypeCode);
  selectedTypeCodeRef.current = selectedTypeCode;
  const selectedStatusRef = useRef<string>(selectedStatus);
  selectedStatusRef.current = selectedStatus;

  // Debounce text search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Escape cancels Place or Nearby mode
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && interactionModeRef.current !== "inspect") {
        setInteractionMode("inspect");
        setDraftCoords(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeFilters = useMemo<AssetFilterParams>(() => {
    const params: AssetFilterParams = {};
    if (bboxFilter) params.bbox = bboxFilter;
    if (selectedTypeCode !== "all") params.type = selectedTypeCode;
    if (selectedStatus !== "all") {
      params.status = selectedStatus as AssetStatus;
    }
    if (conditionBucket === "poor") {
      params.min_condition = 1;
      params.max_condition = 2;
    } else if (conditionBucket === "fair") {
      params.min_condition = 3;
      params.max_condition = 3;
    } else if (conditionBucket === "good") {
      params.min_condition = 4;
      params.max_condition = 5;
    }
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [
    bboxFilter,
    selectedTypeCode,
    selectedStatus,
    conditionBucket,
    debouncedSearch,
  ]);

  const loadGeoJson = useCallback(async () => {
    const reqId = ++geoJsonReqIdRef.current;
    setLoadingMapData(true);
    try {
      const collection = await fetchAssetsGeoJson(activeFilters);
      if (reqId !== geoJsonReqIdRef.current) return;
      setGeoJson(collection);
    } catch (error) {
      if (reqId !== geoJsonReqIdRef.current) return;
      notify(
        "error",
        error instanceof Error ? error.message : "Failed to load map assets.",
      );
    } finally {
      if (reqId === geoJsonReqIdRef.current) {
        setLoadingMapData(false);
      }
    }
  }, [activeFilters, activeDomainId, notify]);

  const loadMetrics = useCallback(async () => {
    try {
      const summary = await fetchMetricsSummary();
      setMetrics(summary);
    } catch {
      // Non-blocking KPI summary fetch
    }
  }, [activeDomainId]);

  useEffect(() => {
    void loadGeoJson();
  }, [loadGeoJson]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  // Reset active selections & temporary layers when switching departments
  const prevDomainIdRef = useRef<string | null>(activeDomainId);
  useEffect(() => {
    if (prevDomainIdRef.current === activeDomainId) return;
    prevDomainIdRef.current = activeDomainId;
    setSelectedAssetId(null);
    setSelectedAsset(null);
    setActiveTempPermitGraphic(null);
    setNearbyPoint(null);
    setNearbyFeatures([]);
    setOverlayPermitsGeoJson(null);
    if (showTempPermitsOverlay) {
      void fetchPermitsGeoJson()
        .then((collection) => setOverlayPermitsGeoJson(collection))
        .catch(() => setOverlayPermitsGeoJson(null));
    }
  }, [activeDomainId, showTempPermitsOverlay]);

  const openAssetById = useCallback(
    async (assetId: string, options?: { flyTo?: boolean }) => {
      const reqId = ++detailReqIdRef.current;
      setSelectedAssetId(assetId);
      setLoadingDetail(true);
      try {
        const detail = await fetchAssetDetail(assetId);
        if (reqId !== detailReqIdRef.current) return;
        setSelectedAsset(detail);
        if (options?.flyTo && mapRef.current) {
          mapRef.current.flyTo({
            center: [detail.longitude, detail.latitude],
            zoom: Math.max(mapRef.current.getZoom(), 16),
            duration: 650,
          });
        }
      } catch (error) {
        if (reqId !== detailReqIdRef.current) return;
        notify(
          "error",
          error instanceof Error
            ? error.message
            : "Could not load asset details.",
        );
      } finally {
        if (reqId === detailReqIdRef.current) {
          setLoadingDetail(false);
        }
      }
    },
    [notify],
  );

  const runNearbyLookup = useCallback(
    async (lon: number, lat: number, radiusM: number) => {
      const reqId = ++nearbyReqIdRef.current;
      setNearbyPoint([lon, lat]);
      setLoadingNearby(true);
      try {
        const result = await fetchNearbyAssets(lon, lat, radiusM, {
          type:
            selectedTypeCodeRef.current !== "all"
              ? selectedTypeCodeRef.current
              : undefined,
          status:
            selectedStatusRef.current !== "all"
              ? (selectedStatusRef.current as AssetStatus)
              : undefined,
        });
        if (reqId !== nearbyReqIdRef.current) return;
        setNearbyFeatures(result.features);
      } catch (error) {
        if (reqId !== nearbyReqIdRef.current) return;
        notify(
          "error",
          error instanceof Error
            ? error.message
            : "Nearby spatial query failed.",
        );
      } finally {
        if (reqId === nearbyReqIdRef.current) {
          setLoadingNearby(false);
        }
      }
    },
    [notify],
  );

  const syncCustomSourcesAndLayers = useCallback((map: maplibregl.Map) => {
    if (!map.getSource("nearby-radius")) {
      map.addSource("nearby-radius", {
        type: "geojson",
        data: nearbyPointRef.current
          ? createCircleFeatureCollection(
              nearbyPointRef.current[0],
              nearbyPointRef.current[1],
              nearbyRadiusRef.current,
            )
          : (EMPTY_FC as unknown as Parameters<GeoJSONSource["setData"]>[0]),
      });
    }
    if (!map.getLayer("nearby-radius-fill")) {
      map.addLayer({
        id: "nearby-radius-fill",
        type: "fill",
        source: "nearby-radius",
        paint: {
          "fill-color": "#0ea5e9",
          "fill-opacity": 0.12,
        },
      });
    }
    if (!map.getLayer("nearby-radius-line")) {
      map.addLayer({
        id: "nearby-radius-line",
        type: "line",
        source: "nearby-radius",
        paint: {
          "line-color": "#0284c7",
          "line-width": 2,
          "line-dasharray": [3, 2],
        },
      });
    }

    if (!map.getSource("roanoke-assets")) {
      map.addSource("roanoke-assets", {
        type: "geojson",
        data: geoJsonRef.current as unknown as Parameters<
          GeoJSONSource["setData"]
        >[0],
      });
    }

    if (!map.getLayer("assets-attention-halo")) {
      map.addLayer({
        id: "assets-attention-halo",
        type: "circle",
        source: "roanoke-assets",
        filter: [
          "any",
          ["==", ["get", "status"], "needs_repair"],
          ["==", ["get", "status"], "out_of_service"],
          [">", ["get", "open_work_order_count"], 0],
        ],
        paint: {
          "circle-radius": 13,
          "circle-color": "#f59e0b",
          "circle-opacity": 0.24,
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#d97706",
          "circle-stroke-opacity": 0.65,
        },
      });
    }

    if (!map.getLayer("assets-selected-ring")) {
      map.addLayer({
        id: "assets-selected-ring",
        type: "circle",
        source: "roanoke-assets",
        filter: ["==", ["get", "id"], selectedAssetIdRef.current ?? ""],
        paint: {
          "circle-radius": 15,
          "circle-color": "rgba(15, 23, 42, 0.12)",
          "circle-stroke-width": 3,
          "circle-stroke-color": "#0f172a",
        },
      });
    }

    if (!map.getLayer("assets-points")) {
      map.addLayer({
        id: "assets-points",
        type: "circle",
        source: "roanoke-assets",
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            6,
            15,
            9,
          ],
          "circle-color":
            colorModeRef.current === "condition"
              ? CONDITION_COLOR_EXPR
              : TYPE_COLOR_EXPR,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });
    }

    if (!map.getLayer("assets-labels")) {
      const isDarkMap = basemapThemeRef.current === "dark";
      map.addLayer({
        id: "assets-labels",
        type: "symbol",
        source: "roanoke-assets",
        minzoom: 14,
        layout: {
          "text-field": ["get", "asset_tag"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 10.5,
          "text-offset": [0, 1.35],
          "text-anchor": "top",
        },
        paint: {
          "text-color": isDarkMap ? "#f3f4f6" : "#0f172a",
          "text-halo-color": isDarkMap ? "#1f2329" : "#ffffff",
          "text-halo-width": 1.5,
        },
      });
    }

    if (!map.getSource("draft-pin")) {
      map.addSource("draft-pin", {
        type: "geojson",
        data: (draftCoordsRef.current
          ? {
              type: "FeatureCollection",
              features: [
                {
                  type: "Feature",
                  geometry: {
                    type: "Point",
                    coordinates: draftCoordsRef.current,
                  },
                  properties: {},
                },
              ],
            }
          : EMPTY_FC) as unknown as Parameters<GeoJSONSource["setData"]>[0],
      });
    }
    if (!map.getLayer("draft-pin-layer")) {
      map.addLayer({
        id: "draft-pin-layer",
        type: "circle",
        source: "draft-pin",
        paint: {
          "circle-radius": 9,
          "circle-color": "#0284c7",
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
        },
      });
    }

    if (!map.getSource("temp-permit-graphic")) {
      map.addSource("temp-permit-graphic", {
        type: "geojson",
        data: tempPermitFeaturesRef.current as unknown as Parameters<
          GeoJSONSource["setData"]
        >[0],
      });
    }
    if (!map.getLayer("temp-permit-halo")) {
      map.addLayer({
        id: "temp-permit-halo",
        type: "circle",
        source: "temp-permit-graphic",
        paint: {
          "circle-radius": 16,
          "circle-color": "#60a5fa",
          "circle-opacity": 0.25,
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#3b82f6",
          "circle-stroke-opacity": 0.8,
        },
      });
    }
    if (!map.getLayer("temp-permit-point")) {
      map.addLayer({
        id: "temp-permit-point",
        type: "circle",
        source: "temp-permit-graphic",
        paint: {
          "circle-radius": 8,
          "circle-color": "#3b82f6",
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#ffffff",
        },
      });
    }
    if (!map.getLayer("temp-permit-label")) {
      const isDarkMap = basemapThemeRef.current === "dark";
      map.addLayer({
        id: "temp-permit-label",
        type: "symbol",
        source: "temp-permit-graphic",
        layout: {
          "text-field": ["get", "permit_number"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 11,
          "text-offset": [0, 1.4],
          "text-anchor": "top",
        },
        paint: {
          "text-color": isDarkMap ? "#93c5fd" : "#1d4ed8",
          "text-halo-color": isDarkMap ? "#1f2329" : "#ffffff",
          "text-halo-width": 1.6,
        },
      });
    }
  }, []);

  // Initialize MapLibre GL JS once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      style: buildRoanokeBasemapStyle(basemapThemeRef.current),
      center: [DEFAULT_VIEWPORT.longitude, DEFAULT_VIEWPORT.latitude],
      zoom: DEFAULT_VIEWPORT.zoom,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.addControl(
      new maplibregl.ScaleControl({ unit: "imperial" }),
      "bottom-right",
    );
    map.addControl(
      new maplibregl.AttributionControl({ compact: false }),
      "bottom-right",
    );

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
    });
    hoverPopupRef.current = popup;

    map.on("style.load", () => {
      syncCustomSourcesAndLayers(map);
    });

    map.on("error", (event) => {
      const msg = event.error?.message ?? "";
      if (msg.toLowerCase().includes("abort")) return;
      console.error("MapLibre error:", event.error ?? event);
    });

    map.on("mouseenter", "assets-points", (event: MapLayerMouseEvent) => {
      if (interactionModeRef.current !== "inspect") return;
      map.getCanvas().style.cursor = "pointer";
      const feature = event.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const props = feature.properties as Record<string, unknown>;
      const coords = feature.geometry.coordinates as [number, number];
      const cond =
        props.condition_score !== null && props.condition_score !== undefined
          ? `${props.condition_score}/5`
          : "Uninspected";
      popup
        .setLngLat(coords)
        .setHTML(
          `<div style="font-family:inherit;font-size:12px;line-height:1.4;">
            <div style="font-weight:600;color:var(--ui-ink);">${escapeHtml(String(props.asset_tag ?? ""))} · ${escapeHtml(String(props.name ?? ""))}</div>
            <div style="color:var(--ui-ink-secondary);margin-top:2px;">${escapeHtml(String(props.asset_type_label ?? ""))} · Cond: ${escapeHtml(cond)}</div>
          </div>`,
        )
        .addTo(map);
    });

    map.on("mouseleave", "assets-points", () => {
      if (interactionModeRef.current === "inspect") {
        map.getCanvas().style.cursor = "";
      }
      popup.remove();
    });

    map.on("mouseenter", "temp-permit-point", (event: MapLayerMouseEvent) => {
      if (interactionModeRef.current !== "inspect") return;
      map.getCanvas().style.cursor = "pointer";
      const feature = event.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const props = feature.properties as Record<string, unknown>;
      const coords = feature.geometry.coordinates as [number, number];
      popup
        .setLngLat(coords)
        .setHTML(
          `<div style="font-family:inherit;font-size:12px;line-height:1.4;">
            <div style="font-weight:600;color:var(--ui-accent-text);">Permit ${escapeHtml(String(props.permit_number ?? ""))} (Temp Graphic)</div>
            <div style="color:var(--ui-ink);margin-top:2px;">${escapeHtml(String(props.title ?? ""))}</div>
            <div style="color:var(--ui-ink-secondary);margin-top:1px;">${escapeHtml(String(props.permit_subtype_name ?? ""))} · ${escapeHtml(String(props.status ?? ""))}</div>
          </div>`,
        )
        .addTo(map);
    });

    map.on("mouseleave", "temp-permit-point", () => {
      if (interactionModeRef.current === "inspect") {
        map.getCanvas().style.cursor = "";
      }
      popup.remove();
    });

    map.on("click", (event: MapLayerMouseEvent) => {
      const mode = interactionModeRef.current;
      const lngLat: [number, number] = [event.lngLat.lng, event.lngLat.lat];

      if (mode === "place") {
        setDraftCoords(lngLat);
        setFormMode("create");
        setEditingAsset(null);
        setFormModalOpen(true);
        setInteractionMode("inspect");
        return;
      }

      if (mode === "nearby") {
        void runNearbyLookup(lngLat[0], lngLat[1], nearbyRadiusRef.current);
        return;
      }

      const permitHits = map.queryRenderedFeatures(event.point, {
        layers: ["temp-permit-point"],
      });
      const permitHitProps = permitHits[0]?.properties as
        | Record<string, unknown>
        | undefined;
      if (permitHitProps && typeof permitHitProps.id === "string") {
        const hitCoords =
          permitHits[0].geometry.type === "Point"
            ? (permitHits[0].geometry.coordinates as [number, number])
            : lngLat;
        setSelectedAssetId(null);
        setSelectedAsset(null);
        setActiveTempPermitGraphic({
          id: permitHitProps.id,
          permit_number: String(permitHitProps.permit_number ?? ""),
          title: String(permitHitProps.title ?? ""),
          status: String(permitHitProps.status ?? ""),
          site_address: permitHitProps.site_address
            ? String(permitHitProps.site_address)
            : null,
          permit_subtype_name: String(
            permitHitProps.permit_subtype_name ?? "",
          ),
          longitude: hitCoords[0],
          latitude: hitCoords[1],
        });
        return;
      }

      const hits = map.queryRenderedFeatures(event.point, {
        layers: ["assets-points"],
      });
      const hitId = hits[0]?.properties?.id;
      if (typeof hitId === "string" && hitId) {
        void openAssetById(hitId);
      }
    });

    mapRef.current = map;

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [openAssetById, runNearbyLookup, syncCustomSourcesAndLayers]);

  // Focus & fly to asset or temporary permit graphic from URL query params
  const urlAssetId = searchParams.get("assetId");
  const urlPermitId = searchParams.get("permitId");
  useEffect(() => {
    let cancelled = false;
    if (urlPermitId) {
      void fetchPermitDetail(urlPermitId)
        .then((detail) => {
          if (cancelled) return;
          if (detail.longitude !== null && detail.latitude !== null) {
            const graphic: TemporaryPermitGraphic = {
              id: detail.id,
              permit_number: detail.permit_number,
              title: detail.title,
              status: detail.status,
              site_address: detail.site_address,
              permit_subtype_name: detail.permit_subtype_name,
              longitude: detail.longitude,
              latitude: detail.latitude,
            };
            setSelectedAssetId(null);
            setSelectedAsset(null);
            setActiveTempPermitGraphic(graphic);
            mapRef.current?.flyTo({
              center: [graphic.longitude, graphic.latitude],
              zoom: Math.max(mapRef.current.getZoom(), 16),
              duration: 650,
            });
          } else {
            notify(
              "error",
              `Permit ${detail.permit_number} does not have map coordinates.`,
            );
          }
        })
        .catch((err) => {
          if (cancelled) return;
          notify(
            "error",
            err instanceof Error
              ? err.message
              : "Could not load permit coordinates.",
          );
        });
      return () => {
        cancelled = true;
      };
    }
    if (urlAssetId) {
      void openAssetById(urlAssetId, { flyTo: true });
    }
    return () => {
      cancelled = true;
    };
  }, [urlAssetId, urlPermitId, openAssetById, notify]);

  // Update map cursor based on interaction mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor =
      interactionMode === "place" || interactionMode === "nearby"
        ? "crosshair"
        : "";
    if (interactionMode !== "inspect") {
      hoverPopupRef.current?.remove();
    }
  }, [interactionMode]);

  // Switch basemap theme only after initial mount
  const basemapMountedRef = useRef(false);
  useEffect(() => {
    return () => {
      basemapMountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (!basemapMountedRef.current) {
      basemapMountedRef.current = true;
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(buildRoanokeBasemapStyle(basemapTheme));
  }, [basemapTheme]);

  // Push GeoJSON updates into source
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("roanoke-assets") as
      | GeoJSONSource
      | undefined;
    if (source) {
      source.setData(
        geoJson as unknown as Parameters<GeoJSONSource["setData"]>[0],
      );
    }
  }, [geoJson]);

  // Push temporary permit graphic GeoJSON updates into source
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("temp-permit-graphic") as
      | GeoJSONSource
      | undefined;
    if (source) {
      source.setData(
        tempPermitFeatureCollection as unknown as Parameters<
          GeoJSONSource["setData"]
        >[0],
      );
    }
  }, [tempPermitFeatureCollection]);

  // Update paint color mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("assets-points")) return;
    map.setPaintProperty(
      "assets-points",
      "circle-color",
      colorMode === "condition" ? CONDITION_COLOR_EXPR : TYPE_COLOR_EXPR,
    );
  }, [colorMode]);

  // Update selected highlight filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("assets-selected-ring")) return;
    map.setFilter("assets-selected-ring", [
      "==",
      ["get", "id"],
      selectedAssetId ?? "",
    ]);
  }, [selectedAssetId]);

  // Update draft placement pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("draft-pin") as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(
      (draftCoords
        ? {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates: draftCoords },
                properties: {},
              },
            ],
          }
        : EMPTY_FC) as unknown as Parameters<GeoJSONSource["setData"]>[0],
    );
  }, [draftCoords]);

  // Update nearby radius circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("nearby-radius") as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(
      nearbyPoint
        ? createCircleFeatureCollection(
            nearbyPoint[0],
            nearbyPoint[1],
            nearbyRadiusM,
          )
        : (EMPTY_FC as unknown as Parameters<GeoJSONSource["setData"]>[0]),
    );
  }, [nearbyPoint, nearbyRadiusM]);

  // Resize MapLibre canvas when sidebar or drawer opens/closes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      mapRef.current?.resize();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [sidebarOpen, selectedAssetId]);

  const handleApplyCurrentBounds = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    const bbox = [
      b.getWest().toFixed(6),
      b.getSouth().toFixed(6),
      b.getEast().toFixed(6),
      b.getNorth().toFixed(6),
    ].join(",");
    setBboxFilter(bbox);
  };

  const handleToggleTempPermitsOverlay = async () => {
    if (showTempPermitsOverlay) {
      setShowTempPermitsOverlay(false);
      setOverlayPermitsGeoJson(null);
      return;
    }
    setLoadingPermitsOverlay(true);
    try {
      const collection = await fetchPermitsGeoJson();
      setOverlayPermitsGeoJson(collection);
      setShowTempPermitsOverlay(true);
      notify(
        "success",
        `Loaded ${collection.features.length} geocoded permit(s) onto temporary graphic layer.`,
      );
    } catch (error) {
      notify(
        "error",
        error instanceof Error
          ? error.message
          : "Could not load temporary permits layer.",
      );
    } finally {
      setLoadingPermitsOverlay(false);
    }
  };

  const handleClearFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setSelectedTypeCode("all");
    setSelectedStatus("all");
    setConditionBucket("all");
    setBboxFilter(null);
    setNearbyPoint(null);
    setNearbyFeatures([]);
    setShowTempPermitsOverlay(false);
    setOverlayPermitsGeoJson(null);
    setActiveTempPermitGraphic(null);
    if (interactionMode === "nearby") {
      setInteractionMode("inspect");
    }
  };

  const handleResetView = () => {
    mapRef.current?.flyTo({
      center: [DEFAULT_VIEWPORT.longitude, DEFAULT_VIEWPORT.latitude],
      zoom: DEFAULT_VIEWPORT.zoom,
      duration: 600,
    });
  };

  const handleRefreshAll = async () => {
    await Promise.all([loadGeoJson(), loadMetrics()]);
    if (selectedAssetId) {
      await openAssetById(selectedAssetId);
    }
  };

  const handleCreateAssetSubmit = async (input: AssetCreateInput) => {
    const created = await createAsset(input);
    setDraftCoords(null);
    setSelectedAssetId(created.id);
    setSelectedAsset(created);
    await Promise.all([
      loadGeoJson(),
      loadMetrics(),
      qc.invalidateQueries({ queryKey: ["asset-types"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "operations"] }),
      qc.invalidateQueries({ queryKey: ["metrics", "summary"] }),
    ]);
    notify("success", `Created asset ${created.asset_tag} (${created.name}).`);
  };

  const handleUpdateAssetSubmit = async (
    assetId: string,
    input: AssetUpdateInput,
  ) => {
    const updated = await updateAsset(assetId, input);
    setSelectedAsset(updated);
    await Promise.all([
      loadGeoJson(),
      loadMetrics(),
      qc.invalidateQueries({ queryKey: ["asset-types"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "operations"] }),
      qc.invalidateQueries({ queryKey: ["metrics", "summary"] }),
    ]);
    notify("success", `Updated asset ${updated.asset_tag}.`);
  };

  const handleDeleteAsset = async (asset: AssetDetail) => {
    try {
      await deleteAsset(asset.id);
      setSelectedAssetId(null);
      setSelectedAsset(null);
      await Promise.all([
        loadGeoJson(),
        loadMetrics(),
        qc.invalidateQueries({ queryKey: ["asset-types"] }),
        qc.invalidateQueries({ queryKey: ["dashboard", "operations"] }),
        qc.invalidateQueries({ queryKey: ["metrics", "summary"] }),
      ]);
      notify("success", `Deleted asset ${asset.asset_tag}.`);
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Failed to delete asset.",
      );
    }
  };

  const handleExport = async (format: "geojson" | "csv") => {
    setExporting(format);
    try {
      await downloadAssetsExport(format, activeFilters);
      notify("success", `Downloaded ${format.toUpperCase()} export.`);
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Export failed.",
      );
    } finally {
      setExporting(null);
    }
  };

  const handleOpenInOperations = useCallback(
    (target: {
      section: OperationsSection;
      assetId: string;
      assetLabel: string;
      action?: "log-inspection" | "create-work-order";
    }) => {
      const params = new URLSearchParams();
      params.set("tab", target.section);
      params.set("assetId", target.assetId);
      if (target.action) {
        params.set("action", target.action);
      }
      navigate(`/operations/list?${params.toString()}`);
    },
    [navigate],
  );

  const handleOpenPermitInPermits = useCallback(
    (permitId: string) => {
      navigate(`/permits/list?permitId=${encodeURIComponent(permitId)}`);
    },
    [navigate],
  );

  const activeAssetTypes = useMemo(
    () => assetTypes.filter((item) => item.is_active),
    [assetTypes],
  );

  if (!authUser) {
    return null;
  }

  return (
    <div className="flex flex-col">
      {/* Flat KPI Summary Bar */}
      <div className="border-b border-[var(--ui-border)] bg-[var(--ui-surface)] px-4 py-2.5 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-2 divide-y divide-[var(--ui-border)] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="px-3 py-1 first:pl-0">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Visible / Total Assets
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {geoJson.features.length}
                <span className="text-xs font-normal text-[var(--ui-ink-muted)]">
                  {" "}
                  / {metrics ? metrics.total_assets : "—"}
                </span>
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Needs Attention
              </div>
              <div className="text-sm font-semibold text-[var(--ui-danger)] tabular-nums">
                {metrics ? metrics.assets_needing_attention : "—"}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Avg Condition
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {metrics?.average_condition_score !== null &&
                metrics?.average_condition_score !== undefined
                  ? `${metrics.average_condition_score.toFixed(2)} / 5`
                  : "—"}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Open Work Orders
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {metrics
                  ? metrics.work_orders.open + metrics.work_orders.in_progress
                  : "—"}
                {metrics && metrics.work_orders.overdue > 0 && (
                  <span className="ui-badge-danger ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold">
                    {metrics.work_orders.overdue} overdue
                  </span>
                )}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Open Est. Cost
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {metrics
                  ? `$${metrics.work_orders.total_open_estimated_cost.toLocaleString()}`
                  : "—"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Map Workspace */}
      <div className="relative flex h-[calc(100vh-134px)] min-h-[560px] w-full overflow-hidden bg-slate-100">
        {/* Collapsible Left Spatial & Filter Panel */}
        {sidebarOpen && (
          <aside className="flex w-72 shrink-0 flex-col border-r border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 uppercase">
                <Filter className="h-3.5 w-3.5 text-slate-500" />
                Filters &amp; Spatial Tools
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title="Collapse sidebar"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-4">
              {/* Search */}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Search Tag or Name
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="e.g. HYD-001 or Campbell..."
                    className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {/* Asset Types */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">
                    Asset Type
                  </span>
                  {selectedTypeCode !== "all" && (
                    <button
                      type="button"
                      onClick={() => setSelectedTypeCode("all")}
                      className="text-[11px] text-sky-700 hover:underline"
                    >
                      All
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTypeCode("all")}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      selectedTypeCode === "all"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    All Types
                  </button>
                  {activeAssetTypes.map((type) => {
                    const active = selectedTypeCode === type.code;
                    return (
                      <button
                        key={type.id}
                        type="button"
                        onClick={() =>
                          setSelectedTypeCode(active ? "all" : type.code)
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: type.color }}
                        />
                        {type.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Status & Condition */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Status
                  </label>
                  <select
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All</option>
                    <option value="active">Active</option>
                    <option value="needs_repair">Needs Repair</option>
                    <option value="out_of_service">Out of Service</option>
                    <option value="retired">Retired</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Condition
                  </label>
                  <select
                    value={conditionBucket}
                    onChange={(e) =>
                      setConditionBucket(e.target.value as ConditionBucket)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All</option>
                    <option value="poor">Poor (1–2)</option>
                    <option value="fair">Fair (3)</option>
                    <option value="good">Good (4–5)</option>
                  </select>
                </div>
              </div>

              {/* Spatial BBox Filter */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-xs font-semibold text-slate-800">
                  Viewport Spatial Filter
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleApplyCurrentBounds}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {bboxFilter ? "Update View BBox" : "Filter to View"}
                  </button>
                  {bboxFilter && (
                    <button
                      type="button"
                      onClick={() => setBboxFilter(null)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {bboxFilter && (
                  <div className="text-[11px] text-sky-700">
                    Active PostGIS ST_Intersects bbox filter
                  </div>
                )}
              </div>

              {/* Nearby Search */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Crosshair className="h-3.5 w-3.5 text-sky-600" />
                    Nearby Search
                  </span>
                  <select
                    value={nearbyRadiusM}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setNearbyRadiusM(next);
                      if (nearbyPoint) {
                        void runNearbyLookup(
                          nearbyPoint[0],
                          nearbyPoint[1],
                          next,
                        );
                      }
                    }}
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
                  >
                    <option value={100}>100 m</option>
                    <option value={250}>250 m</option>
                    <option value={500}>500 m</option>
                    <option value={1000}>1000 m</option>
                  </select>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setInteractionMode((prev) =>
                        prev === "nearby" ? "inspect" : "nearby",
                      )
                    }
                    className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      interactionMode === "nearby"
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {interactionMode === "nearby"
                      ? "Click Map Point..."
                      : "Pick Search Center"}
                  </button>
                  {nearbyPoint && (
                    <button
                      type="button"
                      onClick={() => {
                        setNearbyPoint(null);
                        setNearbyFeatures([]);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {loadingNearby ? (
                  <p className="text-[11px] text-slate-500">
                    Querying ST_DWithin...
                  </p>
                ) : nearbyPoint ? (
                  nearbyFeatures.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No assets within {nearbyRadiusM} m.
                    </p>
                  ) : (
                    <ul className="max-h-40 space-y-1 overflow-y-auto">
                      {nearbyFeatures.map((feat) => (
                        <li key={feat.properties.id}>
                          <button
                            type="button"
                            onClick={() => {
                              mapRef.current?.flyTo({
                                center: feat.geometry.coordinates,
                                zoom: 16,
                                duration: 500,
                              });
                              void openAssetById(feat.properties.id);
                            }}
                            className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left text-[11px] hover:bg-sky-50"
                          >
                            <span className="truncate font-medium text-slate-800">
                              {feat.properties.asset_tag} ·{" "}
                              {feat.properties.name}
                            </span>
                            <span className="ml-2 shrink-0 font-mono text-sky-700">
                              {feat.properties.distance_m?.toFixed(0)}m
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Runs PostGIS ST_DWithin meter-radius search around a clicked
                    point.
                  </p>
                )}
              </div>

              {/* Temporary Permits Overlay (No GIS Assets Created) */}
              <div className="ui-panel space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ui-ink)]">
                    <FileText className="h-3.5 w-3.5 text-[var(--ui-accent-text)]" />
                    Temp Permits Graphic
                  </span>
                  <button
                    type="button"
                    disabled={loadingPermitsOverlay}
                    onClick={() => void handleToggleTempPermitsOverlay()}
                    className={`px-2.5 py-1 text-[11px] ${
                      showTempPermitsOverlay
                        ? "ui-btn-primary"
                        : "ui-btn-secondary"
                    }`}
                  >
                    {loadingPermitsOverlay
                      ? "Loading..."
                      : showTempPermitsOverlay
                        ? "Hide Layer"
                        : "Show Permits"}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--ui-ink-muted)]">
                  Draws geocoded permits as a transient overlay without creating
                  GIS assets.
                </p>
              </div>

              {/* Export Controls (RBAC-gated) */}
              {canExportData && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Download className="h-3.5 w-3.5 text-slate-500" />
                    Export Filtered Assets
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={exporting !== null}
                      onClick={() => void handleExport("geojson")}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {exporting === "geojson" ? "Exporting..." : "GeoJSON"}
                    </button>
                    <button
                      type="button"
                      disabled={exporting !== null}
                      onClick={() => void handleExport("csv")}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {exporting === "csv" ? "Exporting..." : "CSV"}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset All Filters
              </button>
            </div>
          </aside>
        )}

        {/* Map Canvas Container */}
        <div className="relative flex-1">
          <div ref={mapContainerRef} className="h-full w-full" />

          {/* Top-Left Floating Map Toolbar */}
          <div className="pointer-events-none absolute top-3 left-3 right-14 z-10 flex flex-wrap items-center gap-2">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-800 shadow-sm backdrop-blur hover:bg-white"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" />
                Filters
              </button>
            )}

            <div className="pointer-events-auto inline-flex rounded-lg border border-slate-200 bg-white/95 p-0.5 shadow-sm backdrop-blur">
              <button
                type="button"
                onClick={() => setColorMode("type")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  colorMode === "type"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Layers className="h-3 w-3" />
                By Type
              </button>
              <button
                type="button"
                onClick={() => setColorMode("condition")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  colorMode === "condition"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                By Condition
              </button>
            </div>

            <div className="pointer-events-auto inline-flex rounded-lg border border-slate-200 bg-white/95 p-0.5 shadow-sm backdrop-blur">
              <button
                type="button"
                onClick={() => setBasemapTheme("dark")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  basemapTheme === "dark"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Dark
              </button>
              <button
                type="button"
                onClick={() => setBasemapTheme("street")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  basemapTheme === "street"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Street
              </button>
              <button
                type="button"
                onClick={() => setBasemapTheme("light")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  basemapTheme === "light"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Light
              </button>
            </div>

            {canWriteAssets && (
              <button
                type="button"
                onClick={() =>
                  setInteractionMode((prev) =>
                    prev === "place" ? "inspect" : "place",
                  )
                }
                className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm transition ${
                  interactionMode === "place"
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-slate-200 bg-white/95 text-slate-900 hover:bg-white"
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                {interactionMode === "place"
                  ? "Click Map to Place (Esc to cancel)"
                  : "Place Asset"}
              </button>
            )}

            <button
              type="button"
              onClick={handleResetView}
              title="Reset Roanoke viewport"
              className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white"
            >
              <Navigation className="h-3.5 w-3.5" />
              Roanoke
            </button>

            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              title="Refresh map & metrics"
              className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingMapData ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          {/* Interactive Mode Banner */}
          {interactionMode !== "inspect" && (
            <div className="pointer-events-none absolute top-14 left-1/2 z-10 -translate-x-1/2">
              <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-4 py-1.5 text-xs font-medium text-sky-900 shadow-md">
                <MapPin className="h-3.5 w-3.5 text-sky-600" />
                <span>
                  {interactionMode === "place"
                    ? "Click anywhere on the map to place the new asset"
                    : `Click anywhere on the map to search within ${nearbyRadiusM} m`}
                </span>
                <button
                  type="button"
                  onClick={() => setInteractionMode("inspect")}
                  className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3 w-3" /> Cancel
                </button>
              </div>
            </div>
          )}

          {/* Bottom-Left Legend */}
          <div className="pointer-events-auto absolute bottom-3 left-3 z-10 max-w-[230px] rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
            <div className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
              {colorMode === "condition" ? "Condition Score" : "Asset Types"}
            </div>
            <div className="space-y-1">
              {colorMode === "condition"
                ? CONDITION_LEGEND.map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center gap-2 text-[11px] text-slate-700"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-slate-200"
                        style={{ backgroundColor: item.color }}
                      />
                      <span>{item.label}</span>
                    </div>
                  ))
                : activeAssetTypes.map((type) => (
                    <div
                      key={type.id}
                      className="flex items-center justify-between gap-2 text-[11px] text-slate-700"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-slate-200"
                          style={{ backgroundColor: type.color }}
                        />
                        <span className="truncate">{type.label}</span>
                      </div>
                      <span className="font-mono text-[10px] text-slate-400">
                        {type.asset_count}
                      </span>
                    </div>
                  ))}
            </div>
            <div className="mt-2 border-t border-[var(--ui-border)] pt-1.5 text-[10px] text-[var(--ui-ink-muted)]">
              Halo = attention needed · Blue pin = temp permit graphic
            </div>
          </div>

          {/* Floating Temporary Permit Graphic Card */}
          {activeTempPermitGraphic && (
            <div className="pointer-events-auto absolute right-3 bottom-12 z-20 w-80 rounded-xl border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] p-4 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="ui-badge-accent inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase">
                    Temp Permit Graphic · No Asset
                  </span>
                  <div className="mt-1 text-sm font-bold text-[var(--ui-ink)] tabular-nums">
                    {activeTempPermitGraphic.permit_number}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTempPermitGraphic(null)}
                  title="Clear temporary permit graphic"
                  className="rounded p-1 text-[var(--ui-ink-muted)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-1 text-xs font-semibold text-[var(--ui-ink)]">
                {activeTempPermitGraphic.title}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ui-ink-secondary)]">
                {activeTempPermitGraphic.permit_subtype_name} ·{" "}
                {activeTempPermitGraphic.status.replaceAll("_", " ")}
              </div>
              {activeTempPermitGraphic.site_address && (
                <div className="mt-1 text-[11px] text-[var(--ui-ink-secondary)]">
                  {activeTempPermitGraphic.site_address}
                </div>
              )}
              <div className="ui-badge-accent mt-2 rounded px-2 py-1 text-[11px] tabular-nums">
                X: {activeTempPermitGraphic.longitude.toFixed(6)} · Y:{" "}
                {activeTempPermitGraphic.latitude.toFixed(6)}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenPermitInPermits(activeTempPermitGraphic.id)
                  }
                  className="ui-btn-primary flex-1 px-3 py-1.5 text-xs"
                >
                  Open in Permits
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTempPermitGraphic(null)}
                  className="ui-btn-secondary px-3 py-1.5 text-xs"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Slide-over Asset Detail Drawer */}
        {(selectedAsset || loadingDetail) && (
          <AssetDetailDrawer
            asset={selectedAsset}
            loading={loadingDetail}
            currentUser={authUser}
            onClose={() => {
              setSelectedAssetId(null);
              setSelectedAsset(null);
            }}
            onEditAsset={(asset) => {
              setFormMode("edit");
              setEditingAsset(asset);
              setDraftCoords(null);
              setFormModalOpen(true);
            }}
            onDeleteAsset={handleDeleteAsset}
            onOpenInOperations={handleOpenInOperations}
          />
        )}
      </div>

      {/* Create / Edit Asset Modal */}
      <AssetFormModal
        isOpen={formModalOpen}
        mode={formMode}
        assetTypes={assetTypes}
        initialCoords={draftCoords}
        initialAsset={editingAsset}
        onClose={() => {
          setFormModalOpen(false);
          setDraftCoords(null);
          setEditingAsset(null);
        }}
        onCreate={handleCreateAssetSubmit}
        onUpdate={handleUpdateAssetSubmit}
      />
    </div>
  );
}
