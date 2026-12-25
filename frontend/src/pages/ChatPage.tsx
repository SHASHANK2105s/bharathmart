import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MessageCircle, Send, Paperclip, Search, PhoneCall, CheckCheck, Check, FileText, ArrowLeft } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { useSeo } from "../utils/useSeo";

interface ChatConversation {
  id: string;
  sellerId: string;
  productId?: string | null;
  unreadCount?: number;
  seller: { id: string; companyName: string; city?: string | null; verificationStatus?: string };
  product?: { id: string; name: string; priceFixed?: number | null; priceMin?: number | null } | null;
  participants?: Array<{ userId: string; user: { id: string; name: string } }>;
  messages?: Array<{ text?: string | null; createdAt: string }>;
}

interface ChatMsg {
  id: string;
  conversationId: string;
  senderId: string;
  text?: string | null;
  attachmentUrl?: string | null;
  attachmentType?: "IMAGE" | "PDF" | null;
  cardType?: string | null;
  cardPayload?: Record<string, any> | null;
  deliveredAt?: string | null;
  readAt?: string | null;
  createdAt: string;
  sender: { id: string; name: string };
}

export default function ChatPage() {
  useSeo({ title: "Messages & Buyer-Seller Chat", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [searchParams] = useSearchParams();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [callbacks, setCallbacks] = useState<any[]>([]);
  const [viewMode, setViewMode] = useState<"chat" | "callbacks">("chat");
  const [text, setText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<any[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const selectedConv = conversations.find((c) => c.id === selectedId) || null;

  async function loadConversations() {
    try {
      const { data } = await api.get<ChatConversation[]>("/chat/conversations");
      setConversations(data);
      if (!selectedId && data.length > 0) {
        setSelectedId(data[0].id);
      }
    } catch {
      // ignore
    }
  }

  async function loadMessages(convId: string) {
    try {
      const { data } = await api.get<ChatMsg[]>(`/chat/conversations/${convId}/messages`);
      setMessages(data);
      await api.post(`/chat/conversations/${convId}/read`).catch(() => {});
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)));
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!user) return;
    const targetSellerId = searchParams.get("sellerId");
    const targetBuyerUserId = searchParams.get("buyerUserId");
    const targetProductId = searchParams.get("productId") || undefined;

    if (targetSellerId || targetBuyerUserId) {
      api
        .post("/chat/conversations", {
          sellerId: targetSellerId || undefined,
          buyerUserId: targetBuyerUserId || undefined,
          productId: targetProductId,
        })
        .then((res) => {
          setSelectedId(res.data.id);
          loadConversations();
        })
        .catch(() => loadConversations());
    } else {
      loadConversations();
    }

    api
      .get("/chat/callback-requests")
      .then((res) => setCallbacks(res.data || []))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!selectedId) return;
    loadMessages(selectedId);
    const timer = setInterval(() => loadMessages(selectedId), 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get("/chat/search", { params: { q: searchQuery.trim() } })
        .then((res) => setSearchHits(res.data || []))
        .catch(() => setSearchHits([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !text.trim()) return;
    setSending(true);
    setError("");
    try {
      const { data } = await api.post<ChatMsg>(`/chat/conversations/${selectedId}/messages`, {
        text: text.trim(),
      });
      setMessages((prev) => [...prev, data]);
      setText("");
      loadConversations();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function attachFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    setUploading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const up = await api.post<{ url: string; type: "IMAGE" | "PDF" }>("/chat/attachments", fd);
      const { data } = await api.post<ChatMsg>(`/chat/conversations/${selectedId}/messages`, {
        text: text.trim() || undefined,
        attachmentUrl: up.data.url,
        attachmentType: up.data.type,
      });
      setMessages((prev) => [...prev, data]);
      setText("");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not attach file (JPEG/PNG/WEBP/PDF under 10MB).");
    } finally {
      setUploading(false);
    }
  }

  async function shareProductCard() {
    if (!selectedId || !selectedConv?.product) return;
    setSending(true);
    try {
      const { data } = await api.post<ChatMsg>(`/chat/conversations/${selectedId}/messages`, {
        text: `Shared product reference: ${selectedConv.product.name}`,
        cardType: "PRODUCT_CARD",
        cardPayload: {
          productId: selectedConv.product.id,
          name: selectedConv.product.name,
          price: selectedConv.product.priceFixed ?? selectedConv.product.priceMin ?? null,
        },
      });
      setMessages((prev) => [...prev, data]);
    } catch {
      // ignore
    } finally {
      setSending(false);
    }
  }

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-gray-500">Please sign in to access BharathMart Buyer-Seller Messaging.</p>
        <Link to="/login" className="btn-primary inline-block text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Link to={user.role === "SELLER" ? "/dashboard/seller" : "/dashboard/buyer"} className="btn-glass p-2">
            <ArrowLeft size={16} />
          </Link>
          <div>
            <h1 className="font-display font-bold text-xl flex items-center gap-2">
              <MessageCircle size={20} className="text-brand-blue" /> Buyer-Seller Trade Messenger
            </h1>
            <p className="text-xs text-gray-500">Real-time business chat, spec attachments, and consented callback requests</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setViewMode("chat")}
            className={viewMode === "chat" ? "tab-glass-active" : "tab-glass"}
          >
            Conversations ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode("callbacks")}
            className={viewMode === "callbacks" ? "tab-glass-active" : "tab-glass"}
          >
            Callback Requests ({callbacks.length})
          </button>
        </div>
      </div>

      {viewMode === "callbacks" ? (
        <div className="card p-5 space-y-3">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <PhoneCall size={15} className="text-emerald-600" /> Consented Callback Requests
          </h2>
          {callbacks.length === 0 ? (
            <p className="text-xs text-gray-500">No callback requests yet.</p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {callbacks.map((cb) => (
                <div key={cb.id} className="p-3.5 rounded-xl bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 text-xs space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-bold">{cb.seller?.companyName || cb.buyerName}</span>
                    <span className="px-2 py-0.5 rounded-full bg-brand-blue/15 text-brand-blue text-[10px] font-bold">
                      {cb.status}
                    </span>
                  </div>
                  <p className="text-gray-500">Phone: <span className="font-mono">{cb.buyerPhone}</span></p>
                  {cb.product?.name && <p className="text-brand-blue">Item: {cb.product.name}</p>}
                  <p className="text-gray-500">Slot: {cb.preferredSlot || "Anytime"}</p>
                  {cb.notes && <p className="italic text-gray-500">{cb.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 min-h-[560px]">
          {/* Left Thread List */}
          <div className="md:col-span-4 card p-3 flex flex-col gap-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search message history..."
                className="input-glass w-full pl-8 text-xs"
              />
            </div>

            {searchHits.length > 0 && (
              <div className="p-2 rounded-xl bg-brand-blue/10 border border-brand-blue/20 space-y-1.5 max-h-40 overflow-y-auto">
                <p className="text-[10px] font-bold uppercase text-brand-blue">Search Matches</p>
                {searchHits.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(m.conversationId);
                      setSearchQuery("");
                    }}
                    className="w-full text-left p-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-white/10 text-xs"
                  >
                    <p className="font-semibold truncate">{m.conversation?.seller?.companyName}</p>
                    <p className="text-gray-600 dark:text-gray-300 truncate">{m.text}</p>
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-1.5">
              {conversations.map((conv) => {
                const active = conv.id === selectedId;
                const peerLabel =
                  user.role === "SELLER"
                    ? conv.participants?.[0]?.user?.name || "Buyer"
                    : conv.seller?.companyName || "Seller";
                const lastMsg = conv.messages?.[0];
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedId(conv.id)}
                    className={`w-full text-left p-3 rounded-xl border transition ${
                      active
                        ? "bg-brand-blue/15 border-brand-blue/40"
                        : "bg-black/5 dark:bg-white/5 border-transparent hover:border-black/15"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs truncate">{peerLabel}</span>
                      {(conv.unreadCount || 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-brand-blue text-white text-[10px] font-bold">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    {conv.product?.name && (
                      <p className="text-[11px] text-brand-blue truncate mt-0.5">{conv.product.name}</p>
                    )}
                    <p className="text-[11px] text-gray-500 truncate mt-0.5">
                      {lastMsg?.text || "No messages yet"}
                    </p>
                  </button>
                );
              })}
              {conversations.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-8">
                  No active conversations yet. Start a chat from any product page or seller storefront.
                </p>
              )}
            </div>
          </div>

          {/* Right Conversation Thread */}
          <div className="md:col-span-8 card p-4 flex flex-col justify-between">
            {selectedConv ? (
              <>
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/10 dark:border-white/10">
                  <div>
                    <p className="font-bold text-sm">
                      {user.role === "SELLER"
                        ? selectedConv.participants?.[0]?.user?.name || "Buyer"
                        : selectedConv.seller.companyName}
                    </p>
                    {selectedConv.product && (
                      <Link
                        to={`/products/${selectedConv.product.id}`}
                        className="text-xs text-brand-blue hover:underline"
                      >
                        Product: {selectedConv.product.name}
                      </Link>
                    )}
                  </div>
                  {selectedConv.product && (
                    <button type="button" onClick={shareProductCard} className="btn-glass text-xs">
                      Share Product Card
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto py-4 space-y-2.5 max-h-[420px]">
                  {messages.map((m) => {
                    const mine = m.senderId === user.id;
                    return (
                      <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1.5 ${
                            mine
                              ? "bg-brand-blue text-white"
                              : "bg-black/5 dark:bg-white/10 text-brand-text dark:text-dark-text"
                          }`}
                        >
                          {!mine && <p className="text-[10px] font-bold opacity-75">{m.sender.name}</p>}
                          {m.text && <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>}
                          {m.cardType === "PRODUCT_CARD" && m.cardPayload && (
                            <div className="p-2 rounded-lg bg-black/15 text-[11px]">
                              <p className="font-bold">{m.cardPayload.name}</p>
                              {m.cardPayload.price && <p>Listed Price: ₹{Number(m.cardPayload.price).toLocaleString("en-IN")}</p>}
                            </div>
                          )}
                          {m.attachmentUrl && (
                            m.attachmentType === "PDF" ? (
                              <a
                                href={m.attachmentUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 underline font-semibold"
                              >
                                <FileText size={13} /> View PDF Attachment
                              </a>
                            ) : (
                              <img
                                src={m.attachmentUrl}
                                alt="Chat attachment"
                                className="max-h-44 rounded-lg border border-white/20"
                              />
                            )
                          )}
                          <div className="flex items-center justify-end gap-1 text-[10px] opacity-75">
                            <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                            {mine && (m.readAt ? <CheckCheck size={12} /> : <Check size={12} />)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={endRef} />
                </div>

                {error && <p className="text-xs text-brand-red mb-2">{error}</p>}

                <form onSubmit={sendMessage} className="flex items-center gap-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="btn-glass p-2.5 cursor-pointer shrink-0" title="Attach image or spec PDF">
                    <Paperclip size={15} />
                    <input type="file" accept="image/*,.pdf" className="hidden" onChange={attachFile} disabled={uploading} />
                  </label>
                  <input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Type message, technical query, or negotiation note..."
                    className="input-glass flex-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={sending || !text.trim()}
                    className="btn-primary text-xs px-4 py-2.5 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Send size={14} />
                    <span>Send</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-gray-400">
                Select a conversation on the left to view messages.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
