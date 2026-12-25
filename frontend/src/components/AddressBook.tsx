import { FormEvent, useEffect, useState } from "react";
import { MapPin, Plus, Pencil, Trash2, Check } from "lucide-react";
import { api } from "../api/client";
import { Address } from "../types";

type FormState = {
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  isDefault: boolean;
};

const EMPTY: FormState = { label: "", line1: "", line2: "", city: "", state: "", pincode: "", phone: "", isDefault: false };

// Standalone management UI (list/add/edit/delete/set-default). Also usable as
// a picker: pass `selectable` + `selectedId` + `onSelect` to let Checkout.tsx
// (B2C retail, phase 2) and the booking flow (services, phase 3) reuse this
// instead of building their own address UI.
interface AddressBookProps {
  selectable?: boolean;
  selectedId?: string | null;
  onSelect?: (address: Address) => void;
}

export default function AddressBook({ selectable, selectedId, onSelect }: AddressBookProps) {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function refresh() {
    api
      .get<Address[]>("/addresses")
      .then((res) => {
        const list = res.data || [];
        setAddresses(list);
        if (selectable && onSelect && !selectedId && list.length > 0) {
          const preferred = list.find((a) => a.isDefault) || list[0];
          onSelect(preferred);
        }
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh();
  }, []);

  function startEdit(address: Address) {
    setForm({
      label: address.label ?? "",
      line1: address.line1,
      line2: address.line2 ?? "",
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      phone: address.phone,
      isDefault: address.isDefault,
    });
    setEditing(address.id);
  }

  function startNew() {
    setForm(EMPTY);
    setEditing("new");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const cleanPin = form.pincode.trim();
    const cleanPhone = form.phone.replace(/[\s\-()]/g, "").replace(/^(?:\+?91|0)/, "");
    if (!/^[1-9]\d{5}$/.test(cleanPin)) {
      setError("Enter a valid 6-digit Indian PIN code (e.g. 560001).");
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError("Enter a valid 10-digit Indian mobile number starting with 6-9.");
      return;
    }
    const payload = { ...form, pincode: cleanPin, phone: cleanPhone };
    setSaving(true);
    try {
      if (editing === "new") {
        await api.post("/addresses", payload);
      } else if (editing) {
        await api.patch(`/addresses/${editing}`, payload);
      }
      setEditing(null);
      refresh();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't save that address — check the fields and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    await api.delete(`/addresses/${id}`);
    refresh();
  }

  async function handleSetDefault(id: string) {
    await api.patch(`/addresses/${id}`, { isDefault: true });
    refresh();
  }

  if (loading) return <p className="text-sm text-gray-400">Loading addresses…</p>;

  return (
    <div className="space-y-3">
      {addresses.map((addr) => (
        <div
          key={addr.id}
          className={`card p-4 flex items-start justify-between gap-3 ${
            selectable && selectedId === addr.id ? "ring-2 ring-brand-blue" : ""
          } ${selectable ? "cursor-pointer" : ""}`}
          onClick={() => selectable && onSelect?.(addr)}
        >
          <div className="flex items-start gap-2 min-w-0">
            <MapPin size={16} className="text-brand-blue mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-semibold text-sm">{addr.label || "Address"}</p>
                {addr.isDefault && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue">
                    Default
                  </span>
                )}
              </div>
              <p className="text-sm text-brand-text/80">
                {addr.line1}
                {addr.line2 ? `, ${addr.line2}` : ""}, {addr.city}, {addr.state} - {addr.pincode}
              </p>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted">{addr.phone}</p>
            </div>
          </div>
          {!selectable && (
            <div className="flex gap-2 shrink-0">
              {!addr.isDefault && (
                <button
                  onClick={() => handleSetDefault(addr.id)}
                  className="icon-btn-glass text-gray-400 hover:text-brand-blue"
                  title="Set as default"
                >
                  <Check size={14} />
                </button>
              )}
              <button
                onClick={() => startEdit(addr)}
                className="icon-btn-glass text-gray-400 hover:text-brand-blue"
                title="Edit"
              >
                <Pencil size={14} />
              </button>
              <button
                onClick={() => handleDelete(addr.id)}
                className="icon-btn-glass text-gray-400 hover:text-brand-red"
                title="Delete"
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </div>
      ))}

      {addresses.length === 0 && editing === null && (
        <p className="text-sm text-gray-400">No saved addresses yet.</p>
      )}

      {editing === null && (
        <button onClick={startNew} className="btn-secondary text-sm inline-flex items-center gap-1.5">
          <Plus size={14} /> Add Address
        </button>
      )}

      {editing !== null && (
        <form onSubmit={handleSubmit} className="card p-4 space-y-3">
          {error && <p className="text-brand-red text-sm">{error}</p>}
          <input
            className="input-glass w-full"
            placeholder="Label (Home, Office, Warehouse…)"
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
          <input
            className="input-glass w-full"
            placeholder="Address line 1"
            required
            value={form.line1}
            onChange={(e) => setForm({ ...form, line1: e.target.value })}
          />
          <input
            className="input-glass w-full"
            placeholder="Address line 2 (optional)"
            value={form.line2}
            onChange={(e) => setForm({ ...form, line2: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              className="input-glass w-full"
              placeholder="City"
              required
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
            <input
              className="input-glass w-full"
              placeholder="State"
              required
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              className="input-glass w-full"
              placeholder="Pincode"
              required
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
            />
            <input
              className="input-glass w-full"
              placeholder="Phone"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-brand-text/80">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
            />
            Set as default address
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="btn-primary text-sm">
              {saving ? "Saving…" : "Save Address"}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="btn-secondary text-sm">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
