import { FormEvent, useEffect, useState } from "react";
import { Image } from "lucide-react";
import { api } from "../../api/client";
import { PromoBanner } from "../../types";
import { Pill, TextAction, RowIcon } from "./shared";

const emptyForm = { title: "", subtitle: "", ctaText: "", ctaLink: "", imageUrl: "", badges: "" };

function toForm(b: PromoBanner) {
  return {
    title: b.title,
    subtitle: b.subtitle ?? "",
    ctaText: b.ctaText ?? "",
    ctaLink: b.ctaLink ?? "",
    imageUrl: b.imageUrl ?? "",
    badges: b.badges?.join(", ") ?? "",
  };
}

export default function PromoBannersTab() {
  const [banners, setBanners] = useState<PromoBanner[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editError, setEditError] = useState("");

  function load() {
    api.get("/promo-banners/all").then((res) => setBanners(res.data));
  }

  useEffect(load, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/promo-banners", {
        title: form.title,
        subtitle: form.subtitle || undefined,
        ctaText: form.ctaText || undefined,
        ctaLink: form.ctaLink || undefined,
        imageUrl: form.imageUrl || undefined,
        badges: form.badges ? form.badges.split(",").map((b) => b.trim()).filter(Boolean) : [],
        sortOrder: banners.length,
      });
      setForm(emptyForm);
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't create banner.");
    }
  }

  function toggleEdit(b: PromoBanner) {
    if (editing === b.id) {
      setEditing(null);
      return;
    }
    setEditing(b.id);
    setEditForm(toForm(b));
    setEditError("");
  }

  async function saveEdit(id: string) {
    setEditError("");
    try {
      await api.patch(`/promo-banners/${id}`, {
        title: editForm.title,
        subtitle: editForm.subtitle || undefined,
        ctaText: editForm.ctaText || undefined,
        ctaLink: editForm.ctaLink || undefined,
        imageUrl: editForm.imageUrl || undefined,
        badges: editForm.badges ? editForm.badges.split(",").map((b) => b.trim()).filter(Boolean) : [],
      });
      setEditing(null);
      load();
    } catch (err: any) {
      setEditError(err?.response?.data?.error || "Couldn't save changes.");
    }
  }

  async function toggleActive(banner: PromoBanner) {
    await api.patch(`/promo-banners/${banner.id}`, { isActive: !banner.isActive });
    load();
  }

  async function remove(id: string) {
    if (!confirm("Delete this banner?")) return;
    await api.delete(`/promo-banners/${id}`);
    load();
  }

  return (
    <div>
      <form onSubmit={create} className="card p-4 mb-6 grid grid-cols-1 md:grid-cols-2 gap-2">
        <input
          required
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          placeholder="Title"
          className="input-glass"
        />
        <input
          value={form.subtitle}
          onChange={(e) => setForm((f) => ({ ...f, subtitle: e.target.value }))}
          placeholder="Subtitle"
          className="input-glass"
        />
        <input
          value={form.ctaText}
          onChange={(e) => setForm((f) => ({ ...f, ctaText: e.target.value }))}
          placeholder="CTA button text"
          className="input-glass"
        />
        <input
          value={form.ctaLink}
          onChange={(e) => setForm((f) => ({ ...f, ctaLink: e.target.value }))}
          placeholder="CTA link (e.g. /search)"
          className="input-glass"
        />
        <input
          value={form.imageUrl}
          onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
          placeholder="Image URL"
          className="input-glass"
        />
        <input
          value={form.badges}
          onChange={(e) => setForm((f) => ({ ...f, badges: e.target.value }))}
          placeholder="Badges, comma-separated"
          className="input-glass"
        />
        <button type="submit" className="btn-blue text-sm py-2 px-4 md:col-span-2 justify-self-start">
          Add Banner
        </button>
        {error && <p className="text-brand-red text-xs md:col-span-2">{error}</p>}
      </form>

      <div className="space-y-3">
        {banners.map((b) => {
          const isEditing = editing === b.id;
          return (
            <div key={b.id} className="card p-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon className="bg-cyan-100 text-cyan-700">
                    <Image size={16} />
                  </RowIcon>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{b.title}</p>
                    {b.subtitle && <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate max-w-md">{b.subtitle}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Pill variant={b.isActive ? "success" : "outline"} onClick={() => toggleActive(b)}>
                    {b.isActive ? "Active" : "Inactive"}
                  </Pill>
                  <TextAction variant="primary" onClick={() => toggleEdit(b)}>
                    {isEditing ? "Cancel" : "Edit"}
                  </TextAction>
                  <TextAction variant="danger" onClick={() => remove(b.id)}>
                    Delete
                  </TextAction>
                </div>
              </div>

              {isEditing && (
                <div className="mt-3 pt-3 border-t border-white/40 grid grid-cols-1 md:grid-cols-2 gap-2">
                  <input
                    value={editForm.title}
                    onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="Title"
                    className="input-glass text-sm"
                  />
                  <input
                    value={editForm.subtitle}
                    onChange={(e) => setEditForm((f) => ({ ...f, subtitle: e.target.value }))}
                    placeholder="Subtitle"
                    className="input-glass text-sm"
                  />
                  <input
                    value={editForm.ctaText}
                    onChange={(e) => setEditForm((f) => ({ ...f, ctaText: e.target.value }))}
                    placeholder="CTA button text"
                    className="input-glass text-sm"
                  />
                  <input
                    value={editForm.ctaLink}
                    onChange={(e) => setEditForm((f) => ({ ...f, ctaLink: e.target.value }))}
                    placeholder="CTA link"
                    className="input-glass text-sm"
                  />
                  <input
                    value={editForm.imageUrl}
                    onChange={(e) => setEditForm((f) => ({ ...f, imageUrl: e.target.value }))}
                    placeholder="Image URL"
                    className="input-glass text-sm"
                  />
                  <input
                    value={editForm.badges}
                    onChange={(e) => setEditForm((f) => ({ ...f, badges: e.target.value }))}
                    placeholder="Badges, comma-separated"
                    className="input-glass text-sm"
                  />
                  <div className="md:col-span-2 flex items-center gap-3">
                    <Pill variant="success" onClick={() => saveEdit(b.id)}>
                      Save Changes
                    </Pill>
                    {editError && <p className="text-brand-red text-xs">{editError}</p>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {banners.length === 0 && <p className="text-sm text-gray-400">No promo banners yet.</p>}
      </div>
    </div>
  );
}
