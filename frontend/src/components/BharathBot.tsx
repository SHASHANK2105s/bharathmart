import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  MessageSquare,
  X,
  Send,
  Sparkles,
  Bot,
  User,
  Zap,
  ShoppingCart,
  Phone,
  MessageCircle,
  ExternalLink,
  ChevronDown,
  Maximize2,
  Minimize2,
  Trash2,
  Mic,
  MicOff,
  ShieldCheck,
  Package,
} from "lucide-react";
import { api } from "../api/client";
import { useCartStore } from "../store/cartStore";
import { getProductImageUrl, handleProductImageError } from "../utils/productImage";
import { useAuthStore } from "../store/authStore";

interface ChatMessage {
  id: string;
  sender: "user" | "bot";
  text: string;
  timestamp: string;
  suggestedQuestions?: string[];
  actions?: {
    type: "ADD_TO_CART" | "BUY_NOW" | "REQUEST_QUOTE" | "WHATSAPP" | "CALL" | "VIEW_PRODUCT";
    label: string;
    payload?: any;
  }[];
  productContext?: {
    id: string;
    name: string;
    image?: string;
    price?: number | null;
    moq?: number;
    sellerName?: string;
  };
}

export default function BharathBot() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const addToCart = useCartStore((state) => state.add);

  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [activeProduct, setActiveProduct] = useState<any>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasUnread, setHasUnread] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Detect if user is on a product detail page: /products/:id
  const isProductPage = location.pathname.startsWith("/products/");
  const currentProductId = isProductPage ? location.pathname.split("/products/")[1]?.split("?")[0] : null;

  // Listen for global open event (e.g. from ProductDetail "Ask AI Doubt Solver" button)
  useEffect(() => {
    const handleOpenEvent = () => setIsOpen(true);
    window.addEventListener("open-bharathbot", handleOpenEvent);
    return () => window.removeEventListener("open-bharathbot", handleOpenEvent);
  }, []);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Load product context when URL changes
  useEffect(() => {
    if (!currentProductId) {
      setActiveProduct(null);
      return;
    }

    api
      .get<{ product: any }>(`/products/${currentProductId}`)
      .then((res) => {
        const prod = res.data.product;
        if (prod) {
          setActiveProduct(prod);
          // If chat is open, surface a welcome message for this product
          if (isOpen && messages.length === 0) {
            loadInitialProductGreeting(prod);
          }
        }
      })
      .catch(() => undefined);
  }, [currentProductId, isOpen]);

  // Initial welcome greeting
  useEffect(() => {
    if (messages.length === 0) {
      if (activeProduct) {
        loadInitialProductGreeting(activeProduct);
      } else {
        setMessages([
          {
            id: "msg-welcome",
            sender: "bot",
            text: `**Namaste! I am BharathBot AI**, your 24/7 industrial machinery, packaging automation, and sourcing assistant.\n\n` +
              `Have doubts about any item, bulk pricing, technical specifications, or factory FAT verification on BharathMart? Ask me below!`,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            suggestedQuestions: [
              "How does BharathMart 100% Escrow protect my order?",
              "What is the difference between Wholesalers and Retailers?",
              "How do I request a custom bulk quote (RFQ)?",
              "When will my order be dispatched?",
            ],
          },
        ]);
      }
    }
  }, [isOpen, activeProduct]);

  function loadInitialProductGreeting(prod: any) {
    const formattedPrice = prod.priceFixed
      ? `₹${prod.priceFixed.toLocaleString("en-IN")}`
      : prod.priceMin
      ? `₹${prod.priceMin.toLocaleString("en-IN")}+`
      : "Wholesale Quote";

    setMessages([
      {
        id: `msg-prod-${prod.id}`,
        sender: "bot",
        text: `**Namaste! I see you are viewing ${prod.name}.**\n\n` +
          `• **Price:** ${formattedPrice}\n` +
          `• **Minimum Order:** ${prod.moq ? `${prod.moq} units` : "1 piece"}\n` +
          `• **Supplier:** ${prod.seller?.companyName || "Verified Manufacturer"}\n\n` +
          `Do you have questions about technical specifications, wholesale volume discounts, delivery time to your pincode, or GST invoices? Ask me anything!`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        productContext: {
          id: prod.id,
          name: prod.name,
          image: prod.images?.[0],
          price: prod.priceFixed ?? prod.priceMin,
          moq: prod.moq,
          sellerName: prod.seller?.companyName,
        },
        suggestedQuestions: [
          "What is the Minimum Order Quantity (MOQ)?",
          "What are the bulk volume slab discounts?",
          "Can you deliver to my pincode by tomorrow?",
          "Is this seller GST verified?",
        ],
      },
    ]);
  }

  async function handleSend(textToSend?: string) {
    const questionText = (textToSend || input).trim();
    if (!questionText || loading) return;

    const userMsgId = `user-${Date.now()}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: "user",
      text: questionText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await api.post<any>(
        "/chatbot/ask",
        {
          question: questionText,
          productId: currentProductId || activeProduct?.id || null,
          history: messages.slice(-4).map((m) => ({
            role: m.sender === "user" ? "user" : "assistant",
            content: m.text,
          })),
          userRole: user?.role,
          currentUrl: window.location.href,
        },
        { timeout: 12000 }
      );

      const data = res.data;
      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: "bot",
        text: data.reply || "I am ready to help you with any questions regarding BharathMart products.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        suggestedQuestions: data.suggestedQuestions,
        actions: data.actions,
        productContext: data.product,
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-fallback-${Date.now()}`,
          sender: "bot",
          text: `**BharathMart Sourcing Assistance:**\n\n` +
            `• **Requesting Bulk Quotes (RFQ):** Click **"Post Buy Requirement (RFQ)"** below to receive direct factory quotes within 15–30 minutes.\n` +
            `• **100% Escrow Protection:** All payments remain held in our neutral vault until you inspect the delivered goods.\n` +
            `• **Delivery & Tracking:** Orders qualify for express dispatch with live courier tracking under your Orders tab.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          suggestedQuestions: [
            "How do I request a custom bulk quote (RFQ)?",
            "What is the difference between Wholesalers and Retailers?",
            "When will my order be dispatched?",
            "How does BharathMart 100% Escrow protect my order?",
          ],
          actions: [
            {
              type: "REQUEST_QUOTE",
              label: "Post Custom Buy Requirement (RFQ)",
            },
            {
              type: "VIEW_PRODUCT",
              label: "Track Your Order",
              payload: { url: "/track-order" },
            },
          ],
        },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }

  function handleActionClick(action: any) {
    if (action.type === "ADD_TO_CART" && activeProduct) {
      addToCart(activeProduct, activeProduct.moq || 1);
      setMessages((prev) => [
        ...prev,
        {
          id: `act-${Date.now()}`,
          sender: "bot",
          text: `✅ **${activeProduct.name}** has been added to your shopping cart! You can view your cart or proceed to checkout anytime.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          actions: [
            { type: "BUY_NOW", label: "Proceed to Checkout" },
          ],
        },
      ]);
    } else if (action.type === "BUY_NOW") {
      navigate("/checkout");
      setIsOpen(false);
    } else if (action.type === "REQUEST_QUOTE") {
      navigate("/post-requirement");
      setIsOpen(false);
    } else if (action.type === "WHATSAPP" && action.payload?.url) {
      window.open(action.payload.url, "_blank", "noreferrer");
    } else if (action.type === "CALL" && action.payload?.phone) {
      window.location.href = `tel:${action.payload.phone}`;
    } else if (action.type === "VIEW_PRODUCT" && action.payload?.url) {
      navigate(action.payload.url);
      setIsOpen(false);
    }
  }

  // Voice Input Speech-To-Text (Web Speech API)
  function toggleVoiceInput() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("Voice input is not supported in this browser. Please type your question.");
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = "en-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = () => setIsListening(false);

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setInput(transcript);
          handleSend(transcript);
        }
      };

      recognition.start();
    } catch {
      setIsListening(false);
    }
  }

  // Simple Markdown-style parser for bold text and bullet points
  function renderFormattedText(content: string) {
    const lines = content.split("\n");
    return (
      <div className="space-y-1 leading-relaxed">
        {lines.map((line, idx) => {
          if (!line.trim()) return <div key={idx} className="h-1" />;

          // Process bold tokens: **text**
          const parts = line.split(/(\*\*.*?\*\*)/g);

          const formattedLine = parts.map((part, pIdx) => {
            if (part.startsWith("**") && part.endsWith("**")) {
              return (
                <strong key={pIdx} className="font-bold text-gray-900">
                  {part.slice(2, -2)}
                </strong>
              );
            }
            if (part.startsWith("~~") && part.endsWith("~~")) {
              return (
                <span key={pIdx} className="line-through text-gray-400">
                  {part.slice(2, -2)}
                </span>
              );
            }
            return part;
          });

          if (line.trim().startsWith("•")) {
            return (
              <div key={idx} className="flex items-start gap-1.5 pl-1 text-[13px]">
                <span className="text-amber-500 font-bold shrink-0">•</span>
                <span>{formattedLine}</span>
              </div>
            );
          }

          return (
            <p key={idx} className="text-[13px]">
              {formattedLine}
            </p>
          );
        })}
      </div>
    );
  }

  return (
    <>
      {/* ================= 1. FLOATING CHATBOT LAUNCHER BUTTON ================= */}
      {!isOpen && (
        <div className="fixed bottom-6 right-4 sm:right-6 z-50 flex items-center gap-3">
          {/* Tooltip Prompt */}
          <div
            onClick={() => setIsOpen(true)}
            className="hidden sm:flex items-center gap-2 py-2 px-3.5 rounded-full bg-white/95 backdrop-blur-md shadow-lg border border-amber-200/80 cursor-pointer hover:shadow-xl hover:scale-105 transition-all text-xs font-semibold text-gray-800 animate-fade-in-up select-none"
          >
            <Sparkles size={14} className="text-amber-500 animate-spin-slow" />
            <span>
              {isProductPage
                ? "Doubts about this product? Ask AI"
                : "Need sourcing help? Ask BharathBot"}
            </span>
          </div>

          {/* Trigger Button with Dynamic Golden Arc & Glowing Ring */}
          <button
            onClick={() => {
              setIsOpen(true);
              setHasUnread(false);
            }}
            className="relative w-14 h-14 rounded-full bg-gradient-to-tr from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white flex items-center justify-center shadow-2xl border-2 border-amber-400/90 hover:scale-110 active:scale-95 transition-all duration-200 group"
            aria-label="Open BharathMart AI Assistant"
          >
            {/* Glowing Ring */}
            <span className="absolute -inset-1 rounded-full bg-amber-400/30 blur-sm group-hover:bg-amber-400/50 transition duration-300" />

            {/* Icon */}
            <div className="relative flex flex-col items-center justify-center">
              <Bot size={26} className="text-white group-hover:text-amber-300 transition-colors" />
              {/* Commerce Arc underneath bot */}
              <div className="w-6 h-1 bg-amber-400 rounded-full mt-0.5" />
            </div>

            {/* Live Green Online Dot */}
            <span className="absolute top-0 right-0 w-3.5 h-3.5 bg-emerald-500 border-2 border-white rounded-full" />
          </button>
        </div>
      )}

      {/* ================= 2. MAIN CHATBOT WINDOW ================= */}
      {isOpen && (
        <div
          className={`fixed z-[60] bg-white shadow-2xl flex flex-col overflow-hidden transition-all duration-300 border border-gray-200/90 ${
            isExpanded
              ? "inset-4 sm:inset-10 rounded-2xl"
              : "bottom-4 right-4 sm:bottom-6 sm:right-6 w-[94vw] sm:w-[420px] h-[85vh] sm:h-[620px] max-h-[720px] rounded-3xl"
          }`}
        >
          {/* Top Header */}
          <div className="px-4 py-3.5 bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white flex items-center justify-between shrink-0 border-b border-gray-700">
            <div className="flex items-center gap-2.5">
              <div className="relative w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shrink-0">
                <Bot size={20} />
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border border-gray-900" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="font-extrabold text-sm text-white tracking-wide">
                    Bharath<span className="text-amber-400">Bot</span> AI
                  </h3>
                  <span className="text-[10px] bg-amber-400/20 text-amber-300 font-bold px-1.5 py-0.2 rounded border border-amber-400/30">
                    24/7
                  </span>
                </div>
                <p className="text-[11px] text-gray-300 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Instant Product & Doubt Specialist
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {/* Clear History */}
              <button
                onClick={() => setMessages([])}
                title="Clear conversation"
                className="w-8 h-8 rounded-lg hover:bg-white/10 text-gray-300 flex items-center justify-center transition-colors"
              >
                <Trash2 size={15} />
              </button>

              {/* Expand / Minimize Toggle */}
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                title={isExpanded ? "Collapse" : "Expand"}
                className="hidden sm:flex w-8 h-8 rounded-lg hover:bg-white/10 text-gray-300 items-center justify-center transition-colors"
              >
                {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>

              {/* Close Window */}
              <button
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-red-500/80 text-gray-300 hover:text-white flex items-center justify-center transition-colors"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* Active Product Context Banner (when chatting about a specific product) */}
          {activeProduct && (
            <div className="px-3.5 py-2.5 bg-amber-50/90 border-b border-amber-200/80 flex items-center gap-3 shrink-0">
              <img
                src={getProductImageUrl(activeProduct, 0)}
                alt={activeProduct.name}
                onError={(e) => handleProductImageError(e, activeProduct.category?.name, activeProduct.name)}
                className="w-10 h-10 rounded-lg object-contain bg-white border border-amber-200 shrink-0"
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-gray-900 truncate">{activeProduct.name}</p>
                <div className="flex items-center gap-2 text-[11px] text-gray-600 mt-0.5">
                  <span className="font-bold text-brand-blue">
                    {activeProduct.priceFixed
                      ? `₹${activeProduct.priceFixed.toLocaleString("en-IN")}`
                      : activeProduct.priceMin
                      ? `₹${activeProduct.priceMin.toLocaleString("en-IN")}+`
                      : "Quote Available"}
                  </span>
                  <span>•</span>
                  <span>MOQ: {activeProduct.moq || 1} units</span>
                  <span>•</span>
                  <span className="text-emerald-700 font-semibold truncate">
                    {activeProduct.seller?.companyName || "Verified Mfr"}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Chat Messages Log */}
          <div className="flex-1 p-4 overflow-y-auto space-y-4 bg-slate-50/60">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.sender === "bot" && (
                  <div className="w-7 h-7 rounded-full bg-[#0F172A] text-amber-400 flex items-center justify-center shrink-0 text-xs shadow-sm mt-0.5">
                    <Bot size={15} />
                  </div>
                )}

                <div className="max-w-[85%] sm:max-w-[78%] space-y-2">
                  <div
                    className={`p-3.5 rounded-2xl shadow-sm text-sm ${
                      msg.sender === "user"
                        ? "bg-gradient-to-r from-brand-blue to-indigo-600 text-white rounded-tr-none"
                        : "bg-white text-gray-800 border border-gray-200/80 rounded-tl-none"
                    }`}
                  >
                    {msg.sender === "user" ? (
                      <p className="leading-relaxed">{msg.text}</p>
                    ) : (
                      renderFormattedText(msg.text)
                    )}

                    <div
                      className={`text-[10px] mt-1.5 flex justify-end ${
                        msg.sender === "user" ? "text-blue-100" : "text-gray-400"
                      }`}
                    >
                      {msg.timestamp}
                    </div>
                  </div>

                  {/* Interactive Action Buttons */}
                  {msg.actions && msg.actions.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {msg.actions.map((act, aIdx) => (
                        <button
                          key={aIdx}
                          onClick={() => handleActionClick(act)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95 ${
                            act.type === "ADD_TO_CART"
                              ? "bg-[#FFD814] hover:bg-[#F7CA00] text-gray-900 border border-[#FCD200]"
                              : act.type === "BUY_NOW"
                              ? "bg-[#FFA41C] hover:bg-[#FA8900] text-gray-900 border border-[#FF8F00]"
                              : act.type === "WHATSAPP"
                              ? "bg-[#25D366] text-white hover:bg-[#20BA59]"
                              : act.type === "CALL"
                              ? "bg-blue-600 text-white hover:bg-blue-700"
                              : "bg-white border border-gray-300 text-gray-800 hover:bg-gray-50"
                          }`}
                        >
                          {act.type === "ADD_TO_CART" && <ShoppingCart size={13} />}
                          {act.type === "BUY_NOW" && <Zap size={13} className="fill-gray-900" />}
                          {act.type === "WHATSAPP" && <MessageCircle size={13} />}
                          {act.type === "CALL" && <Phone size={13} />}
                          {act.type === "VIEW_PRODUCT" && <ExternalLink size={13} />}
                          {act.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Smart Suggested Chips */}
                  {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                    <div className="pt-2">
                      <p className="text-[11px] font-semibold text-gray-500 mb-1.5 flex items-center gap-1">
                        <Sparkles size={11} className="text-amber-500" /> Suggested questions:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.suggestedQuestions.map((sug, sIdx) => (
                          <button
                            key={sIdx}
                            onClick={() => handleSend(sug)}
                            className="text-left text-xs bg-white hover:bg-amber-50 hover:border-amber-300 text-gray-700 py-1.5 px-2.5 rounded-xl border border-gray-200 transition-all shadow-xs"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {msg.sender === "user" && (
                  <div className="w-7 h-7 rounded-full bg-brand-blue text-white flex items-center justify-center shrink-0 text-xs shadow-sm mt-0.5">
                    <User size={14} />
                  </div>
                )}
              </div>
            ))}

            {/* AI Typing Indicator */}
            {loading && (
              <div className="flex gap-2.5 items-center">
                <div className="w-7 h-7 rounded-full bg-[#0F172A] text-amber-400 flex items-center justify-center shrink-0 text-xs shadow-sm">
                  <Bot size={15} />
                </div>
                <div className="p-3.5 rounded-2xl bg-white border border-gray-200 text-gray-500 rounded-tl-none flex items-center gap-2 shadow-sm">
                  <span className="text-xs font-semibold text-gray-600">Analyzing product details</span>
                  <div className="flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-bounce [animation-delay:0.2s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-bounce [animation-delay:0.4s]" />
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Escrow Trust Micro-Banner */}
          <div className="px-4 py-1.5 bg-emerald-50 border-t border-emerald-100 flex items-center justify-center gap-2 text-[11px] text-emerald-800 shrink-0">
            <ShieldCheck size={13} className="text-emerald-600 shrink-0" />
            <span>All inquiries covered by BharathMart 100% Escrow Protection</span>
          </div>

          {/* Chat Input Bar */}
          <div className="p-3 bg-white border-t border-gray-200 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  activeProduct
                    ? `Ask anything about ${activeProduct.name.slice(0, 20)}...`
                    : "Ask doubts about specs, MOQ, delivery, escrow..."
                }
                className="flex-1 text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400/80 focus:bg-white transition-all text-gray-900"
                disabled={loading}
              />

              {/* Voice Mic Button */}
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={isListening ? "Listening... click to stop" : "Voice search / ask with mic"}
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                  isListening
                    ? "bg-red-500 text-white animate-pulse"
                    : "bg-gray-100 hover:bg-gray-200 text-gray-600"
                }`}
              >
                {isListening ? <MicOff size={18} /> : <Mic size={18} />}
              </button>

              {/* Send Button */}
              <button
                type="submit"
                disabled={!input.trim() || loading}
                className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#0F172A] to-brand-blue text-amber-400 hover:text-white flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed shadow-md hover:scale-105 active:scale-95 transition-all"
              >
                <Send size={16} />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
