import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Search,
  User as UserIcon,
  LogOut,
  Heart,
  ShoppingCart,
  Camera,
  Menu,
  ChevronDown,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  Award,
  Sparkles,
  ArrowRight,
  Factory,
  Layers,
  Flame,
  Wrench,
  ChevronRight,
  MessageCircle,
  Smartphone,
  GitCompare,
  Globe2,
  Package,
  Calculator,
  Mic,
  MicOff,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";
import { useCompareStore } from "../store/compareStore";
import { api } from "../api/client";
import { Category } from "../types";
import { MACHINERY_CATEGORIES, TECHNOPAC_COMPANY } from "../data/technopacData";
import NotificationBell from "./NotificationBell";
import PrimeBadge from "./PrimeBadge";
import LocationSelector from "./LocationSelector";
import LanguageToggle from "./LanguageToggle";
import VisualSearchModal from "./VisualSearchModal";
import SearchAutocomplete from "./SearchAutocomplete";
import ThemeToggle from "./ThemeToggle";
import BharathMartLogo from "./BharathMartLogo";

export default function Header() {
  const [query, setQuery] = useState("");
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [lensOpen, setLensOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [productsDropdownOpen, setProductsDropdownOpen] = useState(false);
  const [aboutDropdownOpen, setAboutDropdownOpen] = useState(false);
  const [portalsDropdownOpen, setPortalsDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  const cartCloseTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartOpenTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartRef = useRef<HTMLDivElement>(null);
  const productsMenuRef = useRef<HTMLDivElement>(null);
  const aboutMenuRef = useRef<HTMLDivElement>(null);
  const portalsMenuRef = useRef<HTMLDivElement>(null);

  const navigate = useNavigate();
  const { user, login, logout } = useAuthStore();
  const [switchingRole, setSwitchingRole] = useState(false);

  async function handleSwitchRole(targetRole: "BUYER" | "SELLER") {
    if (!user) return;
    setSwitchingRole(true);
    try {
      const res = await api.post("/auth/switch-role", {
        role: targetRole,
        companyName: user.name ? `${user.name}'s Store` : "My Business",
      });
      login(res.data.user, res.data.token, res.data.refreshToken);
      if (targetRole === "SELLER") {
        navigate("/dashboard/seller?tab=products");
      } else {
        navigate("/dashboard/buyer");
      }
    } catch {
      if (targetRole === "SELLER") {
        navigate("/dashboard/buyer?tab=products");
      } else {
        navigate("/dashboard/buyer");
      }
    } finally {
      setSwitchingRole(false);
    }
  }

  const cartItems = useCartStore((state) => state.items);
  const cartCount = useCartStore((state) => state.totalItems());
  const compareCount = useCompareStore((state) => state.items.length);
  const { t } = useTranslation();

  useEffect(() => {
    api.get<Category[]>("/categories").then((res) => setCategories(res.data)).catch(() => {});
  }, []);

  // Click outside to close dropdowns
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (productsMenuRef.current && !productsMenuRef.current.contains(e.target as Node)) {
        setProductsDropdownOpen(false);
      }
      if (aboutMenuRef.current && !aboutMenuRef.current.contains(e.target as Node)) {
        setAboutDropdownOpen(false);
      }
      if (portalsMenuRef.current && !portalsMenuRef.current.contains(e.target as Node)) {
        setPortalsDropdownOpen(false);
      }
      if (cartRef.current && !cartRef.current.contains(e.target as Node)) {
        setCartOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setAutocompleteOpen(false);
    if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  }

  function toggleVoiceSearch() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("Voice search is not supported in this browser. Please type your search term.");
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
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setQuery(transcript);
          setAutocompleteOpen(false);
          navigate(`/search?q=${encodeURIComponent(transcript.trim())}`);
        }
      };

      recognition.start();
    } catch {
      setIsListening(false);
    }
  }

  function handleCartMouseEnter() {
    if (cartCloseTimeout.current) clearTimeout(cartCloseTimeout.current);
    if (!cartOpen && !cartOpenTimeout.current) {
      cartOpenTimeout.current = setTimeout(() => {
        setCartOpen(true);
        cartOpenTimeout.current = null;
      }, 150);
    }
  }

  function handleCartMouseLeave() {
    if (cartOpenTimeout.current) clearTimeout(cartOpenTimeout.current);
    if (cartCloseTimeout.current) clearTimeout(cartCloseTimeout.current);
    cartCloseTimeout.current = setTimeout(() => {
      setCartOpen(false);
      cartCloseTimeout.current = null;
    }, 200);
  }

  return (
    <div className="w-full min-w-full">
      {/* 1. Ultra-Clean Top Announcement & Direct Contact Bar */}
      <div className="bg-[#0B1528] text-gray-300 text-[11px] py-2 px-4 sm:px-6 lg:px-8 border-b border-slate-800 hidden md:block w-full">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Left: Contact Info */}
          <div className="flex items-center gap-6">
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="flex items-center gap-1.5 text-blue-400 hover:text-blue-300 font-semibold transition"
            >
              <Phone size={13} /> {TECHNOPAC_COMPANY.contact.phonePrimary}
            </a>
            <a
              href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`}
              className="flex items-center gap-1.5 text-gray-300 hover:text-white transition"
            >
              <Mail size={13} /> {TECHNOPAC_COMPANY.contact.emailPrimary}
            </a>
            <span className="flex items-center gap-1 text-gray-400 hidden xl:inline-flex">
              <MapPin size={13} className="text-orange-400" />
              Coimbatore (HQ), India • Hyderabad • Mysuru • Global: China, Sri Lanka, Kenya
            </span>
          </div>

          {/* Right: Certifications & Tagline */}
          <div className="flex items-center gap-5 text-xs font-medium">
            <Link
              to="/app"
              className="inline-flex items-center gap-1.5 text-cyan-400 hover:text-cyan-300 font-semibold transition"
              title="Download Official TechnoMart Mobile App"
            >
              <Smartphone size={13} />
              <span>Mobile App</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <ShieldCheck size={13} /> ISO 9001:2015 & CE Certified
            </span>
            <span className="inline-flex items-center gap-1 text-yellow-400 font-bold uppercase tracking-wider text-[10px]">
              <Sparkles size={12} /> Thinking Beyond Boundaries
            </span>
            <div className="border-l border-slate-700 pl-4 flex items-center gap-2">
              <LanguageToggle />
              <ThemeToggle />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Main Executive Header */}
      <header className="sticky top-0 z-40 bg-slate-950/90 backdrop-blur-2xl border-b border-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.7)] transition-all">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-3 xl:gap-6">
          {/* Brand Logo */}
          <Link to="/" className="shrink-0 flex items-center gap-2 sm:gap-2.5 group">
            <div className="relative">
              <BharathMartLogo
                variant="icon"
                height={36}
                className="transition-transform duration-300 group-hover:scale-105 shadow-lg rounded-xl"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-slate-950 animate-pulse" />
            </div>
            <BharathMartLogo variant="full" theme="dark" height={34} className="hidden xs:inline-flex" />
            <BharathMartLogo variant="compact" theme="dark" height={28} className="xs:hidden" />
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-1 xl:gap-2 text-xs xl:text-sm font-semibold text-slate-200">
            <Link
              to="/"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition"
            >
              Home
            </Link>

            {/* About Dropdown */}
            <div className="relative" ref={aboutMenuRef}>
              <button
                onClick={() => setAboutDropdownOpen((o) => !o)}
                className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition flex items-center gap-1 text-slate-200"
              >
                <span>About Us</span>
                <ChevronDown size={14} className={aboutDropdownOpen ? "rotate-180 transition-transform" : ""} />
              </button>
              {aboutDropdownOpen && (
                <div className="absolute top-full left-0 mt-2 w-64 bg-slate-900/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl py-2 z-50 animate-fade-in-up">
                  <Link
                    to="/about"
                    onClick={() => setAboutDropdownOpen(false)}
                    className="block px-4 py-2.5 text-xs text-slate-200 hover:bg-white/10 hover:text-emerald-400 font-medium"
                  >
                    Company Overview & 25+ Years Legacy
                  </Link>
                  <Link
                    to="/quality-infrastructure"
                    onClick={() => setAboutDropdownOpen(false)}
                    className="block px-4 py-2.5 text-xs text-slate-200 hover:bg-white/10 hover:text-emerald-400 font-medium"
                  >
                    50,000 Sq. Ft. Coimbatore Facility
                  </Link>
                  <Link
                    to="/quality-infrastructure"
                    onClick={() => setAboutDropdownOpen(false)}
                    className="block px-4 py-2.5 text-xs text-slate-200 hover:bg-white/10 hover:text-emerald-400 font-medium"
                  >
                    ISO 9001:2015 & CE Quality Policy
                  </Link>
                  <Link
                    to="/testimonials"
                    onClick={() => setAboutDropdownOpen(false)}
                    className="block px-4 py-2.5 text-xs text-slate-200 hover:bg-white/10 hover:text-emerald-400 font-medium"
                  >
                    Client Testimonials & Case Studies
                  </Link>
                  <Link
                    to="/careers"
                    onClick={() => setAboutDropdownOpen(false)}
                    className="block px-4 py-2.5 text-xs text-slate-200 hover:bg-white/10 hover:text-emerald-400 font-medium border-t border-white/5"
                  >
                    Careers & Manufacturing Jobs
                  </Link>
                </div>
              )}
            </div>

            {/* Products Mega Dropdown */}
            <div className="relative" ref={productsMenuRef}>
              <button
                onClick={() => setProductsDropdownOpen((o) => !o)}
                className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition flex items-center gap-1 text-slate-200"
              >
                <span>Machinery Portfolio</span>
                <ChevronDown size={14} className={productsDropdownOpen ? "rotate-180 transition-transform" : ""} />
              </button>
              {productsDropdownOpen && (
                <div className="absolute top-full left-0 -ml-12 mt-2 w-80 sm:w-96 bg-slate-900/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl py-3 z-50 animate-fade-in-up">
                  <div className="px-4 py-2 border-b border-white/10 text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Industrial Machinery Divisions
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-white/5">
                    {MACHINERY_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        onClick={() => {
                          navigate(`/category/${cat.slug}`);
                          setProductsDropdownOpen(false);
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between group transition"
                      >
                        <div>
                          <div className="font-semibold text-xs text-slate-200 group-hover:text-emerald-400">
                            {cat.name}
                          </div>
                          <div className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">
                            {cat.subcategories.slice(0, 3).join(", ")}...
                          </div>
                        </div>
                        <span className="text-[10px] font-bold text-slate-400 group-hover:text-emerald-400">
                          {cat.itemCount}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="p-3 bg-slate-950/80 border-t border-white/10 flex items-center justify-between mt-1">
                    <div>
                      <div className="text-[11px] font-bold text-white">Need Help Choosing?</div>
                      <div className="text-[10px] text-slate-400">Launch interactive machine wizard</div>
                    </div>
                    <Link
                      to="/products?mode=wizard"
                      onClick={() => setProductsDropdownOpen(false)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-md transition"
                    >
                      Start Wizard
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link
              to="/turnkey-solutions"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition"
            >
              Turnkey Plants
            </Link>
            <Link
              to="/roi-calculator"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition flex items-center gap-1.5"
            >
              <Calculator size={14} className="text-emerald-400" />
              <span>ROI & Payback</span>
            </Link>
            <Link
              to="/compare"
              className="px-3 py-2 rounded-lg hover:text-blue-400 hover:bg-white/10 transition flex items-center gap-1.5"
            >
              <GitCompare size={14} className="text-blue-400" />
              <span>Compare</span>
              {compareCount > 0 && (
                <span className="text-[10px] bg-blue-600 text-white px-1.5 py-0.2 rounded-full font-bold">
                  {compareCount}
                </span>
              )}
            </Link>
            <Link
              to="/industries"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition"
            >
              Industries
            </Link>

            {/* Technopac Industrial Enterprise Portals Dropdown */}
            <div className="relative" ref={portalsMenuRef}>
              <button
                onClick={() => setPortalsDropdownOpen((o) => !o)}
                className="px-3 py-2 rounded-lg hover:text-blue-400 hover:bg-white/10 transition flex items-center gap-1 text-slate-200"
              >
                <span>Panels & Portals</span>
                <ChevronDown size={14} className={portalsDropdownOpen ? "rotate-180 transition-transform" : ""} />
              </button>
              {portalsDropdownOpen && (
                <div className="absolute top-full left-0 mt-2 w-72 bg-slate-900/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl py-2.5 z-50 animate-fade-in-up">
                  <div className="px-4 py-1.5 border-b border-white/10 text-[10px] font-bold uppercase tracking-wider text-blue-400">
                    Industrial Management Panels
                  </div>
                  <Link
                    to="/dashboard/client"
                    onClick={() => setPortalsDropdownOpen(false)}
                    className="block px-4 py-2 hover:bg-white/10 text-xs text-slate-200 hover:text-blue-400 font-medium"
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      <Factory size={13} className="text-blue-400" />
                      <span>Enterprise Client Portal</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block ml-5">Telemetry, FAT certs, schematics & spares</span>
                  </Link>
                  <Link
                    to="/dashboard/service"
                    onClick={() => setPortalsDropdownOpen(false)}
                    className="block px-4 py-2 hover:bg-white/10 text-xs text-slate-200 hover:text-cyan-400 font-medium"
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      <Wrench size={13} className="text-cyan-400" />
                      <span>Field Engineering Desk</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block ml-5">Breakdown dispatch & PM maintenance</span>
                  </Link>
                  <Link
                    to="/dashboard/supplier"
                    onClick={() => setPortalsDropdownOpen(false)}
                    className="block px-4 py-2 hover:bg-white/10 text-xs text-slate-200 hover:text-emerald-400 font-medium"
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      <Package size={13} className="text-emerald-400" />
                      <span>OEM Supplier Hub</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block ml-5">Raw materials, tenders & MTC compliance</span>
                  </Link>
                  <Link
                    to="/fat-portal"
                    onClick={() => setPortalsDropdownOpen(false)}
                    className="block px-4 py-2 hover:bg-white/10 text-xs text-slate-200 hover:text-amber-400 font-medium"
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      <ShieldCheck size={13} className="text-amber-400" />
                      <span>FAT & Commissioning Hub</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block ml-5">Pre-dispatch trials & video stream</span>
                  </Link>
                  <Link
                    to="/distributor-portal"
                    onClick={() => setPortalsDropdownOpen(false)}
                    className="block px-4 py-2 hover:bg-white/10 text-xs text-slate-200 hover:text-purple-400 font-medium border-t border-white/5"
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      <Globe2 size={13} className="text-purple-400" />
                      <span>Global Partner Gateway</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block ml-5">International channel & IEC export</span>
                  </Link>
                </div>
              )}
            </div>
            <Link
              to="/quality-infrastructure"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition hidden xl:inline-block"
            >
              Infrastructure
            </Link>
            <a
              href="/#turnkey-wizard"
              className="px-3 py-2 rounded-lg hover:text-emerald-300 hover:bg-white/10 transition flex items-center gap-1 text-emerald-400 font-bold"
            >
              <Sparkles size={13} className="text-yellow-400" />
              <span>Select Requirement</span>
            </a>
            <Link
              to="/book-service"
              className="px-3 py-2 rounded-lg text-cyan-300 hover:text-cyan-200 hover:bg-white/10 transition flex items-center gap-1.5 font-semibold bg-cyan-950/40 border border-cyan-800/50 shadow-xs"
            >
              <Wrench size={13} className="text-cyan-400" />
              <span>Book Service</span>
            </Link>
            <Link
              to="/careers"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition hidden 2xl:inline-block"
            >
              Careers
            </Link>
            <Link
              to="/contact"
              className="px-3 py-2 rounded-lg hover:text-emerald-400 hover:bg-white/10 transition"
            >
              Contact
            </Link>
          </nav>

          {/* Search Bar */}
          <form onSubmit={handleSearch} className="relative flex-1 max-w-xs xl:max-w-sm hidden sm:block">
            <div className="flex w-full h-10 rounded-xl overflow-hidden bg-slate-900/90 border border-white/15 focus-within:border-emerald-500/80 focus-within:ring-2 focus-within:ring-emerald-500/20 transition">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setAutocompleteOpen(true)}
                onBlur={() => setTimeout(() => setAutocompleteOpen(false), 150)}
                placeholder="Search blenders, VFFS, fillers..."
                className="flex-1 px-3 py-2 outline-none text-xs bg-transparent text-white placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={toggleVoiceSearch}
                title={isListening ? "Listening... Speak now" : "Search by Voice (English, Hindi, Tamil)"}
                className={`px-2 transition ${isListening ? "text-red-400 animate-pulse" : "text-slate-400 hover:text-emerald-400"}`}
              >
                {isListening ? <MicOff size={15} /> : <Mic size={15} />}
              </button>
              <button
                type="button"
                onClick={() => setLensOpen(true)}
                title="Search by image"
                className="px-2 text-slate-400 hover:text-emerald-400 transition"
              >
                <Camera size={15} />
              </button>
              <button
                type="submit"
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 flex items-center justify-center transition"
              >
                <Search size={15} />
              </button>
            </div>
            <SearchAutocomplete
              query={query}
              visible={autocompleteOpen}
              onSelectProduct={(id: string) => {
                setAutocompleteOpen(false);
                navigate(`/products/${id}`);
              }}
              onSelectBrand={(brand: string) => {
                setAutocompleteOpen(false);
                navigate(`/search?q=${encodeURIComponent(brand)}&brand=${encodeURIComponent(brand)}`);
              }}
              onSelectCategory={(slug: string) => {
                setAutocompleteOpen(false);
                navigate(`/category/${slug}`);
              }}
            />
          </form>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2 xl:gap-3">
            <div className="hidden lg:block">
              <LocationSelector />
            </div>
            {/* Primary Request a Quote Button */}
            <Link
              to="/post-requirement"
              className="px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white text-xs xl:text-sm shadow-md hover:shadow-orange-500/25 transition-all flex items-center gap-1 shrink-0 active:scale-95"
            >
              <span><span className="hidden xs:inline">Request </span>Quote</span>
              <ArrowRight size={14} className="hidden xs:inline" />
            </Link>

            {/* User / Cart / Wishlist Elements */}
            {user ? (
              <div className="flex items-center gap-1 sm:gap-1.5">
                <NotificationBell />
                <Link
                  to="/chat"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-emerald-400 hover:bg-white/10 transition"
                  title="Messages"
                >
                  <MessageCircle size={16} />
                </Link>
                {user.role === "BUYER" && (
                  <Link
                    to="/wishlist"
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-white/10 transition"
                  >
                    <Heart size={16} />
                  </Link>
                )}
                <Link
                  to="/compare"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-blue-400 hover:bg-white/10 transition relative"
                  title="Compare Machinery Matrix"
                >
                  <GitCompare size={16} />
                  {compareCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-blue-600 text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                      {compareCount}
                    </span>
                  )}
                </Link>
                {user.role === "BUYER" && (
                  <div ref={cartRef} className="relative" onMouseEnter={handleCartMouseEnter} onMouseLeave={handleCartMouseLeave}>
                    <Link
                      to="/cart"
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-emerald-400 hover:bg-white/10 transition relative"
                    >
                      <ShoppingCart size={16} />
                      {cartCount > 0 && (
                        <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                          {cartCount}
                        </span>
                      )}
                    </Link>
                  </div>
                )}
                <Link
                  to={
                    user.role === "SELLER"
                      ? "/dashboard/seller"
                      : user.role === "AGENT"
                      ? "/dashboard/service"
                      : user.role !== "BUYER"
                      ? "/admin"
                      : "/dashboard/buyer"
                  }
                  className="hidden md:inline-block px-3 py-1.5 rounded-xl bg-white/10 text-xs font-semibold text-slate-200 hover:bg-white/20 transition"
                >
                  Dashboard
                </Link>
                <button
                  onClick={logout}
                  title="Sign Out"
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-400 transition"
                >
                  <LogOut size={15} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1 sm:gap-2">
                <Link
                  to="/compare"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-blue-400 hover:bg-white/10 transition relative"
                  title="Compare Machinery Matrix"
                >
                  <GitCompare size={16} />
                  {compareCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-blue-600 text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                      {compareCount}
                    </span>
                  )}
                </Link>
                <Link
                  to="/login"
                  className="hidden sm:inline-block text-xs font-semibold text-slate-300 hover:text-emerald-400 px-2 py-1.5 transition"
                >
                  Login
                </Link>
                <Link
                  to="/signup"
                  className="hidden sm:inline-block px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition"
                >
                  Sign Up
                </Link>
                <Link
                  to="/login"
                  title="Sign In"
                  className="sm:hidden w-8 h-8 rounded-xl flex items-center justify-center text-slate-300 hover:text-emerald-400 bg-white/5 border border-white/10 transition"
                >
                  <UserIcon size={15} />
                </Link>
              </div>
            )}

            {/* Mobile Menu Toggle Button */}
            <button
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Toggle Navigation Menu"
              className="lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-slate-200 hover:text-white bg-white/5 border border-white/10 hover:bg-white/10 transition active:scale-90"
            >
              <Menu size={18} />
            </button>
          </div>
        </div>

        {/* Hybrid Marketplace Intent Strip: Amazon Retail + IndiaMART B2B */}
        <div className="border-t border-white/10 bg-slate-900/95 px-3 sm:px-6 lg:px-8 py-1.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 overflow-x-auto no-scrollbar text-[11px] font-semibold">
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Link
                to="/products?mode=B2C"
                className="px-2.5 py-1 rounded-full bg-blue-600/20 text-blue-300 border border-blue-500/30 hover:bg-blue-600/30 transition whitespace-nowrap"
              >
                Shop Products (B2C)
              </Link>
              <Link
                to="/products?mode=B2B"
                className="px-2.5 py-1 rounded-full bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/30 transition whitespace-nowrap"
              >
                Buy in Bulk (B2B)
              </Link>
              <Link
                to="/suppliers"
                className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition whitespace-nowrap"
              >
                Find Suppliers
              </Link>
            </div>
            <Link
              to="/post-requirement"
              className="hidden sm:inline-flex items-center gap-1 text-slate-300 hover:text-emerald-400 transition whitespace-nowrap shrink-0"
            >
              Post RFQ &amp; Compare Quotes <ArrowRight size={12} />
            </Link>
          </div>
        </div>

        {/* Mobile Full-Width Search Strip (< sm screens) */}
        <div className="sm:hidden px-3 pb-2.5 pt-0">
          <form onSubmit={handleSearch} className="relative w-full">
            <div className="flex w-full h-9 rounded-xl overflow-hidden bg-slate-900/95 border border-white/15 focus-within:border-emerald-500/80 focus-within:ring-2 focus-within:ring-emerald-500/20 transition">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setAutocompleteOpen(true)}
                onBlur={() => setTimeout(() => setAutocompleteOpen(false), 150)}
                placeholder="Search blenders, VFFS, fillers..."
                className="flex-1 px-3 py-1.5 outline-none text-xs bg-transparent text-white placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={toggleVoiceSearch}
                title={isListening ? "Listening... Speak now" : "Search by Voice"}
                className={`px-2 transition ${isListening ? "text-red-400 animate-pulse" : "text-slate-400 hover:text-emerald-400"}`}
              >
                {isListening ? <MicOff size={14} /> : <Mic size={14} />}
              </button>
              <button
                type="button"
                onClick={() => setLensOpen(true)}
                title="Search by image"
                className="px-2 text-slate-400 hover:text-emerald-400 transition"
              >
                <Camera size={14} />
              </button>
              <button
                type="submit"
                aria-label="Search"
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 flex items-center justify-center transition"
              >
                <Search size={14} />
              </button>
            </div>
            {autocompleteOpen && (
              <SearchAutocomplete
                query={query}
                visible={autocompleteOpen}
                onSelectProduct={(id: string) => {
                  setAutocompleteOpen(false);
                  navigate(`/products/${id}`);
                }}
                onSelectBrand={(brand: string) => {
                  setAutocompleteOpen(false);
                  navigate(`/search?q=${encodeURIComponent(brand)}&brand=${encodeURIComponent(brand)}`);
                }}
                onSelectCategory={(slug: string) => {
                  setAutocompleteOpen(false);
                  navigate(`/category/${slug}`);
                }}
              />
            )}
          </form>
        </div>

        {/* Mobile Cyber Drawer Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-white/10 bg-slate-950/98 backdrop-blur-2xl px-4 py-4 space-y-3.5 text-xs font-semibold animate-fade-in max-h-[82vh] overflow-y-auto">
            {/* Quick Hotline Call & WhatsApp Strip */}
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-emerald-600/20 border border-emerald-500/40 rounded-xl text-emerald-300 font-bold text-xs active:scale-95 transition-transform"
              >
                <Phone size={13} />
                <span>Call Hotline</span>
              </a>
              <a
                href={`https://wa.me/91${TECHNOPAC_COMPANY.contact.whatsapp}?text=${encodeURIComponent(
                  "Hello Technopac Coimbatore, I have an industrial packaging machinery inquiry."
                )}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-green-600/20 border border-green-500/40 rounded-xl text-green-300 font-bold text-xs active:scale-95 transition-transform"
              >
                <MessageCircle size={13} />
                <span>WhatsApp</span>
              </a>
            </div>

            {/* Quick Action Feature Grid */}
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/post-requirement"
                onClick={() => setMobileMenuOpen(false)}
                className="p-3 rounded-xl bg-gradient-to-br from-orange-500/20 to-amber-500/20 border border-orange-500/30 flex flex-col justify-between active:scale-95 transition-transform"
              >
                <div className="flex items-center justify-between text-orange-400 mb-1">
                  <span className="text-[10px] uppercase font-black">Fast RFQ</span>
                  <ArrowRight size={12} />
                </div>
                <span className="text-white font-bold text-xs">Request Quotation</span>
              </Link>
              <Link
                to="/book-service"
                onClick={() => setMobileMenuOpen(false)}
                className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/30 flex flex-col justify-between active:scale-95 transition-transform"
              >
                <div className="flex items-center justify-between text-cyan-400 mb-1">
                  <span className="text-[10px] uppercase font-black">24/7 Desk</span>
                  <Wrench size={12} />
                </div>
                <span className="text-cyan-300 font-bold text-xs">Book Service / AMC</span>
              </Link>
            </div>

            {/* Navigation Directory */}
            <div className="divide-y divide-white/5 space-y-0.5 pt-1">
              <Link
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>Home</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/products"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>Machinery Portfolio (8 Divisions)</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/turnkey-solutions"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>Turnkey Plants & Automation</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/roi-calculator"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-emerald-300 hover:text-emerald-200 flex items-center justify-between transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Calculator size={14} className="text-emerald-400" />
                  <span>Automation ROI & Payback</span>
                </div>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/compare"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-blue-300 hover:text-blue-200 flex items-center justify-between transition-colors"
              >
                <div className="flex items-center gap-2">
                  <GitCompare size={14} className="text-blue-400" />
                  <span>Compare Machines Matrix</span>
                </div>
                {compareCount > 0 ? (
                  <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-bold">
                    {compareCount}
                  </span>
                ) : (
                  <ChevronRight size={14} className="text-slate-500" />
                )}
              </Link>
              <Link
                to="/industries"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>Industries Served</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/quality-infrastructure"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>50,000 Sq. Ft. Coimbatore Facility</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/about"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>About Technopac (25+ Years Legacy)</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/careers"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>Careers & Engineering Jobs</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
              <Link
                to="/contact"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-slate-200 hover:text-emerald-400 flex items-center justify-between transition-colors"
              >
                <span>Contact Us & Coimbatore HQ</span>
                <ChevronRight size={14} className="text-slate-500" />
              </Link>
            </div>

            {/* Industrial Panels & Portals (Technopac Enterprise) */}
            <div className="pt-2 pb-1 border-t border-white/10">
              <div className="text-[10px] uppercase font-bold text-[#FF9900] tracking-wider mb-2">
                BharathMart Panels & Operations Hubs
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <Link
                  to="/dashboard/client"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-2.5 text-xs text-slate-200 hover:text-blue-400"
                >
                  <Factory size={15} className="text-blue-400 shrink-0" />
                  <div className="truncate">
                    <div className="font-semibold text-white">Enterprise Client Portal</div>
                    <div className="text-[10px] text-slate-400 truncate">OEE, FAT certs & spares</div>
                  </div>
                </Link>
                <Link
                  to="/dashboard/service"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-2.5 text-xs text-slate-200 hover:text-cyan-400"
                >
                  <Wrench size={15} className="text-cyan-400 shrink-0" />
                  <div className="truncate">
                    <div className="font-semibold text-white">Field Engineering Desk</div>
                    <div className="text-[10px] text-slate-400 truncate">Breakdown dispatch & PM log</div>
                  </div>
                </Link>
                <Link
                  to="/dashboard/supplier"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-2.5 text-xs text-slate-200 hover:text-emerald-400"
                >
                  <Package size={15} className="text-emerald-400 shrink-0" />
                  <div className="truncate">
                    <div className="font-semibold text-white">OEM Supplier Hub</div>
                    <div className="text-[10px] text-slate-400 truncate">Tenders & MTC compliance</div>
                  </div>
                </Link>
                <Link
                  to="/fat-portal"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-2.5 text-xs text-slate-200 hover:text-amber-400"
                >
                  <ShieldCheck size={15} className="text-amber-400 shrink-0" />
                  <div className="truncate">
                    <div className="font-semibold text-white">FAT & Commissioning Hub</div>
                    <div className="text-[10px] text-slate-400 truncate">Pre-dispatch trials & inspection</div>
                  </div>
                </Link>
                <Link
                  to="/distributor-portal"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-2.5 text-xs text-slate-200 hover:text-purple-400"
                >
                  <Globe2 size={15} className="text-purple-400 shrink-0" />
                  <div className="truncate">
                    <div className="font-semibold text-white">Global Partner Gateway</div>
                    <div className="text-[10px] text-slate-400 truncate">Export pipeline & LC documents</div>
                  </div>
                </Link>
              </div>
            </div>

            {/* Auth Buttons for Mobile Drawer */}
            {!user ? (
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/10">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-center rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold"
                >
                  Log In
                </Link>
                <Link
                  to="/signup"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-center rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  Sign Up
                </Link>
              </div>
            ) : (
              <div className="pt-3 border-t border-white/10 flex items-center justify-between">
                <Link
                  to={
                    user.role === "SELLER"
                      ? "/dashboard/seller"
                      : user.role === "AGENT"
                      ? "/dashboard/service"
                      : user.role !== "BUYER"
                      ? "/admin"
                      : "/dashboard/buyer"
                  }
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-emerald-400 font-bold"
                >
                  Go to {user.role === "SELLER" ? "Seller Hub" : user.role === "AGENT" ? "Service Panel" : user.role !== "BUYER" ? "Admin Console" : "Buyer Dashboard"} ➔
                </Link>
                <button
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                  }}
                  className="text-red-400 hover:text-red-300 text-xs font-bold"
                >
                  Sign Out
                </button>
              </div>
            )}

            {/* Language & Theme Controls */}
            <div className="pt-3 border-t border-white/10 flex items-center justify-between text-slate-400 text-xs">
              <span className="flex items-center gap-1 text-[11px]">
                <ShieldCheck size={13} className="text-emerald-400" /> ISO 9001:2015 & CE
              </span>
              <div className="flex items-center gap-2">
                <LanguageToggle />
                <ThemeToggle />
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Quick Sourcing Discovery Chips for Non-Technical Users */}
      <div className="bg-slate-900/70 border-b border-white/5 py-1.5 px-3 sm:px-6 overflow-x-auto scrollbar-none">
        <div className="max-w-7xl mx-auto flex items-center gap-2 text-[11px]">
          <span className="text-slate-400 font-semibold flex items-center gap-1 shrink-0 text-[10px] sm:text-xs">
            <Sparkles size={12} className="text-amber-400" /> Sourcing Shortcuts:
          </span>
          {[
            { label: "🌾 Spice Blenders", q: "blender" },
            { label: "📦 VFFS Pouch Packing", q: "vffs" },
            { label: "🥫 Oil & Liquid Filling", q: "filling" },
            { label: "🥜 Multihead Weighers", q: "multihead" },
            { label: "⚙️ Conveyors & Spares", q: "conveyor" },
            { label: "🏭 Turnkey Plant Lines", q: "turnkey" },
            { label: "⚡ Fast Dispatch Ready", q: "ready" },
          ].map((chip) => (
            <button
              key={chip.q}
              onClick={() => navigate(`/search?q=${encodeURIComponent(chip.q)}`)}
              className="px-2.5 py-0.5 rounded-full bg-white/5 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-300 border border-white/10 hover:border-emerald-500/30 transition shrink-0 font-medium active:scale-95"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {lensOpen && <VisualSearchModal onClose={() => setLensOpen(false)} />}
    </div>
  );
}
