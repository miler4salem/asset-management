import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type { AssetSummary } from "../../types/gis";
import type {
  PermitCreateInput,
  PermitDetail,
  PermitSubtype,
  PermitUpdateInput,
} from "../../types/permitting";
import {
  MapboxAddressGeocoder,
  type GeocodedLocationValue,
} from "./MapboxAddressGeocoder";

interface PermitFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialPermit?: PermitDetail | null;
  subtypes: PermitSubtype[];
  assets: AssetSummary[];
  onClose: () => void;
  onSave: (input: PermitCreateInput | PermitUpdateInput) => Promise<void>;
}

export function PermitFormModal({
  open,
  mode,
  initialPermit = null,
  subtypes,
  assets,
  onClose,
  onSave,
}: PermitFormModalProps) {
  const activeSubtypes = subtypes.filter((s) => s.is_active);
  const subtypeOptions =
    activeSubtypes.length > 0 ? activeSubtypes : subtypes;

  const [permitSubtypeId, setPermitSubtypeId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [initialStatus, setInitialStatus] = useState<"draft" | "submitted">(
    "draft",
  );
  const [assetId, setAssetId] = useState("");
  const [squareFootage, setSquareFootage] = useState("");
  const [valuation, setValuation] = useState("");
  const [location, setLocation] = useState<GeocodedLocationValue>({
    site_address: "",
    mapbox_place_name: null,
    mapbox_feature_id: null,
    longitude: null,
    latitude: null,
  });

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === "edit" && initialPermit) {
      setPermitSubtypeId(initialPermit.permit_subtype_id);
      setTitle(initialPermit.title);
      setDescription(initialPermit.description ?? "");
      setAssetId(initialPermit.asset_id ?? "");
      setSquareFootage(
        initialPermit.square_footage !== null
          ? String(initialPermit.square_footage)
          : "",
      );
      setValuation(
        initialPermit.valuation !== null ? String(initialPermit.valuation) : "",
      );
      setLocation({
        site_address: initialPermit.site_address ?? "",
        mapbox_place_name: initialPermit.mapbox_place_name ?? null,
        mapbox_feature_id: initialPermit.mapbox_feature_id ?? null,
        longitude: initialPermit.longitude,
        latitude: initialPermit.latitude,
      });
    } else {
      setPermitSubtypeId(subtypeOptions[0]?.id ?? "");
      setTitle("");
      setDescription("");
      setInitialStatus("draft");
      setAssetId("");
      setSquareFootage("");
      setValuation("");
      setLocation({
        site_address: "",
        mapbox_place_name: null,
        mapbox_feature_id: null,
        longitude: null,
        latitude: null,
      });
    }
  }, [open, mode, initialPermit, subtypeOptions]);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!permitSubtypeId) {
      setError("Please select a permit subtype.");
      return;
    }
    if (!title.trim()) {
      setError("Permit title is required.");
      return;
    }
    if ((location.longitude === null) !== (location.latitude === null)) {
      setError("Both Longitude (X) and Latitude (Y) must be provided together.");
      return;
    }

    const parsedSqFt = squareFootage.trim() ? Number(squareFootage) : null;
    if (parsedSqFt !== null && (!Number.isFinite(parsedSqFt) || parsedSqFt < 0)) {
      setError("Square footage must be a non-negative number.");
      return;
    }

    const parsedValuation = valuation.trim() ? Number(valuation) : null;
    if (
      parsedValuation !== null &&
      (!Number.isFinite(parsedValuation) || parsedValuation < 0)
    ) {
      setError("Valuation must be a non-negative number.");
      return;
    }

    const basePayload = {
      permit_subtype_id: permitSubtypeId,
      asset_id: assetId || null,
      title: title.trim(),
      description: description.trim() || null,
      site_address: location.site_address.trim() || null,
      mapbox_place_name: location.mapbox_place_name,
      mapbox_feature_id: location.mapbox_feature_id,
      longitude: location.longitude,
      latitude: location.latitude,
      square_footage: parsedSqFt,
      valuation: parsedValuation,
    };

    setSubmitting(true);
    try {
      if (mode === "create") {
        await onSave({
          ...basePayload,
          status: initialStatus,
        });
      } else {
        await onSave(basePayload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save permit.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {mode === "create"
                ? "New Permit Application"
                : `Edit Permit ${initialPermit?.permit_number ?? ""}`}
            </h2>
            <p className="text-xs text-slate-500">
              Geocode a Roanoke site address to store X/Y coordinates—no GIS
              asset link is required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Permit Subtype *
              </label>
              <select
                value={permitSubtypeId}
                onChange={(e) => setPermitSubtypeId(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              >
                {subtypeOptions.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.permit_type_name} · {st.name} ({st.prefix})
                  </option>
                ))}
              </select>
            </div>

            {mode === "create" ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Initial Stage
                </label>
                <select
                  value={initialStatus}
                  onChange={(e) =>
                    setInitialStatus(e.target.value as "draft" | "submitted")
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                >
                  <option value="draft">Draft (edit before workflow)</option>
                  <option value="submitted">
                    Submitted (auto-create tasks &amp; fees)
                  </option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Current Status
                </label>
                <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 uppercase">
                  {initialPermit?.status.replaceAll("_", " ")}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Project / Permit Title *
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Rear Two-Story Addition or Fiber Lateral Cut"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <MapboxAddressGeocoder value={location} onChange={setLocation} />

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Square Footage
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={squareFootage}
                onChange={(e) => setSquareFootage(e.target.value)}
                placeholder="e.g. 480"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Est. Valuation ($)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={valuation}
                onChange={(e) => setValuation(e.target.value)}
                placeholder="e.g. 65000"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Optional Linked GIS Asset
              </label>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              >
                <option value="">None (Standalone Permit)</option>
                {assets.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.asset_tag} · {asset.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Scope / Notes
            </label>
            <textarea
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe proposed work, parcel context, or right-of-way impacts..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting
                ? "Saving..."
                : mode === "create"
                  ? "Create Permit"
                  : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
