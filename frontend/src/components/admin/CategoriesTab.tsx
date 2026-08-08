import { FormEvent, useEffect, useState } from "react";
import { api } from "../../api/client";
import { Category } from "../../types";

function slugify(s: string) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export default function CategoriesTab() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState<Record<string, string>>({});

  function load() {
    api.get("/categories").then((res) => setCategories(res.data));
  }

  useEffect(load, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/categories", { name, slug: slugify(name), parentId: parentId || undefined });
      setName("");
      setParentId("");
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't create category.");
    }
  }

  async function rename(id: string) {
    const newName = renaming[id];
    if (!newName || !newName.trim()) return;
    await api.patch(`/categories/${id}`, { name: newName, slug: slugify(newName) });
    setRenaming((r) => ({ ...r, [id]: "" }));
    load();
  }

  async function remove(id: string) {
    if (!confirm("Delete this category? Products in it will need to be recategorized.")) return;
    try {
      await api.delete(`/categories/${id}`);
      load();
    } catch {
      alert("Couldn't delete — it may still have products or subcategories attached.");
    }
  }

  return (
    <div>
      <form onSubmit={create} className="card p-4 mb-6 flex items-center gap-2 flex-wrap">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New category name"
          className="input-glass flex-1 min-w-[180px]"
        />
        <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="input-glass">
          <option value="">Top-level category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              Sub-category of: {c.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn-blue text-sm py-2 px-4">
          Add
        </button>
        {error && <p className="text-brand-red text-xs w-full">{error}</p>}
      </form>

      <div className="space-y-3">
        {categories.map((c) => (
          <div key={c.id} className="card p-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <input
                  value={renaming[c.id] ?? c.name}
                  onChange={(e) => setRenaming((r) => ({ ...r, [c.id]: e.target.value }))}
                  className="input-glass text-sm py-1.5 px-2 flex-1"
                />
                {renaming[c.id] && renaming[c.id] !== c.name && (
                  <button onClick={() => rename(c.id)} className="text-xs text-brand-blue font-semibold">
                    Save
                  </button>
                )}
              </div>
              <button
                onClick={() => remove(c.id)}
                className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-brand-red/50 text-brand-red font-semibold shadow-glass-sm hover:bg-brand-red hover:text-white hover:border-brand-red transition-all duration-200 shrink-0"
              >
                Delete
              </button>
            </div>
            {c.children && c.children.length > 0 && (
              <div className="mt-3 pl-4 border-l-2 border-white/50 space-y-2">
                {c.children.map((sub) => (
                  <div key={sub.id} className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                      <input
                        value={renaming[sub.id] ?? sub.name}
                        onChange={(e) => setRenaming((r) => ({ ...r, [sub.id]: e.target.value }))}
                        className="input-glass text-xs py-1.5 px-2 flex-1"
                      />
                      {renaming[sub.id] && renaming[sub.id] !== sub.name && (
                        <button onClick={() => rename(sub.id)} className="text-xs text-brand-blue font-semibold">
                          Save
                        </button>
                      )}
                    </div>
                    <button
                      onClick={() => remove(sub.id)}
                      className="text-xs py-1 px-2.5 rounded-xl bg-white/50 backdrop-blur-md border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all duration-200 shrink-0"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {categories.length === 0 && <p className="text-sm text-gray-400">No categories yet.</p>}
      </div>
    </div>
  );
}
