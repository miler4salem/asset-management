import { Compass, Layers, MapPin, Settings2 } from "lucide-react";
import { DEFAULT_VIEWPORT, OSM_US_TILEJSON_URL } from "../config/map";
import type { AssetType } from "../types/admin";

interface MapPlaceholderProps {
  assetTypes: AssetType[];
  onGoToAdmin: () => void;
}

export function MapPlaceholder({
  assetTypes,
  onGoToAdmin,
}: MapPlaceholderProps) {
  const activeTypes = assetTypes.filter((item) => item.is_active);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                MapLibre Vector Map (Coming Next)
              </h2>
              <p className="text-sm text-slate-600">
                Centered on Roanoke, VA ({DEFAULT_VIEWPORT.longitude},{" "}
                {DEFAULT_VIEWPORT.latitude}) at zoom {DEFAULT_VIEWPORT.zoom}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToAdmin}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings2 className="h-4 w-4" />
            Back to Admin Console
          </button>
        </div>

        <div className="grid gap-6 p-6 lg:grid-cols-3">
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 lg:col-span-2">
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
              <MapPin className="mb-3 h-10 w-10 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-800">
                MapLibre GL JS Viewport Ready for Integration
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-600">
                Once the Admin Console is dialed in, this panel will mount
                MapLibre GL JS with{" "}
                <code className="rounded bg-slate-200 px-1 py-0.5 text-[11px]">
                  /api/assets/geojson
                </code>{" "}
                points styled by condition score and asset type.
              </p>
              <div className="mt-4 rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-600">
                <div>
                  <span className="font-medium text-slate-800">Basemap:</span>{" "}
                  <code className="break-all text-[11px]">{OSM_US_TILEJSON_URL}</code>
                </div>
                <div className="mt-1">
                  <span className="font-medium text-slate-800">Geometry scope:</span>{" "}
                  Point assets (EPSG:4326)
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <Layers className="h-4 w-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                Active Asset Layers ({activeTypes.length})
              </h3>
            </div>
            {activeTypes.length === 0 ? (
              <p className="text-xs text-slate-500">
                No active asset types configured yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {activeTypes.map((assetType) => (
                  <li
                    key={assetType.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white"
                        style={{ backgroundColor: assetType.color }}
                      />
                      <div>
                        <div className="text-xs font-medium text-slate-900">
                          {assetType.label}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {assetType.code} · {assetType.field_schema.length} fields
                        </div>
                      </div>
                    </div>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                      {assetType.asset_count}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
