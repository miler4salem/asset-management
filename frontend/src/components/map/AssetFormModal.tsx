import { useEffect, useMemo, useState, type FormEvent } from "react";
import { MapPin, X } from "lucide-react";
import { DEFAULT_VIEWPORT } from "../../config/map";
import type { AssetType } from "../../types/admin";
import type {
  AssetCreateInput,
  AssetDetail,
  AssetStatus,
  AssetUpdateInput,
} from "../../types/gis";

interface AssetFormModalProps {
  isOpen: boolean;
  mode: "create" | "edit";
  assetTypes: AssetType[];
  initialCoords?: [number, number] | null;
  initialAsset?: AssetDetail | null;
  onClose: () => void;
  onCreate: (input: AssetCreateInput) => Promise<void>;
  onUpdate: (assetId: string, input: AssetUpdateInput) => Promise<void>;
}

const STATUS_OPTIONS: Array<{ value: AssetStatus; label: string }> = [
  { value: "active", label: "Active" },
  { value: "needs_repair", label: "Needs Repair" },
  { value: "out_of_service", label: "Out of Service" },
  { value: "retired", label: "Retired" },
];

export function AssetFormModal({
  isOpen,
  mode,
  assetTypes,
  initialCoords,
  initialAsset,
  onClose,
  onCreate,
  onUpdate,
}: AssetFormModalProps) {
  const activeTypes = useMemo(
    () => assetTypes.filter((item) => item.is_active),
    [assetTypes],
  );

  const [assetTypeId, setAssetTypeId] = useState("");
  const [name, setName] = useState("");
  const [assetTag, setAssetTag] = useState("");
  const [status, setStatus] = useState<AssetStatus>("active");
  const [installDate, setInstallDate] = useState("");
  const [longitude, setLongitude] = useState("");
  const [latitude, setLatitude] = useState("");
  const [attributeValues, setAttributeValues] = useState<Record<string, unknown>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedType = useMemo(
    () => assetTypes.find((item) => item.id === assetTypeId) ?? null,
    [assetTypes, assetTypeId],
  );

  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    if (mode === "edit" && initialAsset) {
      setAssetTypeId(initialAsset.asset_type.id);
      setName(initialAsset.name);
      setAssetTag(initialAsset.asset_tag);
      setStatus(initialAsset.status);
      setInstallDate(initialAsset.install_date ?? "");
      setLongitude(initialAsset.longitude.toFixed(6));
      setLatitude(initialAsset.latitude.toFixed(6));
      setAttributeValues({ ...initialAsset.attributes });
    } else {
      const defaultType = activeTypes[0] ?? assetTypes[0];
      setAssetTypeId(defaultType?.id ?? "");
      setName("");
      setAssetTag("");
      setStatus("active");
      setInstallDate("");
      setLongitude(
        initialCoords
          ? initialCoords[0].toFixed(6)
          : DEFAULT_VIEWPORT.longitude.toFixed(6),
      );
      setLatitude(
        initialCoords
          ? initialCoords[1].toFixed(6)
          : DEFAULT_VIEWPORT.latitude.toFixed(6),
      );
      setAttributeValues({});
    }
  }, [isOpen, mode, initialAsset, initialCoords, activeTypes, assetTypes]);

  if (!isOpen) return null;

  const handleFieldChange = (key: string, value: unknown) => {
    setAttributeValues((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!assetTypeId) {
      setError("Please select an asset type.");
      return;
    }
    if (!name.trim()) {
      setError("Asset name is required.");
      return;
    }

    const lonNum = Number(longitude);
    const latNum = Number(latitude);
    if (
      !Number.isFinite(lonNum) ||
      !Number.isFinite(latNum) ||
      lonNum < -180 ||
      lonNum > 180 ||
      latNum < -90 ||
      latNum > 90
    ) {
      setError("Valid WGS84 longitude and latitude coordinates are required.");
      return;
    }

    const builtAttributes: Record<string, unknown> = { ...attributeValues };
    if (selectedType) {
      for (const field of selectedType.field_schema) {
        const raw = attributeValues[field.key];
        if (field.type === "boolean") {
          builtAttributes[field.key] = Boolean(raw);
          continue;
        }
        if (field.type === "number") {
          if (raw === undefined || raw === null || String(raw).trim() === "") {
            if (field.required) {
              setError(`Field "${field.label}" is required.`);
              return;
            }
            delete builtAttributes[field.key];
          } else {
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) {
              setError(`Field "${field.label}" must be a valid number.`);
              return;
            }
            builtAttributes[field.key] = parsed;
          }
          continue;
        }
        const strVal =
          raw === undefined || raw === null ? "" : String(raw).trim();
        if (!strVal) {
          if (field.required) {
            setError(`Field "${field.label}" is required.`);
            return;
          }
          delete builtAttributes[field.key];
        } else {
          builtAttributes[field.key] = strVal;
        }
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        asset_tag: assetTag.trim() || null,
        asset_type_id: assetTypeId,
        name: name.trim(),
        status,
        install_date: installDate || null,
        attributes: builtAttributes,
        longitude: lonNum,
        latitude: latNum,
      };
      if (mode === "edit" && initialAsset) {
        await onUpdate(initialAsset.id, payload);
      } else {
        await onCreate(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save asset.");
    } finally {
      setSubmitting(false);
    }
  };

  const selectableTypes =
    mode === "edit" && selectedType && !selectedType.is_active
      ? [selectedType, ...activeTypes]
      : activeTypes.length > 0
        ? activeTypes
        : assetTypes;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
              <MapPin className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {mode === "edit" && initialAsset
                  ? `Edit ${initialAsset.asset_tag}`
                  : "Place New Asset"}
              </h3>
              <p className="text-xs text-slate-500">
                Point geometry (EPSG:4326) stored in PostGIS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 overflow-y-auto px-6 py-5"
        >
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Asset Type *
              </label>
              <select
                value={assetTypeId}
                onChange={(e) => {
                  const nextTypeId = e.target.value;
                  setAssetTypeId(nextTypeId);
                  if (mode === "create") {
                    setAttributeValues({});
                  } else {
                    const nextType = assetTypes.find((t) => t.id === nextTypeId);
                    const allowedKeys = new Set(
                      nextType?.field_schema.map((f) => f.key) ?? [],
                    );
                    setAttributeValues((prev) =>
                      Object.fromEntries(
                        Object.entries(prev).filter(([k]) => allowedKeys.has(k)),
                      ),
                    );
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                required
              >
                {selectableTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} ({t.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Status *
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AssetStatus)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Asset Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Campbell Ave & 2nd St Hydrant"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Asset Tag
              </label>
              <input
                type="text"
                value={assetTag}
                onChange={(e) => setAssetTag(e.target.value.toUpperCase())}
                placeholder={mode === "create" ? "Auto-generated" : ""}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Longitude *
              </label>
              <input
                type="number"
                step="0.000001"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-slate-900 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Latitude *
              </label>
              <input
                type="number"
                step="0.000001"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-slate-900 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Install Date
              </label>
              <input
                type="date"
                value={installDate}
                onChange={(e) => setInstallDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          {selectedType && selectedType.field_schema.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-3 flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: selectedType.color }}
                />
                <h4 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                  {selectedType.label} Attributes
                </h4>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {selectedType.field_schema.map((field) => {
                  const val = attributeValues[field.key];
                  if (field.type === "boolean") {
                    return (
                      <label
                        key={field.key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 sm:col-span-2"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) =>
                            handleFieldChange(field.key, e.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span>{field.label}</span>
                      </label>
                    );
                  }

                  return (
                    <div key={field.key}>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {field.label}
                        {field.required ? " *" : ""}
                      </label>
                      <input
                        type={
                          field.type === "number"
                            ? "number"
                            : field.type === "date"
                              ? "date"
                              : "text"
                        }
                        step={field.type === "number" ? "any" : undefined}
                        value={
                          val === undefined || val === null ? "" : String(val)
                        }
                        onChange={(e) =>
                          handleFieldChange(field.key, e.target.value)
                        }
                        required={field.required}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting
                ? "Saving..."
                : mode === "edit"
                  ? "Save Asset"
                  : "Create Asset"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
