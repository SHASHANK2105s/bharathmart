import { FormEvent, useEffect, useState } from "react";
import { FolderTree } from "lucide-react";
import { api } from "../../api/client";
import { Category } from "../../types";
import { Pill, TextAction, RowIcon } from "./shared";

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
  const [editing, setEditing] = useState<Set<string>>(new Set());

  function load() {
    api.get("/categories").then((res) => setCategories(res.data));
  }

  useEffect(load, []);

  function toggleEdit(id: string) {
    setEditing((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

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
    toggleEdit(id);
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

  function CategoryRow({ c, sub }: { c: Category; sub?: boolean }) {
    const isEditing = editing.has(c.id);
    return (
      <div className={sub ? "" : "card p-4"}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {!sub && (
              <RowIcon className="bg-brand-blue/10 text-brand-blue">
                <FolderTree size={16} />
              </RowIcon>
            )}
            {isEditing ? (
              <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                <input
                  autoFocus
                  value={renaming[c.id] ?? c.name}
                  onChange={(e) => setRenaming((r) => ({ ...r, [c.id]: e.target.value }))}
                  className="input-glass text-sm py-1.5 px-2 flex-1"
                />
                <Pill variant="success" onClick={() => rename(c.id)} disabled={!renaming[c.id] || renaming[c.id] === c.name}>
                  Save
                </Pill>
              </div>
            ) : (
              <p className="font-semibold text-sm truncate">{c.name}</p>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {!isEditing && (
              <Pill variant="primary" onClick={() => toggleEdit(c.id)}>
                Edit
              </Pill>
            )}
            <TextAction variant="danger" onClick={() => remove(c.id)}>
              Delete
            </TextAction>
          </div>
        </div>
        {!sub && c.children && c.children.length > 0 && (
          <div className="mt-3 pl-4 border-l-2 border-white/50 space-y-2">
            {c.children.map((child) => (
              <CategoryRow key={child.id} c={child} sub />
            ))}
          </div>
        )}
      </div>
    );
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
          <CategoryRow key={c.id} c={c} />
        ))}
        {categories.length === 0 && <p className="text-sm text-gray-400">No categories yet.</p>}
      </div>
    </div>
  );
}
