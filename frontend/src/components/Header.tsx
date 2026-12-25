import { FormEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Search,
  User as UserIcon,
  LogOut,
  Heart,
  ShoppingCart,
  Camera,
  Menu,
  X,
  ChevronDown,
  Phone,
  Mail,
  ShieldCheck,
  ArrowRight,
  Factory,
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
  Store,
  Tag,
  Layers,
  Building2,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";
import { useCompareStore } from "../store/compareStore";
import { Category } from "../types";
import { MACHINERY_CATEGORIES, TECHNOPAC_COMPANY } from "../data/technopacCompany";
import NotificationBell from "./NotificationBell";
import LocationSelector from "./LocationSelector";
import { resolveCrmPublicBaseUrl } from "./crm/UnifiedCrmHub";
import LanguageToggle from "./LanguageToggle";
import SearchAutocomplete from "./SearchAutocomplete";
import ThemeToggle from "./ThemeToggle";
import BharathMartLogo from "./BharathMartLogo";
import { useOptionalTheme } from "../context/ThemeContext";
import { useGstMode } from "../context/GstModeContext";
import { coalescedGet, readSwr } from "../utils/swrCache";

const VisualSearchModal = lazy(() => import("./VisualSearchModal"));

type SearchScope = "all" | "b2c" | "b2b" | "suppliers" | "services" | "spares" | "technicians";

function roleDashboardPath(role?: string, sellerTeamAccess?: { sellerId?: string } | null): string {
  if (role === "SELLER") return "/dashboard/seller";
  if (sellerTeamAccess?.sellerId && role !== "ADMIN" && role !== "SUPER_ADMIN") return "/dashboard/seller";
  if (role === "AGENT") return "/dashboard/agent";
  if (role === "ENGINEER" || role === "TECHNICIAN") return "/dashboard/service";
  if (role === "AFFILIATE") return "/dashboard/affiliate";
  if (role === "DELIVERY_PARTNER") return "/dashboard/delivery";
  if (role === "CLIENT") return "/dashboard/client";
  if (role === "SUPPLIER") return "/dashboard/supplier";
  if (role === "DISTRIBUTOR") return "/dashboard/distributor";
  if (role === "BUYER") return "/dashboard/buyer";
  if (role) return "/admin";
  return "/login";
}

export default function Header() {
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");
  const [searchScope, setSearchScope] = useState<SearchScope>("all");
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [lensOpen, setLensOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [solutionsOpen, setSolutionsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>(() => readSwr<Category[]>("/categories") || []);

  const categoriesMenuRef = useRef<HTMLDivElement>(null);
  const solutionsMenuRef = useRef<HTMLDivElement>(null);

  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const themeCtx = useOptionalTheme();
  const isDarkHeader = themeCtx?.theme === "dark";
  const { businessMode, toggleBusinessMode } = useGstMode();
  const cartCount = useCartStore((state) => state.totalItems());
  const compareCount = useCompareStore((state) => state.items.length);

  useEffect(() => {
    coalescedGet<Category[]>("/categories", undefined, { timeoutMs: 4500 })
      .then((cats) => {
        if (Array.isArray(cats)) setCategories(cats);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (categoriesMenuRef.current && !categoriesMenuRef.current.contains(e.target as Node)) {
        setCategoriesOpen(false);
      }
      if (solutionsMenuRef.current && !solutionsMenuRef.current.contains(e.target as Node)) {
        setSolutionsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function navigateSearch(rawTerm: string) {
    const q = rawTerm.trim();
    if (!q) {
      if (searchScope === "suppliers") navigate("/suppliers");
      else if (searchScope === "services" || searchScope === "technicians") navigate("/services");
      else if (searchScope === "b2b") navigate("/products?mode=B2B");
      else if (searchScope === "b2c") navigate("/products?mode=B2C");
      else if (searchScope === "spares") navigate("/search?q=spare&scope=spares");
      return;
    }
    const encoded = encodeURIComponent(q);
    if (searchScope === "suppliers") navigate(`/suppliers?q=${encoded}`);
    else if (searchScope === "services") navigate(`/services?q=${encoded}`);
    else if (searchScope === "technicians") navigate(`/search?q=${encoded}&scope=technicians`);
    else if (searchScope === "spares") navigate(`/search?q=${encoded}&scope=spares`);
    else if (searchScope === "b2b") navigate(`/search?q=${encoded}&mode=B2B`);
    else if (searchScope === "b2c") navigate(`/search?q=${encoded}&mode=B2C`);
    else navigate(`/search?q=${encoded}`);
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setAutocompleteOpen(false);
    navigateSearch(query);
  }

  function toggleVoiceSearch() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) return;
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
          navigateSearch(transcript);
        }
      };
      recognition.start();
    } catch {
      setIsListening(false);
    }
  }

  const accountHref = roleDashboardPath(user?.role, user?.sellerTeamAccess);
  const topLevelCategories = categories.filter((c) => !c.parentId).slice(0, 6);

  return (
    <>
      {/* Tricolour Institutional Accent Hairline */}
      <div
        className="h-[3px] w-full bg-gradient-to-r from-[#FF9933] via-white to-[#138808]"
        aria-hidden="true"
      />

      {/* 1. Compact Top Utility Strip (z-50 so Location/Language menus clear Header below) */}
      <div className="relative z-50 bg-gradient-to-r from-[#091534] via-[#132554] to-[#091534] text-slate-100 text-[11px] h-10 px-4 sm:px-6 lg:px-8 border-b border-white/10 hidden md:flex items-center">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="inline-flex items-center gap-1.5 text-white hover:text-[#FFC93C] font-medium whitespace-nowrap transition-colors"
            >
              <Phone size={12} className="text-[#FF9933] shrink-0" />
              <span>{TECHNOPAC_COMPANY.contact.phonePrimary}</span>
            </a>
            <span className="text-white/20 hidden lg:inline" aria-hidden="true">|</span>
            <a
              href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`}
              className="hidden lg:inline-flex items-center gap-1.5 text-slate-200 hover:text-white whitespace-nowrap transition-colors"
            >
              <Mail size={12} className="text-blue-300 shrink-0" />
              <span>{TECHNOPAC_COMPANY.contact.emailPrimary}</span>
            </a>
            <div className="hidden xl:block">
              <LocationSelector />
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to="/sell"
              className="inline-flex items-center gap-1.5 text-[#FFC93C] hover:text-white font-semibold whitespace-nowrap transition-colors"
            >
              <Store size={12} />
              <span>Sell Products &amp; Services</span>
            </Link>
            <Link
              to="/app"
              className="inline-flex items-center gap-1 text-slate-100 hover:text-white font-medium whitespace-nowrap transition-colors"
              title="Download Official BharathMart Mobile App"
            >
              <Smartphone size={12} />
              <span>Mobile App</span>
            </Link>
            <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-medium whitespace-nowrap">
              <ShieldCheck size={11} /> ISO 9001:2015 &amp; CE Verified
            </span>
            <div className="border-l border-white/15 pl-3 flex items-center gap-2">
              <button
                type="button"
                onClick={toggleBusinessMode}
                aria-pressed={businessMode}
                title="Toggle Business Mode to view prices Excl. GST and Input Tax Credit (ITC) savings"
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition whitespace-nowrap ${
                  businessMode
                    ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/60"
                    : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                }`}
              >
                {businessMode ? "GST ITC ON (Excl. Tax)" : "Business GST Mode"}
              </button>
              <LanguageToggle
                buttonClassName="flex items-center gap-1 text-[11px] font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/20 px-2.5 py-1 rounded-md transition whitespace-nowrap"
              />
              <ThemeToggle
                variant="icon"
                className="!h-7 !w-7 !bg-white/10 !text-white !ring-1 !ring-white/25 hover:!bg-white/20"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Classic Frosted Ashoka Chakra Banner + Scoped Universal Search + Actions Header */}
      <header className="sticky top-0 z-40 glass-nav overflow-visible">
        {/* Ashoka Chakra Tricolour Backdrop Layer */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
          <img
            src="/media/ashoka-chakra-poster.jpg"
            alt=""
            className="w-full h-full object-cover opacity-85 dark:opacity-25"
          />
          <video
            className="ashoka-chakra-video absolute inset-0 w-full h-full object-cover opacity-75 dark:opacity-20"
            autoPlay
            muted
            loop
            playsInline
            poster="/media/ashoka-chakra-poster.jpg"
          >
            <source src="/media/ashoka-chakra-banner.webm" type="video/webm" />
            <source src="/media/ashoka-chakra-banner.mp4" type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-white/75 dark:bg-slate-950/88 backdrop-blur-md" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 sm:gap-5">
          {/* Brand Logo */}
          <Link to="/" className="shrink-0 flex items-center gap-2 group">
            <BharathMartLogo
              variant="icon"
              height={34}
              className="transition-transform duration-200 group-hover:scale-105 rounded-lg"
            />
            <BharathMartLogo
              variant="full"
              theme={isDarkHeader ? "dark" : "light"}
              height={32}
              className="hidden sm:inline-flex"
            />
            <BharathMartLogo
              variant="compact"
              theme={isDarkHeader ? "dark" : "light"}
              height={26}
              className="sm:hidden"
            />
          </Link>

          {/* Central Universal Marketplace Search (Desktop >= lg; dedicated full-width bar on <= md/tablet) */}
          <form onSubmit={handleSearch} className="relative flex-1 min-w-0 max-w-2xl hidden lg:block">
            <div className="flex w-full h-10 rounded-xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 shadow-[0_2px_10px_rgba(2,6,23,0.18)] focus-within:border-[#F97316] focus-within:ring-2 focus-within:ring-[#F97316]/35 transition">
              <select
                aria-label="Search scope"
                value={searchScope}
                onChange={(e) => setSearchScope(e.target.value as SearchScope)}
                className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold px-2.5 border-r border-slate-200 dark:border-slate-700 outline-none shrink-0 cursor-pointer"
              >
                <option value="all">All</option>
                <option value="b2c">Products</option>
                <option value="b2b">Bulk &amp; OEM</option>
                <option value="suppliers">Suppliers</option>
                <option value="services">Services</option>
                <option value="spares">Spares &amp; Parts</option>
                <option value="technicians">Technicians</option>
              </select>
              <input
                aria-label="Search products, wholesale machinery, suppliers, or services"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setAutocompleteOpen(true)}
                onBlur={() => setTimeout(() => setAutocompleteOpen(false), 150)}
                placeholder="Search products, wholesale machinery, suppliers, or services..."
                className="flex-1 min-w-0 px-3 py-2 outline-none text-xs sm:text-sm bg-transparent text-slate-900 dark:text-white placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={toggleVoiceSearch}
                title="Search by voice"
                aria-label="Voice search"
                className={`px-2 transition ${isListening ? "text-red-500 animate-pulse" : "text-slate-400 hover:text-brand-blue"}`}
              >
                {isListening ? <MicOff size={15} /> : <Mic size={15} />}
              </button>
              <button
                type="button"
                onClick={() => setLensOpen(true)}
                title="Visual image search"
                aria-label="Search by image"
                className="px-2 text-slate-400 hover:text-brand-blue transition"
              >
                <Camera size={15} />
              </button>
              <button
                type="submit"
                aria-label="Submit search"
                className="bg-[#F97316] hover:bg-[#EA580C] text-white px-4 flex items-center justify-center gap-1.5 text-xs font-bold transition shrink-0"
              >
                <Search size={15} />
                <span className="hidden lg:inline">Search</span>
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

          {/* Right Commercial Actions & Account Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              to="/post-requirement"
              className="px-3 py-2 rounded-lg font-bold bg-[#F97316] hover:bg-[#EA580C] text-white text-xs shadow-sm transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap"
            >
              <span className="hidden sm:inline">Request Quote</span>
              <span className="sm:hidden">RFQ</span>
              <ArrowRight size={13} className="hidden sm:inline" />
            </Link>

            {user ? (
              <div className="flex items-center gap-1 sm:gap-1.5">
                <NotificationBell buttonClassName="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-300 hover:text-brand-blue dark:hover:text-white hover:bg-brand-blue/10 dark:hover:bg-white/10 transition relative" />
                <Link
                  to="/chat"
                  className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center text-slate-700 dark:text-slate-300 hover:text-brand-blue dark:hover:text-white hover:bg-brand-blue/10 dark:hover:bg-white/10 transition"
                  title="Messages"
                  aria-label="Messages"
                >
                  <MessageCircle size={16} />
                </Link>
                {user.role === "BUYER" && (
                  <Link
                    to="/wishlist"
                    className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center text-slate-700 dark:text-slate-300 hover:text-brand-red dark:hover:text-red-400 hover:bg-brand-red/10 dark:hover:bg-white/10 transition"
                    title="Wishlist"
                    aria-label="Wishlist"
                  >
                    <Heart size={16} />
                  </Link>
                )}
                <Link
                  to="/compare"
                  className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center text-slate-700 dark:text-slate-300 hover:text-brand-blue dark:hover:text-blue-400 hover:bg-brand-blue/10 dark:hover:bg-white/10 transition relative"
                  title="Compare Products"
                  aria-label="Compare"
                >
                  <GitCompare size={16} />
                  {compareCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-brand-blue text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                      {compareCount}
                    </span>
                  )}
                </Link>
                {user.role === "BUYER" && (
                  <Link
                    to="/cart"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-800 dark:text-slate-200 hover:text-brand-red dark:hover:text-orange-400 hover:bg-brand-blue/10 dark:hover:bg-white/10 transition relative"
                    title="Shopping Cart"
                    aria-label="Shopping Cart"
                  >
                    <ShoppingCart size={16} />
                    {cartCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-[#F97316] text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                        {cartCount}
                      </span>
                    )}
                  </Link>
                )}
                <Link
                  to={accountHref}
                  className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/8 hover:bg-slate-900/15 text-slate-800 dark:bg-white/10 dark:hover:bg-white/20 text-xs font-semibold dark:text-white transition whitespace-nowrap"
                >
                  <UserIcon size={13} />
                  <span>{accountHref === "/dashboard/seller" ? "Seller Hub" : user.role !== "BUYER" ? "Console" : "My Account"}</span>
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-300 hover:text-brand-red dark:hover:text-red-400 hover:bg-brand-red/10 dark:hover:bg-white/10 transition"
                >
                  <LogOut size={15} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Link
                  to="/cart"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-800 dark:text-slate-200 hover:text-brand-red dark:hover:text-orange-400 hover:bg-brand-blue/10 dark:hover:bg-white/10 transition relative"
                  title="Shopping Cart"
                  aria-label="Shopping Cart"
                >
                  <ShoppingCart size={16} />
                  {cartCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-[#F97316] text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                      {cartCount}
                    </span>
                  )}
                </Link>
                <Link
                  to="/login"
                  className="hidden sm:inline-block text-xs font-semibold text-slate-800 dark:text-slate-200 hover:text-brand-blue dark:hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-brand-blue/10 dark:hover:bg-white/10 transition whitespace-nowrap"
                >
                  Log In
                </Link>
                <Link
                  to="/signup"
                  className="hidden sm:inline-block px-3 py-1.5 rounded-lg bg-brand-blue hover:bg-blue-700 text-white text-xs font-semibold transition whitespace-nowrap"
                >
                  Sign Up
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Toggle Navigation Menu"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center text-slate-800 dark:text-slate-200 hover:text-brand-blue dark:hover:text-white bg-white/60 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 border border-slate-200/70 dark:border-white/10 transition shrink-0"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* 3. Primary Marketplace Navigation Bar (Desktop >= lg) */}
        <nav
          aria-label="Primary Marketplace Navigation"
          className="relative z-10 hidden lg:block border-t border-slate-200/75 dark:border-slate-800/80 bg-white/75 dark:bg-[#131C31]/90 backdrop-blur-md text-slate-800 dark:text-slate-200"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-10 flex items-center justify-between gap-4 text-xs font-medium">
            <div className="flex items-center gap-1">
              <Link
                to="/"
                className={`px-2.5 py-1.5 rounded-md transition whitespace-nowrap ${
                  pathname === "/" ? "bg-brand-blue/10 text-brand-blue dark:bg-white/15 dark:text-white font-semibold border-b-2 border-brand-red" : "hover:bg-brand-blue/10 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white"
                }`}
              >
                Home
              </Link>
              <Link
                to="/products?mode=B2C"
                className="px-2.5 py-1.5 rounded-md hover:bg-brand-blue/10 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white transition whitespace-nowrap"
              >
                Shop Products
              </Link>
              <Link
                to="/products?mode=B2B"
                className="px-2.5 py-1.5 rounded-md hover:bg-brand-blue/10 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white transition whitespace-nowrap"
              >
                Buy in Bulk
              </Link>
              <Link
                to="/suppliers"
                className={`px-2.5 py-1.5 rounded-md transition whitespace-nowrap ${
                  pathname.startsWith("/suppliers") ? "bg-brand-blue/10 text-brand-blue dark:bg-white/15 dark:text-white font-semibold border-b-2 border-brand-red" : "hover:bg-brand-blue/10 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white"
                }`}
              >
                Find Suppliers
              </Link>
              <Link
                to="/services"
                className={`px-2.5 py-1.5 rounded-md transition whitespace-nowrap inline-flex items-center gap-1 ${
                  pathname.startsWith("/services") ? "bg-brand-blue/10 text-brand-blue dark:bg-white/15 dark:text-white font-semibold border-b-2 border-brand-red" : "hover:bg-brand-blue/10 hover:text-brand-red dark:hover:bg-white/10 dark:hover:text-orange-300"
                }`}
              >
                <Wrench size={12} className="text-orange-400" />
                <span>Services</span>
              </Link>

              {/* Categories Mega Dropdown */}
              <div className="relative" ref={categoriesMenuRef}>
                <button
                  type="button"
                  aria-haspopup="true"
                  aria-expanded={categoriesOpen}
                  onClick={() => {
                    setCategoriesOpen((o) => !o);
                    setSolutionsOpen(false);
                  }}
                  className="px-2.5 py-1.5 rounded-md hover:bg-brand-blue/10 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white transition inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Layers size={12} className="text-brand-blue dark:text-blue-400" />
                  <span>Categories</span>
                  <ChevronDown size={12} className={categoriesOpen ? "rotate-180 transition-transform" : ""} />
                </button>
                {categoriesOpen && (
                  <div className="absolute top-full left-0 mt-1.5 w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl py-3 z-50 text-slate-800 dark:text-slate-100">
                    <div className="px-4 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-brand-blue dark:text-blue-400">
                        Product &amp; Machinery Categories
                      </span>
                      <Link
                        to="/products"
                        onClick={() => setCategoriesOpen(false)}
                        className="text-[11px] font-semibold text-brand-blue hover:underline"
                      >
                        Browse All →
                      </Link>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {topLevelCategories.length > 0 &&
                        topLevelCategories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              navigate(`/category/${cat.slug}`);
                              setCategoriesOpen(false);
                            }}
                            className="w-full text-left px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition"
                          >
                            <span className="text-xs font-semibold">{cat.name}</span>
                            <ChevronRight size={12} className="text-slate-400" />
                          </button>
                        ))}
                      {MACHINERY_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            navigate(`/category/${cat.slug}`);
                            setCategoriesOpen(false);
                          }}
                          className="w-full text-left px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition"
                        >
                          <div>
                            <p className="font-semibold text-xs">{cat.name}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                              {cat.subcategories.slice(0, 3).join(", ")}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-400">{cat.itemCount}</span>
                        </button>
                      ))}
                    </div>
                    <div className="px-4 pt-2.5 mt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">Need machine sizing help?</span>
                      <Link
                        to="/products?mode=wizard"
                        onClick={() => setCategoriesOpen(false)}
                        className="px-2.5 py-1 rounded-lg bg-[#F97316] text-white text-[11px] font-bold"
                      >
                        Machine Wizard
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              <Link
                to="/deals"
                className={`px-2.5 py-1.5 rounded-md transition whitespace-nowrap inline-flex items-center gap-1 ${
                  pathname.startsWith("/deals") ? "bg-brand-red/10 text-brand-red dark:bg-white/15 dark:text-white font-semibold" : "hover:bg-brand-red/10 text-brand-red dark:hover:bg-white/10 dark:text-orange-300"
                }`}
              >
                <Tag size={12} />
                <span>Deals</span>
              </Link>
              <Link
                to={accountHref}
                className={`px-2.5 py-1.5 rounded-md transition whitespace-nowrap ${
                  pathname.startsWith("/dashboard") ? "bg-brand-blue/10 text-brand-blue dark:bg-white/15 dark:text-white font-semibold" : "hover:bg-brand-blue/10 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white"
                }`}
              >
                My Account
              </Link>
            </div>

            {/* Right Secondary Grouped Menu */}
            <div className="relative shrink-0" ref={solutionsMenuRef}>
              <button
                type="button"
                aria-haspopup="true"
                aria-expanded={solutionsOpen}
                onClick={() => {
                  setSolutionsOpen((o) => !o);
                  setCategoriesOpen(false);
                }}
                className="px-2.5 py-1.5 rounded-md hover:bg-brand-blue/10 text-slate-700 dark:text-slate-300 hover:text-brand-blue dark:hover:bg-white/10 dark:hover:text-white transition inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Solutions &amp; Portals</span>
                <ChevronDown size={12} className={solutionsOpen ? "rotate-180 transition-transform" : ""} />
              </button>
              {solutionsOpen && (
                <div className="absolute top-full right-0 mt-1.5 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl py-2 z-50 text-slate-800 dark:text-slate-100">
                  <p className="px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Engineering &amp; Planning
                  </p>
                  <Link to="/turnkey-solutions" onClick={() => setSolutionsOpen(false)} className="block px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    Turnkey Plant Solutions
                  </Link>
                  <Link to="/roi-calculator" onClick={() => setSolutionsOpen(false)} className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Calculator size={13} className="text-brand-blue" /> Automation ROI Calculator
                  </Link>
                  <Link to="/industries" onClick={() => setSolutionsOpen(false)} className="block px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    Industries Served
                  </Link>
                  <Link to="/book-service" onClick={() => setSolutionsOpen(false)} className="block px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    OEM Service &amp; AMC Desk
                  </Link>
                  <p className="px-4 pt-2 pb-1 mt-1 border-t border-slate-100 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Dedicated Operations Portals
                  </p>
                  <Link to="/dashboard/client" onClick={() => setSolutionsOpen(false)} className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Factory size={13} className="text-brand-blue" /> Enterprise Client Portal
                  </Link>
                  <Link to="/dashboard/service" onClick={() => setSolutionsOpen(false)} className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Wrench size={13} className="text-orange-500" /> Field Engineering Desk
                  </Link>
                  <Link to="/dashboard/supplier" onClick={() => setSolutionsOpen(false)} className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Package size={13} className="text-emerald-600" /> OEM Supplier Hub
                  </Link>
                  <Link to="/fat-portal" onClick={() => setSolutionsOpen(false)} className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <ShieldCheck size={13} className="text-amber-600" /> FAT &amp; Commissioning Hub
                  </Link>
                  <Link to="/distributor-portal" onClick={() => setSolutionsOpen(false)} className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Globe2 size={13} className="text-indigo-600" /> Global Partner Gateway
                  </Link>
                  <a
                    href={`${resolveCrmPublicBaseUrl()}/`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setSolutionsOpen(false)}
                    className="flex items-center gap-2 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 text-brand-blue"
                  >
                    <Building2 size={13} /> Technopac Operations CRM (19 Panels)
                  </a>
                  <div className="mt-1 pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between px-4 py-2 text-xs">
                    <Link to="/about" onClick={() => setSolutionsOpen(false)} className="hover:text-brand-blue font-medium">About</Link>
                    <Link to="/quality-infrastructure" onClick={() => setSolutionsOpen(false)} className="hover:text-brand-blue font-medium">Facility</Link>
                    <Link to="/contact" onClick={() => setSolutionsOpen(false)} className="hover:text-brand-blue font-medium">Contact</Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </nav>

        {/* Tablet & Mobile Full-Width Search Strip (< lg screens, prevents cramped search input on 768px tablet) */}
        <div className="lg:hidden px-3 pb-2.5">
          <form onSubmit={handleSearch} className="relative w-full">
            <div className="flex w-full h-9 rounded-lg overflow-hidden bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus-within:border-[#F97316]">
              <select
                aria-label="Mobile search scope"
                value={searchScope}
                onChange={(e) => setSearchScope(e.target.value as SearchScope)}
                className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold px-2 border-r border-slate-200 dark:border-slate-700 outline-none shrink-0 max-w-[4.75rem]"
              >
                <option value="all">All</option>
                <option value="b2c">B2C</option>
                <option value="b2b">Bulk</option>
                <option value="suppliers">Sellers</option>
                <option value="services">Service</option>
              </select>
              <input
                aria-label="Search products, suppliers, or services"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setAutocompleteOpen(true)}
                onBlur={() => setTimeout(() => setAutocompleteOpen(false), 150)}
                placeholder="Search products, suppliers, or services..."
                className="flex-1 min-w-0 px-3 py-1.5 outline-none text-xs bg-transparent text-slate-900 dark:text-white placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={toggleVoiceSearch}
                aria-label="Voice search"
                className={`px-2 transition ${isListening ? "text-red-500" : "text-slate-400"}`}
              >
                {isListening ? <MicOff size={14} /> : <Mic size={14} />}
              </button>
              <button
                type="button"
                onClick={() => setLensOpen(true)}
                aria-label="Visual search"
                className="px-2 text-slate-400"
              >
                <Camera size={14} />
              </button>
              <button
                type="submit"
                aria-label="Search"
                className="bg-[#F97316] text-white px-3 flex items-center justify-center"
              >
                <Search size={14} />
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
        </div>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-800 bg-[#0F172A] px-4 py-4 space-y-3 text-xs font-medium text-slate-200 max-h-[82vh] overflow-y-auto">
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/products?mode=B2C"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2.5 rounded-lg bg-white/10 font-semibold text-white flex items-center justify-between"
              >
                <span>Shop Products</span>
                <ChevronRight size={14} />
              </Link>
              <Link
                to="/products?mode=B2B"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2.5 rounded-lg bg-white/10 font-semibold text-white flex items-center justify-between"
              >
                <span>Buy in Bulk</span>
                <ChevronRight size={14} />
              </Link>
              <Link
                to="/suppliers"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2.5 rounded-lg bg-white/10 font-semibold text-white flex items-center justify-between"
              >
                <span>Find Suppliers</span>
                <Building2 size={14} className="text-blue-400" />
              </Link>
              <Link
                to="/services"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2.5 rounded-lg bg-white/10 font-semibold text-white flex items-center justify-between"
              >
                <span>Services</span>
                <Wrench size={14} className="text-orange-400" />
              </Link>
            </div>

            <div className="divide-y divide-slate-800 pt-1">
              {[
                { label: "Home", to: "/" },
                { label: "Today's Deals", to: "/deals" },
                { label: "Post B2B RFQ / Quote", to: "/post-requirement" },
                { label: "Compare Matrix", to: "/compare" },
                { label: "Turnkey Plant Solutions", to: "/turnkey-solutions" },
                { label: "Automation ROI Calculator", to: "/roi-calculator" },
                { label: "OEM Service & AMC Desk", to: "/book-service" },
                { label: "Sell Products & Services", to: "/sell" },
                { label: "My Account / Dashboard", to: accountHref },
                { label: "Support & Help", to: "/support" },
              ].map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 flex items-center justify-between hover:text-orange-400 transition-colors"
                >
                  <span>{item.label}</span>
                  <ChevronRight size={14} className="text-slate-500" />
                </Link>
              ))}
            </div>

            {!user ? (
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-800">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-center rounded-lg bg-white/10 text-white font-semibold"
                >
                  Log In
                </Link>
                <Link
                  to="/signup"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-center rounded-lg bg-[#F97316] text-white font-semibold"
                >
                  Sign Up
                </Link>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                <Link to={accountHref} onClick={() => setMobileMenuOpen(false)} className="text-orange-400 font-semibold">
                  Open Dashboard →
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                  }}
                  className="text-red-400 font-semibold"
                >
                  Sign Out
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
              <LanguageToggle buttonClassName="flex items-center gap-1 text-xs font-semibold text-slate-200 bg-white/10 border border-white/15 px-2.5 py-1.5 rounded-lg" />
              <ThemeToggle />
            </div>
          </div>
        )}
      </header>

      {lensOpen && (
        <Suspense fallback={null}>
          <VisualSearchModal onClose={() => setLensOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
