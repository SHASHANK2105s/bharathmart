import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { Role, User } from "../../types";

const roleFilters: (Role | "ALL")[] = ["ALL", "BUYER", "SELLER", "AGENT", "ADMIN"];

export default function UsersTab() {
  const { user: me } = useAuthStore();
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL");
  const [q, setQ] = useState("");

  function load() {
    api
      .get("/admin/users", { params: { role: roleFilter, q: q || undefined, page } })
      .then((res) => {
        setUsers(res.data.users);
        setTotal(res.data.total);
      });
  }

  useEffect(load, [roleFilter, page]);

  async function toggleBan(u: User) {
    const res = await api.patch(`/admin/users/${u.id}/ban`, { isBanned: !u.isBanned });
    setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, isBanned: res.data.isBanned } : x)));
  }

  async function changeRole(u: User, role: Role) {
    if (!confirm(`Change ${u.name}'s role to ${role}?`)) return;
    const res = await api.patch(`/admin/users/${u.id}/role`, { role });
    setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, role: res.data.role } : x)));
  }

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1.5">
          {roleFilters.map((r) => (
            <button
              key={r}
              onClick={() => {
                setRoleFilter(r);
                setPage(1);
              }}
              className={roleFilter === r ? "tab-glass-active" : "tab-glass"}
            >
              {r === "ALL" ? "All" : r.charAt(0) + r.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            load();
          }}
          className="ml-auto flex gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, email, or phone…"
            className="input-glass text-sm py-2 px-3 w-64"
          />
          <button type="submit" className="btn-blue text-xs py-2 px-4">
            Search
          </button>
        </form>
      </div>

      <div className="space-y-2">
        {users.map((u) => (
          <div key={u.id} className="card p-4 flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="font-semibold text-sm flex items-center gap-2">
                {u.name}
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue border border-brand-blue/20">
                  {u.role}
                </span>
                {u.isBanned && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-red/10 text-brand-red border border-brand-red/20">
                    Banned
                  </span>
                )}
              </p>
              <p className="text-xs text-gray-500">
                {u.email} {u.phone ? `· ${u.phone}` : ""}
                {u.createdAt ? ` · joined ${new Date(u.createdAt).toLocaleDateString("en-IN")}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={u.role}
                onChange={(e) => changeRole(u, e.target.value as Role)}
                disabled={u.id === me?.id}
                className="input-glass text-xs py-1.5 px-2 disabled:opacity-50"
              >
                {(["BUYER", "SELLER", "AGENT", "ADMIN"] as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button
                onClick={() => toggleBan(u)}
                disabled={u.id === me?.id}
                className={`text-xs py-1.5 px-3 rounded-xl backdrop-blur-md border font-semibold shadow-glass-sm transition-all duration-200 disabled:opacity-50 ${
                  u.isBanned
                    ? "bg-white/50 border-green-300 text-green-700 hover:bg-green-600 hover:text-white"
                    : "bg-white/50 border-brand-red/50 text-brand-red hover:bg-brand-red hover:text-white"
                }`}
              >
                {u.isBanned ? "Unban" : "Ban"}
              </button>
            </div>
          </div>
        ))}
        {users.length === 0 && <p className="text-sm text-gray-400">No users match this filter.</p>}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-gray-300/60 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="text-xs text-gray-500">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-gray-300/60 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
