import { Suspense, lazy, useEffect } from "react";
import { Route, Routes, Navigate, useLocation } from "react-router-dom";
import Header from "./components/Header";
import Footer from "./components/Footer";
import CompareBar from "./components/CompareBar";
import FloatingWhatsappButton from "./components/FloatingWhatsappButton";
import MobileBottomNav from "./components/MobileBottomNav";
import RouteErrorBoundary from "./components/RouteErrorBoundary";
import { ErrorBoundary } from "./components/ErrorBoundary";
const Home = lazy(() => import("./pages/Home"));
const LoginPromptModal = lazy(() => import("./components/LoginPromptModal"));
const CookieConsentBanner = lazy(() => import("./components/CookieConsentBanner"));
const BharathBot = lazy(() => import("./components/BharathBot"));
import { api } from "./api/client";
import { useAuthStore } from "./store/authStore";

// Global listener for dynamic import preload failures (new deployment invalidating old chunk hashes)
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", () => {
    window.location.reload();
  });
}

// Route-level code splitting for secondary routes
const CategoryListing = lazy(() => import("./pages/CategoryListing"));
const SearchResults = lazy(() => import("./pages/SearchResults"));
const ProductDetail = lazy(() => import("./pages/ProductDetail"));
const SellerStorefront = lazy(() => import("./pages/SellerStorefront"));
const PostBuyRequirement = lazy(() => import("./pages/PostBuyRequirement"));
const BuyerDashboard = lazy(() => import("./pages/BuyerDashboard"));
const SellerDashboard = lazy(() => import("./pages/SellerDashboard"));
const AdminPanel = lazy(() => import("./pages/AdminPanel"));
const Login = lazy(() => import("./pages/Login"));
const Signup = lazy(() => import("./pages/Signup"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const AccountHelp = lazy(() => import("./pages/AccountHelp"));
const Wishlist = lazy(() => import("./pages/Wishlist"));
const Cart = lazy(() => import("./pages/Cart"));
const Checkout = lazy(() => import("./pages/Checkout"));
const Compare = lazy(() => import("./pages/Compare"));
const Deals = lazy(() => import("./pages/Deals"));
const About = lazy(() => import("./pages/About"));
const TurnkeySolutions = lazy(() => import("./pages/TurnkeySolutions"));
const Industries = lazy(() => import("./pages/Industries"));
const QualityInfrastructure = lazy(() => import("./pages/QualityInfrastructure"));
const Contact = lazy(() => import("./pages/Contact"));
import { useSeo } from "./utils/useSeo";
const NotFound = lazy(() => import("./pages/NotFound"));
const SupportPage = lazy(() => import("./pages/SupportPage"));
const Faq = lazy(() => import("./pages/Faq"));
const TrackOrder = lazy(() => import("./pages/TrackOrder"));
const Terms = lazy(() => import("./pages/Terms"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Suppliers = lazy(() => import("./pages/Suppliers"));
const Sell = lazy(() => import("./pages/Sell"));
const AppDownload = lazy(() => import("./pages/AppDownload"));
const BookService = lazy(() => import("./pages/BookService"));
const ServiceMarketplace = lazy(() => import("./pages/ServiceMarketplace"));
const Careers = lazy(() => import("./pages/Careers"));
const Testimonials = lazy(() => import("./pages/Testimonials"));
const RoiCalculator = lazy(() => import("./pages/RoiCalculator"));
const ClientPanel = lazy(() => import("./pages/ClientPanel"));
const ServicePanel = lazy(() => import("./pages/ServicePanel"));
const SupplierPanel = lazy(() => import("./pages/SupplierPanel"));
const FatPortal = lazy(() => import("./pages/FatPortal"));
const DistributorPortal = lazy(() => import("./pages/DistributorPortal"));
const AgentDashboard = lazy(() => import("./pages/AgentDashboard"));
const AffiliatePortal = lazy(() => import("./pages/AffiliatePortal"));
const DeliveryPortal = lazy(() => import("./pages/DeliveryPortal"));
const DeveloperPortal = lazy(() => import("./pages/DeveloperPortal"));
const ChatPage = lazy(() => import("./pages/ChatPage"));
const SharedQuotationPage = lazy(() => import("./pages/SharedQuotationPage"));

export default function App() {
  // The admin console (see AdminLayout.tsx) is a standalone shell with its
  // own dark sidebar and top bar — not the customer storefront with extra
  // tabs bolted on. So for any /admin route, skip the public site's
  // Header/Footer/decorative blobs/compare bar/WhatsApp button entirely
  // and let AdminPanel render full-bleed; every other route keeps the
  // normal storefront chrome exactly as before.
  const { pathname, search } = useLocation();
  const isAdminConsole = pathname.startsWith("/admin");
  const isSellerConsole = pathname.startsWith("/dashboard/seller");

  useEffect(() => {
    const params = new URLSearchParams(search);
    const aff = params.get("aff")?.trim().toUpperCase();
    const slug = params.get("slug")?.trim();
    if (aff && aff.length >= 3) {
      const prev = localStorage.getItem("bharathmart_aff_tracked");
      localStorage.setItem("bharathmart_aff_code", aff);
      const trackKey = `${aff}:${slug || ""}`;
      if (prev !== trackKey) {
        localStorage.setItem("bharathmart_aff_tracked", trackKey);
        api.post("/ecosystem/affiliates/track-click", { affiliateCode: aff, shortSlug: slug || undefined }).catch(() => undefined);
      }
    }
  }, [search]);

  useEffect(() => {
    const token = localStorage.getItem("bharathmart_token") || localStorage.getItem("technomart_token");
    if (token) {
      api
        .get<{ user: any }>("/auth/me")
        .then((res) => {
          if (res.data?.user) {
            useAuthStore.getState().updateUser(res.data.user);
          }
        })
        .catch(() => undefined);
    }
  }, []);

  if (isAdminConsole) {
    return (
      <ErrorBoundary fallbackTitle="BharathMart Admin Console Incident">
        <RouteErrorBoundary>
          <Suspense fallback={<div className="py-24 text-center text-sm text-gray-400">Loading…</div>}>
            <Routes>
              <Route path="/admin" element={<AdminPanel />} />
              <Route path="/admin/*" element={<AdminPanel />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </ErrorBoundary>
    );
  }

  if (isSellerConsole) {
    return (
      <ErrorBoundary fallbackTitle="BharathMart Seller Hub Incident">
        <RouteErrorBoundary>
          <Suspense fallback={<div className="py-24 text-center text-sm text-slate-400">Loading Seller Hub…</div>}>
            <Routes>
              <Route path="/dashboard/seller" element={<SellerDashboard />} />
              <Route path="/dashboard/seller/*" element={<SellerDashboard />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary fallbackTitle="BharathMart Core Framework Incident">
      <div className="min-h-screen flex flex-col relative overflow-x-clip w-full min-w-full bg-gradient-to-br from-[#F4F7FC] via-[#F8F5FF] to-[#FFF6F2] dark:from-[#0B1120] dark:via-[#0F172A] dark:to-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Classic ambient radial blobs so glassmorphism cards catch soft color */}
      <div className="decor-blob w-[420px] h-[420px] bg-brand-blue/12 -top-28 -left-24 dark:bg-brand-blue/10" aria-hidden="true" />
      <div className="decor-blob w-[380px] h-[380px] bg-brand-purple/10 top-[28%] -right-24 dark:bg-brand-purple/10" aria-hidden="true" />
      <div className="decor-blob w-[360px] h-[360px] bg-brand-red/8 bottom-24 left-[8%] dark:bg-brand-red/5" aria-hidden="true" />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-brand-blue focus:text-white focus:font-bold"
      >
        Skip to main content
      </a>
      <Header />
      <main id="main-content" tabIndex={-1} className="flex-1 relative pb-16 md:pb-0 focus:outline-none">
        <RouteErrorBoundary>
          <Suspense fallback={<div className="py-24 text-center text-sm text-gray-400">Loading…</div>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/products" element={<CategoryListing />} />
            <Route path="/category/:slug" element={<CategoryListing />} />
            <Route path="/search" element={<SearchResults />} />
            <Route path="/products/:id" element={<ProductDetail />} />
            <Route path="/product/:id" element={<ProductDetail />} />
            <Route path="/sellers/:id" element={<SellerStorefront />} />
            <Route path="/post-requirement" element={<PostBuyRequirement />} />
            <Route path="/post-buy-requirement" element={<PostBuyRequirement />} />
            <Route path="/get-quote" element={<Navigate to="/post-requirement" replace />} />
            <Route path="/industry-we-serve" element={<Industries />} />
            <Route path="/industries" element={<Industries />} />
            <Route path="/turnkey-solutions" element={<TurnkeySolutions />} />
            <Route path="/turnkey" element={<Navigate to="/turnkey-solutions" replace />} />
            <Route path="/roi-calculator" element={<RoiCalculator />} />
            <Route path="/roi" element={<Navigate to="/roi-calculator" replace />} />
            <Route path="/payback-calculator" element={<Navigate to="/roi-calculator" replace />} />
            <Route path="/quality-infrastructure" element={<QualityInfrastructure />} />
            <Route path="/infrastructure" element={<Navigate to="/quality-infrastructure" replace />} />
            <Route path="/quality" element={<Navigate to="/quality-infrastructure" replace />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/book-service" element={<BookService />} />
            <Route path="/services" element={<ServiceMarketplace />} />
            <Route path="/services/:id" element={<ServiceMarketplace />} />
            <Route path="/service" element={<Navigate to="/services" replace />} />
            <Route path="/careers" element={<Careers />} />
            <Route path="/jobs" element={<Navigate to="/careers" replace />} />
            <Route path="/testimonials" element={<Testimonials />} />
            <Route path="/dashboard" element={<BuyerDashboard />} />
            <Route path="/dashboard/buyer" element={<BuyerDashboard />} />
            <Route path="/dashboard/client" element={<ClientPanel />} />
            <Route path="/portal/client" element={<Navigate to="/dashboard/client" replace />} />
            <Route path="/client" element={<Navigate to="/dashboard/client" replace />} />

            <Route path="/dashboard/service" element={<ServicePanel />} />
            <Route path="/portal/service" element={<Navigate to="/dashboard/service" replace />} />
            <Route path="/service-portal" element={<Navigate to="/dashboard/service" replace />} />

            <Route path="/dashboard/supplier" element={<SupplierPanel />} />
            <Route path="/supplier-portal" element={<SupplierPanel />} />
            <Route path="/portal/supplier" element={<Navigate to="/dashboard/supplier" replace />} />
            <Route path="/vendor-portal" element={<Navigate to="/dashboard/supplier" replace />} />

            <Route path="/dashboard/fat" element={<FatPortal />} />
            <Route path="/fat-portal" element={<FatPortal />} />
            <Route path="/portal/fat" element={<Navigate to="/fat-portal" replace />} />

            <Route path="/dashboard/distributor" element={<DistributorPortal />} />
            <Route path="/distributor-portal" element={<DistributorPortal />} />
            <Route path="/portal/distributor" element={<Navigate to="/distributor-portal" replace />} />

            <Route path="/dashboard/products" element={<Navigate to="/dashboard/seller?tab=products" replace />} />
            <Route path="/products/manage" element={<Navigate to="/dashboard/seller?tab=products" replace />} />
            <Route path="/dashboard/agent" element={<AgentDashboard />} />
            <Route path="/dashboard/affiliate" element={<AffiliatePortal />} />
            <Route path="/associates" element={<AffiliatePortal />} />
            <Route path="/dashboard/delivery" element={<DeliveryPortal />} />
            <Route path="/fleet-portal" element={<DeliveryPortal />} />
            <Route path="/developer-portal" element={<DeveloperPortal />} />
            <Route path="/sp-api" element={<DeveloperPortal />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/account-help" element={<AccountHelp />} />
            <Route path="/agent/login" element={<Navigate to="/login" replace />} />
            <Route path="/agent/signup" element={<Navigate to="/signup" replace />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/deals" element={<Deals />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/quotations/shared/:token" element={<SharedQuotationPage />} />
            <Route path="/faq" element={<Faq />} />
            <Route path="/track-order" element={<TrackOrder />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/sell" element={<Sell />} />
            <Route path="/app" element={<AppDownload />} />
            <Route path="/download" element={<AppDownload />} />
            <Route path="/hi" element={<Navigate to="/" replace />} />
            <Route path="/machine" element={<Navigate to="/products" replace />} />
            <Route path="/machines" element={<Navigate to="/products" replace />} />
            <Route path="/machinery" element={<Navigate to="/products" replace />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </main>
      <Footer />
      <CompareBar />
      <FloatingWhatsappButton />
      <Suspense fallback={null}>
        <BharathBot />
        <LoginPromptModal />
        <CookieConsentBanner />
      </Suspense>
      <MobileBottomNav />
    </div>
  </ErrorBoundary>
);
}
