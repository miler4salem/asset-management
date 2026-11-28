import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type {
  AssetType,
  AssetTypeInput,
  FieldDataType,
  FieldSchemaItem,
  GeometryType,
} from "../../types/admin";

interface AssetTypeModalProps {
  isOpen: boolean;
  initialData: AssetType | null;
  onClose: () => void;
  onSubmit: (input: AssetTypeInput) => Promise<void>;
}

const COLOR_PRESETS = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#0ea5e9",
  "#6366f1",
  "#ec4899",
  "#14b8a6",
  "#64748b",
];

function slugifyCode(text: string): string {
  return text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function slugifyKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

interface EditableFieldRow extends FieldSchemaItem {
  _id: string;
  keyManuallyEdited: boolean;
}

export function AssetTypeModal({
  isOpen,
  initialData,
  onClose,
  onSubmit,
}: AssetTypeModalProps) {
  const isEditing = initialData !== null;

  const [label, setLabel] = useState("");
  const [code, setCode] = useState("");
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [geometryType, setGeometryType] = useState<GeometryType>("Point");
  const [color, setColor] = useState("#0ea5e9");
  const [isActive, setIsActive] = useState(true);
  const [fields, setFields] = useState<EditableFieldRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialData) {
      setLabel(initialData.label);
      setCode(initialData.code);
      setCodeManuallyEdited(true);
      setDescription(initialData.description ?? "");
      setGeometryType(initialData.geometry_type);
      setColor(initialData.color);
      setIsActive(initialData.is_active);
      setFields(
        initialData.field_schema.map((field, index) => ({
          ...field,
          _id: `${field.key}-${index}`,
          keyManuallyEdited: true,
        })),
      );
    } else {
      setLabel("");
      setCode("");
      setCodeManuallyEdited(false);
      setDescription("");
      setGeometryType("Point");
      setColor("#0ea5e9");
      setIsActive(true);
      setFields([]);
    }
  }, [isOpen, initialData]);

  if (!isOpen) return null;

  const handleLabelChange = (value: string) => {
    setLabel(value);
    if (!isEditing && !codeManuallyEdited) {
      setCode(slugifyCode(value));
    }
  };

  const handleAddField = () => {
    setFields((prev) => [
      ...prev,
      {
        _id: crypto.randomUUID(),
        key: "",
        label: "",
        type: "text",
        required: false,
        keyManuallyEdited: false,
      },
    ]);
  };

  const handleFieldChange = (
    rowId: string,
    patch: Partial<EditableFieldRow>,
  ) => {
    setFields((prev) =>
      prev.map((row) => {
        if (row._id !== rowId) return row;
        const next = { ...row, ...patch };
        if (
          patch.label !== undefined &&
          !row.keyManuallyEdited &&
          patch.key === undefined
        ) {
          next.key = slugifyKey(patch.label);
        }
        return next;
      }),
    );
  };

  const handleRemoveField = (rowId: string) => {
    setFields((prev) => prev.filter((row) => row._id !== rowId));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedLabel = label.trim();
    const normalizedCode = slugifyCode(code);

    if (!trimmedLabel) {
      setError("Label is required.");
      return;
    }
    if (!normalizedCode) {
      setError("Code is required (letters, numbers, and underscores).");
      return;
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(color.trim())) {
      setError("Color must be a 6-digit hex code such as #0ea5e9.");
      return;
    }

    const sanitizedFields: FieldSchemaItem[] = [];
    const seenKeys = new Set<string>();

    for (let index = 0; index < fields.length; index++) {
      const row = fields[index];
      const fLabel = row.label.trim();
      const fKey = slugifyKey(row.key || row.label);
      if (!fLabel || !fKey) {
        setError(`Custom field #${index + 1} needs both a label and a key.`);
        return;
      }
      if (seenKeys.has(fKey)) {
        setError(`Duplicate custom field key "${fKey}". Keys must be unique.`);
        return;
      }
      seenKeys.add(fKey);
      sanitizedFields.push({
        key: fKey,
        label: fLabel,
        type: row.type,
        required: row.required,
      });
    }

    setSubmitting(true);
    try {
      await onSubmit({
        code: normalizedCode,
        label: trimmedLabel,
        description: description.trim() || null,
        geometry_type: geometryType,
        color: color.trim().toLowerCase(),
        field_schema: sanitizedFields,
        is_active: isActive,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save asset type.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-type-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="asset-type-modal-title"
              className="text-lg font-semibold text-slate-900"
            >
              {isEditing ? `Edit "${initialData.label}"` : "Create Asset Type"}
            </h2>
            <p className="text-xs text-slate-500">
              Defines marker appearance and custom JSONB fields stored on{" "}
              <code>gis.asset_types</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5">
          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Display Label *
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => handleLabelChange(e.target.value)}
                placeholder="e.g. Park Bench"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Type Code *
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => {
                  setCodeManuallyEdited(true);
                  setCode(e.target.value.toUpperCase());
                }}
                placeholder="e.g. PARK_BENCH"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-slate-900 focus:outline-none"
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief operational notes about this asset category..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Geometry Type
              </label>
              <select
                value={geometryType}
                onChange={(e) =>
                  setGeometryType(e.target.value as GeometryType)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              >
                <option value="Point">Point (v0 Active)</option>
                <option value="LineString">LineString (Future)</option>
                <option value="Polygon">Polygon (Future)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Marker Color *
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : "#0ea5e9"}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-9 w-11 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                />
                <input
                  type="text"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-28 rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm focus:border-slate-900 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1">
                  {COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setColor(preset)}
                      title={preset}
                      className={`h-5 w-5 rounded-full border ${
                        color.toLowerCase() === preset
                          ? "border-slate-900 ring-2 ring-slate-300"
                          : "border-white"
                      }`}
                      style={{ backgroundColor: preset }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div>
              <div className="text-sm font-medium text-slate-800">
                Active Asset Type
              </div>
              <div className="text-xs text-slate-500">
                Archived types stay on historical records but are hidden from
                new asset pickers.
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              {isActive ? "Active" : "Archived"}
            </label>
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Custom Attribute Fields ({fields.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Stored in <code>field_schema</code> JSONB and rendered on
                  asset forms.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddField}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Field
              </button>
            </div>

            {fields.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500">
                No custom fields defined yet. Click <strong>Add Field</strong>{" "}
                to capture type-specific attributes (e.g. Flow PSI, Wattage,
                Material).
              </div>
            ) : (
              <div className="space-y-2">
                {fields.map((row) => (
                  <div
                    key={row._id}
                    className="grid items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-[1.2fr_1fr_110px_auto_auto]"
                  >
                    <input
                      type="text"
                      value={row.label}
                      onChange={(e) =>
                        handleFieldChange(row._id, { label: e.target.value })
                      }
                      placeholder="Field label"
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={row.key}
                      onChange={(e) =>
                        handleFieldChange(row._id, {
                          key: e.target.value,
                          keyManuallyEdited: true,
                        })
                      }
                      placeholder="field_key"
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-slate-900 focus:outline-none"
                    />
                    <select
                      value={row.type}
                      onChange={(e) =>
                        handleFieldChange(row._id, {
                          type: e.target.value as FieldDataType,
                        })
                      }
                      className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                    >
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="boolean">Yes / No</option>
                      <option value="date">Date</option>
                    </select>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={row.required}
                        onChange={(e) =>
                          handleFieldChange(row._id, {
                            required: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                      Req
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRemoveField(row._id)}
                      title="Remove field"
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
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
                : isEditing
                  ? "Save Changes"
                  : "Create Asset Type"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
