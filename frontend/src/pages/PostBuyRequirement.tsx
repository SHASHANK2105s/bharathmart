import { FormEvent, useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { Category } from "../types";

export default function PostBuyRequirement() {
  const { user } = useAuthStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("");
  const [budget, setBudget] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  useEffect(() => {
    api.get("/categories").then((res) => setCategories(res.data));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setStatus("sending");
    try {
      await api.post("/inquiries/buy-requirements", { categoryId, description, quantity, budget });
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <p className="text-gray-500">Please log in as a buyer to post a requirement.</p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-12">
      <h1 className="font-display font-bold text-2xl mb-1">Post Your Requirement</h1>
      <p className="text-sm text-gray-500 mb-6">Tell us what you need — sellers matching your category will respond.</p>

      {status === "sent" ? (
        <div className="card p-8 text-center">
          <p className="text-brand-blue font-semibold">Your requirement has been posted!</p>
          <p className="text-sm text-gray-500 mt-1">Sellers in this category can now respond with quotes.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="card p-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Category</label>
            <select
              required
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="input-glass w-full"
            >
              <option value="">Select a category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">What do you need?</label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe your requirement in detail"
              className="input-glass w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Quantity (e.g. 500 units)"
              className="input-glass"
            />
            <input
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Budget (optional)"
              className="input-glass"
            />
          </div>
          {status === "error" && <p className="text-brand-red text-xs">Something went wrong. Please try again.</p>}
          <button type="submit" disabled={status === "sending"} className="btn-primary w-full">
            {status === "sending" ? "Posting..." : "Post Requirement"}
          </button>
        </form>
      )}
    </div>
  );
}
