import { Suspense, lazy, useEffect } from "react";
import { Route, Routes, Navigate, useLocation } from "react-router-dom";
import Header from "./components/Header";
import Footer from "./components/Footer";
import CompareBar from "./components/CompareBar";
import FloatingWhatsappButton from "./components/FloatingWhatsappButton";
import LoginPromptModal from "./components/LoginPromptModal";
import CookieConsentBanner from "./components/CookieConsentBanner";
import MobileBottomNav from "./components/MobileBottomNav";
import MotionCursorAura from "./components/motion/MotionCursorAura";
import RouteErrorBoundary from "./components/RouteErrorBoundary";
import { ErrorBoundary } from "./components/ErrorBoundary";
const Home = lazy(() => import("./pages/Home"));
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
const AgentDashboard = lazy(() => import("./pages/AgentDashboard"));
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
const SupportPage = lazy(() => import("./pages/SupportPage"));
const Faq = lazy(() => import("./pages/Faq"));
const TrackOrder = lazy(() => import("./pages/TrackOrder"));
const Terms = lazy(() => import("./pages/Terms"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Suppliers = lazy(() => import("./pages/Suppliers"));
const Sell = lazy(() => import("./pages/Sell"));
const AppDownload = lazy(() => import("./pages/AppDownload"));
const BookService = lazy(() => import("./pages/BookService"));
const Careers = lazy(() => import("./pages/Careers"));
const Testimonials = lazy(() => import("./pages/Testimonials"));
const RoiCalculator = lazy(() => import("./pages/RoiCalculator"));
const ClientPanel = lazy(() => import("./pages/ClientPanel"));
const ServicePanel = lazy(() => import("./pages/ServicePanel"));
const SupplierPanel = lazy(() => import("./pages/SupplierPanel"));
const FatPortal = lazy(() => import("./pages/FatPortal"));
const DistributorPortal = lazy(() => import("./pages/DistributorPortal"));
const ChatPage = lazy(() => import("./pages/ChatPage"));
const SharedQuotationPage = lazy(() => import("./pages/SharedQuotationPage"));

export default function App() {
  // The admin console (see AdminLayout.tsx) is a standalone shell with its
  // own dark sidebar and top bar — not the customer storefront with extra
  // tabs bolted on. So for any /admin route, skip the public site's
  // Header/Footer/decorative blobs/compare bar/WhatsApp button entirely
  // and let AdminPanel render full-bleed; every other route keeps the
  // normal storefront chrome exactly as before.
  const { pathname } = useLocation();
  const isAdminConsole = pathname.startsWith("/admin");

  useEffect(() => {
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = `${window.location.origin}${pathname}`;
  }, [pathname]);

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
      <RouteErrorBoundary>
        <Suspense fallback={<div className="py-24 text-center text-sm text-gray-400">Loading…</div>}>
          <Routes>
            <Route path="/admin" element={<AdminPanel />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    );
  }

  return (
    <ErrorBoundary fallbackTitle="TechnoMart Core Framework Incident">
      <div className="min-h-screen flex flex-col relative overflow-x-hidden w-full min-w-full">
      {/* Sitewide High-Contrast Multi-Spectrum Ambient Atmospheric Canvas */}
      <MotionCursorAura />
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="decor-blob w-[38rem] h-[38rem] bg-emerald-500/20 -top-32 -left-20 rounded-full blur-[150px]" />
        <div className="decor-blob w-[42rem] h-[42rem] bg-cyan-500/20 top-1/4 -right-28 rounded-full blur-[160px]" />
        <div className="decor-blob w-[36rem] h-[36rem] bg-blue-600/18 bottom-1/3 -left-10 rounded-full blur-[150px]" />
        <div className="decor-blob w-[32rem] h-[32rem] bg-amber-500/15 bottom-10 right-1/4 rounded-full blur-[140px]" />
      </div>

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
            <Route path="/service" element={<Navigate to="/book-service" replace />} />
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
            <Route path="/portal/supplier" element={<Navigate to="/dashboard/supplier" replace />} />
            <Route path="/vendor-portal" element={<Navigate to="/dashboard/supplier" replace />} />

            <Route path="/dashboard/fat" element={<FatPortal />} />
            <Route path="/fat-portal" element={<FatPortal />} />
            <Route path="/portal/fat" element={<Navigate to="/fat-portal" replace />} />

            <Route path="/dashboard/distributor" element={<DistributorPortal />} />
            <Route path="/distributor-portal" element={<DistributorPortal />} />
            <Route path="/portal/distributor" element={<Navigate to="/distributor-portal" replace />} />

            <Route path="/dashboard/seller" element={<SellerDashboard />} />
            <Route path="/dashboard/products" element={<Navigate to="/dashboard/seller?tab=products" replace />} />
            <Route path="/products/manage" element={<Navigate to="/dashboard/seller?tab=products" replace />} />
            <Route path="/dashboard/agent" element={<ServicePanel />} />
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
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </main>
      <Footer />
      <CompareBar />
      <FloatingWhatsappButton />
      <LoginPromptModal />
      <CookieConsentBanner />
      <MobileBottomNav />
    </div>
  </ErrorBoundary>
);
}
