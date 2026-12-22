import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { api } from "../api/client";
import { Notification } from "../types";

export default function NotificationBell({ buttonClassName }: { buttonClassName?: string } = {}) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  function load() {
    api
      .get("/notifications")
      .then((res) => {
        setNotifications(res.data?.notifications || []);
        setUnreadCount(res.data?.unreadCount || 0);
      })
      .catch(() => {
        /* ignore offline or unauthenticated bell poll errors */
      });
  }

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  async function openNotification(n: Notification) {
    try {
      if (!n.read) {
        await api.patch(`/notifications/${n.id}/read`);
        load();
      }
    } catch {
      /* ignore transient notification read error */
    }
    setOpen(false);
    if (n.link) navigate(n.link);
  }

  async function markAllRead() {
    try {
      await api.patch("/notifications/read-all");
      load();
    } catch {
      /* ignore transient mark-all error */
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={buttonClassName || "icon-btn-glass relative text-slate-500 hover:text-brand-blue"}
        title="Notifications"
        aria-label="Notifications"
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 bg-brand-red text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto card p-2 z-50 shadow-glass-hover">
          <div className="flex items-center justify-between px-2 py-1.5">
            <p className="font-semibold text-sm">Notifications</p>
            {unreadCount > 0 && (
              <button onClick={markAllRead} className="text-xs text-brand-blue hover:underline">
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 && (
            <p className="text-xs text-gray-400 px-2 py-4 text-center">You're all caught up.</p>
          )}
          {notifications.map((n) => (
            <button
              key={n.id}
              onClick={() => openNotification(n)}
              className={`w-full text-left px-2 py-2 rounded-lg text-xs hover:bg-white/60 transition ${
                n.read ? "text-gray-400" : "text-brand-text dark:text-dark-text font-medium bg-brand-blue/5"
              }`}
            >
              <p>{n.message}</p>
              <p className="text-[10px] text-gray-400 mt-0.5">{new Date(n.createdAt).toLocaleString("en-IN")}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
