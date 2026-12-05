import { useState, type FormEvent } from "react";
import {
  Award,
  Building2,
  Link2,
  Plus,
  Search,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import {
  createLicense,
  createPerson,
  createPersonLicense,
  deleteLicense,
  deletePerson,
  deletePersonLicense,
} from "../../api/permitting";
import type {
  HolderRole,
  License,
  LicenseStatus,
  PartyType,
  Person,
  PersonLicense,
} from "../../types/permitting";

interface PartiesLicensesPanelProps {
  people: Person[];
  licenses: License[];
  personLicenses: PersonLicense[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function PartiesLicensesPanel({
  people,
  licenses,
  personLicenses,
  canManage,
  onRefresh,
  onNotify,
}: PartiesLicensesPanelProps) {
  const [search, setSearch] = useState("");
  const [partyFormOpen, setPartyFormOpen] = useState(false);
  const [licenseFormOpen, setLicenseFormOpen] = useState(false);
  const [linkFormOpen, setLinkFormOpen] = useState(false);

  // Party form
  const [partyType, setPartyType] = useState<PartyType>("individual");
  const [fullName, setFullName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [mailingAddress, setMailingAddress] = useState("");
  const [savingParty, setSavingParty] = useState(false);

  // License form
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseType, setLicenseType] = useState("Class A Contractor");
  const [issuingAuthority, setIssuingAuthority] = useState("Virginia DPOR");
  const [issuedDate, setIssuedDate] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus>("active");
  const [savingLicense, setSavingLicense] = useState(false);

  // Person-License link form
  const [linkPersonId, setLinkPersonId] = useState("");
  const [linkLicenseId, setLinkLicenseId] = useState("");
  const [holderRole, setHolderRole] = useState<HolderRole>("primary_holder");
  const [savingLink, setSavingLink] = useState(false);

  const q = search.trim().toLowerCase();
  const filteredPeople = q
    ? people.filter(
        (p) =>
          p.display_name.toLowerCase().includes(q) ||
          (p.email ?? "").toLowerCase().includes(q),
      )
    : people;
  const filteredLicenses = q
    ? licenses.filter(
        (l) =>
          l.license_number.toLowerCase().includes(q) ||
          l.license_type.toLowerCase().includes(q),
      )
    : licenses;

  const handleCreateParty = async (e: FormEvent) => {
    e.preventDefault();
    setSavingParty(true);
    try {
      await createPerson({
        party_type: partyType,
        full_name: fullName.trim() || null,
        organization_name: orgName.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        mailing_address: mailingAddress.trim() || null,
      });
      setPartyFormOpen(false);
      setFullName("");
      setOrgName("");
      setEmail("");
      setPhone("");
      setMailingAddress("");
      await onRefresh();
      onNotify("success", "Created party record.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not create party.",
      );
    } finally {
      setSavingParty(false);
    }
  };

  const handleCreateLicense = async (e: FormEvent) => {
    e.preventDefault();
    setSavingLicense(true);
    try {
      await createLicense({
        license_number: licenseNumber.trim(),
        license_type: licenseType.trim(),
        issuing_authority: issuingAuthority.trim() || null,
        issued_date: issuedDate || null,
        expiration_date: expirationDate,
        status: licenseStatus,
      });
      setLicenseFormOpen(false);
      setLicenseNumber("");
      await onRefresh();
      onNotify("success", "Created trade/contractor license.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not create license.",
      );
    } finally {
      setSavingLicense(false);
    }
  };

  const handleCreateLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!linkPersonId || !linkLicenseId) return;
    setSavingLink(true);
    try {
      await createPersonLicense({
        person_id: linkPersonId,
        license_id: linkLicenseId,
        holder_role: holderRole,
      });
      setLinkFormOpen(false);
      await onRefresh();
      onNotify("success", "Linked license to party.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not link license.",
      );
    } finally {
      setSavingLink(false);
    }
  };

  const handleDeleteParty = async (id: string) => {
    try {
      await deletePerson(id);
      await onRefresh();
      onNotify("success", "Party deleted.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not delete party.",
      );
    }
  };

  const handleDeleteLicense = async (id: string) => {
    try {
      await deleteLicense(id);
      await onRefresh();
      onNotify("success", "License deleted.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not delete license.",
      );
    }
  };

  const handleDeleteLink = async (id: string) => {
    try {
      await deletePersonLicense(id);
      await onRefresh();
      onNotify("success", "License link removed.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not remove license link.",
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter people, organizations, or license numbers..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
          />
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPartyFormOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Party
            </button>
            <button
              type="button"
              onClick={() => setLicenseFormOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Award className="h-3.5 w-3.5 text-amber-600" />
              Add License
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkPersonId(people[0]?.id ?? "");
                setLinkLicenseId(licenses[0]?.id ?? "");
                setLinkFormOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Link2 className="h-3.5 w-3.5 text-sky-600" />
              Link Holder
            </button>
          </div>
        )}
      </div>

      {partyFormOpen && canManage && (
        <form
          onSubmit={(e) => void handleCreateParty(e)}
          className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/40 p-4"
        >
          <div className="text-xs font-semibold text-slate-800">
            New External Party (Applicant / Owner / Contractor / Engineer)
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Party Type
              </label>
              <select
                value={partyType}
                onChange={(e) => setPartyType(e.target.value as PartyType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="individual">Individual</option>
                <option value="organization">Organization</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Full Name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Jordan Smith"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Organization Name
              </label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Valley Mechanical LLC"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Mailing Address
              </label>
              <input
                type="text"
                value={mailingAddress}
                onChange={(e) => setMailingAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPartyFormOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingParty}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {savingParty ? "Saving..." : "Save Party"}
            </button>
          </div>
        </form>
      )}

      {licenseFormOpen && canManage && (
        <form
          onSubmit={(e) => void handleCreateLicense(e)}
          className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4"
        >
          <div className="text-xs font-semibold text-slate-800">
            New Standalone Trade / Contractor License
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                License Number *
              </label>
              <input
                type="text"
                required
                value={licenseNumber}
                onChange={(e) => setLicenseNumber(e.target.value)}
                placeholder="e.g. VA-DPOR-2705-55501"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                License Type *
              </label>
              <input
                type="text"
                required
                value={licenseType}
                onChange={(e) => setLicenseType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Issuing Authority
              </label>
              <input
                type="text"
                value={issuingAuthority}
                onChange={(e) => setIssuingAuthority(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Issued Date
              </label>
              <input
                type="date"
                value={issuedDate}
                onChange={(e) => setIssuedDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Expiration Date *
              </label>
              <input
                type="date"
                required
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Status
              </label>
              <select
                value={licenseStatus}
                onChange={(e) =>
                  setLicenseStatus(e.target.value as LicenseStatus)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="active">Active</option>
                <option value="expired">Expired</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLicenseFormOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingLicense}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {savingLicense ? "Saving..." : "Save License"}
            </button>
          </div>
        </form>
      )}

      {linkFormOpen && canManage && (
        <form
          onSubmit={(e) => void handleCreateLink(e)}
          className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4"
        >
          <div className="text-xs font-semibold text-slate-800">
            Link Party to License (`person_licenses`)
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Party *
              </label>
              <select
                required
                value={linkPersonId}
                onChange={(e) => setLinkPersonId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name} ({p.party_type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                License *
              </label>
              <select
                required
                value={linkLicenseId}
                onChange={(e) => setLinkLicenseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {licenses.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.license_number} · {l.license_type}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Holder Role
              </label>
              <select
                value={holderRole}
                onChange={(e) => setHolderRole(e.target.value as HolderRole)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="primary_holder">Primary Holder</option>
                <option value="qualifier">Qualifier</option>
                <option value="authorized_agent">Authorized Agent</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLinkFormOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingLink}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {savingLink ? "Linking..." : "Save Link"}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* People Directory */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">
              External Parties ({filteredPeople.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {filteredPeople.map((person) => (
              <div
                key={person.id}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <div className="flex items-start gap-2.5">
                  {person.party_type === "organization" ? (
                    <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                  ) : (
                    <UserIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  )}
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {person.display_name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {[person.email, person.phone].filter(Boolean).join(" · ") ||
                        "No contact info"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {person.license_count} license(s)
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteParty(person.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete party"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filteredPeople.length === 0 && (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No matching parties.
              </div>
            )}
          </div>
        </div>

        {/* Licenses & Holder Links */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Licenses ({filteredLicenses.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100">
              {filteredLicenses.map((lic) => (
                <div
                  key={lic.id}
                  className="flex items-start justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {lic.license_number}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          lic.is_currently_valid
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-rose-200 bg-rose-50 text-rose-700"
                        }`}
                      >
                        {lic.is_currently_valid ? "Valid" : lic.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600">
                      {lic.license_type} · Expires {lic.expiration_date}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteLicense(lic.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete license"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {filteredLicenses.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  No matching licenses.
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Authorized License Links ({personLicenses.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100">
              {personLicenses.map((pl) => (
                <div
                  key={pl.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">
                      {pl.person_display_name}
                    </span>{" "}
                    <span className="text-slate-500">
                      ({pl.holder_role.replaceAll("_", " ")})
                    </span>
                    <div className="font-mono text-[11px] text-slate-600">
                      {pl.license_number} · {pl.license_type}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteLink(pl.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Remove link"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
