import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Loader2, MapPin, Search, X } from "lucide-react";
import { geocodeAddressMapbox } from "../../api/permitting";
import { MAPBOX_ACCESS_TOKEN } from "../../config/map";
import type { MapboxGeocodeCandidate } from "../../types/permitting";

export interface GeocodedLocationValue {
  site_address: string;
  mapbox_place_name: string | null;
  mapbox_feature_id: string | null;
  longitude: number | null;
  latitude: number | null;
}

interface MapboxAddressGeocoderProps {
  value: GeocodedLocationValue;
  onChange: (next: GeocodedLocationValue) => void;
}

export function MapboxAddressGeocoder({
  value,
  onChange,
}: MapboxAddressGeocoderProps) {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState(value.site_address);
  const [candidates, setCandidates] = useState<MapboxGeocodeCandidate[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const [showManualCoords, setShowManualCoords] = useState(false);

  const skipNextLookupRef = useRef(false);

  useEffect(() => {
    setQuery(value.site_address);
  }, [value.site_address]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!MAPBOX_ACCESS_TOKEN) return;

    if (skipNextLookupRef.current) {
      skipNextLookupRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setCandidates([]);
      setLoading(false);
      setGeocodeError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setGeocodeError(null);
      void geocodeAddressMapbox(trimmed, controller.signal)
        .then((results) => {
          setCandidates(results);
          setActiveIndex(results.length > 0 ? 0 : -1);
          setDropdownOpen(true);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setCandidates([]);
          setGeocodeError(
            err instanceof Error ? err.message : "Address lookup failed",
          );
        })
        .finally(() => {
          setLoading(false);
        });
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleSelectCandidate = (candidate: MapboxGeocodeCandidate) => {
    skipNextLookupRef.current = true;
    setQuery(candidate.place_name);
    setCandidates([]);
    setDropdownOpen(false);
    setActiveIndex(-1);
    setGeocodeError(null);
    onChange({
      site_address: candidate.place_name,
      mapbox_place_name: candidate.place_name,
      mapbox_feature_id: candidate.id,
      longitude: Number(candidate.longitude.toFixed(6)),
      latitude: Number(candidate.latitude.toFixed(6)),
    });
  };

  const handleInputChange = (nextText: string) => {
    setQuery(nextText);
    onChange({
      ...value,
      site_address: nextText,
    });
  };

  const handleClear = () => {
    skipNextLookupRef.current = true;
    setQuery("");
    setCandidates([]);
    setDropdownOpen(false);
    setGeocodeError(null);
    onChange({
      site_address: "",
      mapbox_place_name: null,
      mapbox_feature_id: null,
      longitude: null,
      latitude: null,
    });
  };

  const handleCoordChange = (axis: "lon" | "lat", raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange({
        ...value,
        longitude: axis === "lon" ? null : value.longitude,
        latitude: axis === "lat" ? null : value.latitude,
      });
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    onChange({
      ...value,
      longitude: axis === "lon" ? parsed : value.longitude,
      latitude: axis === "lat" ? parsed : value.latitude,
    });
  };

  const hasCoords = value.longitude !== null && value.latitude !== null;

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="block text-xs font-semibold text-slate-700"
        >
          Site Address (Mapbox Geocoder)
        </label>
        <button
          type="button"
          onClick={() => setShowManualCoords((prev) => !prev)}
          className="text-[11px] font-medium text-sky-700 hover:text-sky-900"
        >
          {showManualCoords ? "Hide X/Y inputs" : "Edit X/Y manually"}
        </button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={dropdownOpen && candidates.length > 0}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => {
            if (candidates.length > 0) setDropdownOpen(true);
          }}
          onKeyDown={(e) => {
            if (!dropdownOpen || candidates.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((prev) =>
                prev < candidates.length - 1 ? prev + 1 : 0,
              );
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((prev) =>
                prev > 0 ? prev - 1 : candidates.length - 1,
              );
            } else if (e.key === "Enter" && activeIndex >= 0) {
              e.preventDefault();
              handleSelectCandidate(candidates[activeIndex]);
            } else if (e.key === "Escape") {
              setDropdownOpen(false);
            }
          }}
          placeholder={
            MAPBOX_ACCESS_TOKEN
              ? "Search Roanoke street address (e.g. 215 Church Ave SW)..."
              : "Enter site address (set VITE_MAPBOX_ACCESS_TOKEN for autocomplete)..."
          }
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-16 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 focus:outline-none"
        />

        <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
          {loading && (
            <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
          )}
          {(query || hasCoords) && (
            <button
              type="button"
              onClick={handleClear}
              title="Clear address and coordinates"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {dropdownOpen && candidates.length > 0 && (
          <ul
            id={listboxId}
            role="listbox"
            className="absolute z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
          >
            {candidates.map((candidate, index) => {
              const isHighlighted = index === activeIndex;
              return (
                <li
                  key={candidate.id}
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectCandidate(candidate);
                  }}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={`cursor-pointer px-3 py-2 text-xs transition ${
                    isHighlighted
                      ? "bg-sky-50 text-sky-900"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">
                        {candidate.short_address}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {candidate.place_name}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-400">
                      {candidate.longitude.toFixed(4)},{" "}
                      {candidate.latitude.toFixed(4)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!MAPBOX_ACCESS_TOKEN && (
        <div className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Mapbox token not set (<code>VITE_MAPBOX_ACCESS_TOKEN</code>). You
            can still type an address and enter X/Y coordinates manually.
          </span>
        </div>
      )}

      {geocodeError && (
        <div className="text-[11px] text-rose-600">{geocodeError}</div>
      )}

      {hasCoords && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-purple-200 bg-purple-50/70 px-2.5 py-1.5 text-[11px] text-purple-900">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-purple-600" />
          <span className="font-medium">Geocoded Coordinates:</span>
          <span className="font-mono">
            X (Lon): {value.longitude!.toFixed(6)} · Y (Lat):{" "}
            {value.latitude!.toFixed(6)}
          </span>
        </div>
      )}

      {showManualCoords && (
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div>
            <label className="block text-[11px] font-medium text-slate-600">
              Longitude (X)
            </label>
            <input
              type="number"
              step="any"
              min={-180}
              max={180}
              value={value.longitude ?? ""}
              onChange={(e) => handleCoordChange("lon", e.target.value)}
              placeholder="-79.941400"
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600">
              Latitude (Y)
            </label>
            <input
              type="number"
              step="any"
              min={-90}
              max={90}
              value={value.latitude ?? ""}
              onChange={(e) => handleCoordChange("lat", e.target.value)}
              placeholder="37.271000"
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
            />
          </div>
        </div>
      )}
    </div>
  );
}
