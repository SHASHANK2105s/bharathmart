import { Route, Routes } from "react-router-dom";
import Header from "./components/Header";
import Footer from "./components/Footer";
import CompareBar from "./components/CompareBar";
import Home from "./pages/Home";
import CategoryListing from "./pages/CategoryListing";
import SearchResults from "./pages/SearchResults";
import ProductDetail from "./pages/ProductDetail";
import SellerStorefront from "./pages/SellerStorefront";
import PostBuyRequirement from "./pages/PostBuyRequirement";
import BuyerDashboard from "./pages/BuyerDashboard";
import SellerDashboard from "./pages/SellerDashboard";
import AdminPanel from "./pages/AdminPanel";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import AgentLogin from "./pages/AgentLogin";
import AgentSignup from "./pages/AgentSignup";
import AgentDashboard from "./pages/AgentDashboard";
import Wishlist from "./pages/Wishlist";
import Cart from "./pages/Cart";
import Checkout from "./pages/Checkout";
import Compare from "./pages/Compare";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Faq from "./pages/Faq";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";

export default function App() {
  return (
    <div className="min-h-screen flex flex-col relative">
      {/* Sitewide decorative blurred color blobs — gives glass panels a
          colored backdrop to read against on every page, not just the hero. */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="decor-blob w-[28rem] h-[28rem] bg-brand-blue/10 -top-24 -left-24" />
        <div className="decor-blob w-96 h-96 bg-brand-purple/10 top-1/3 -right-32" />
        <div className="decor-blob w-80 h-80 bg-brand-yellow/10 bottom-0 left-1/4" />
        <div className="decor-blob w-72 h-72 bg-brand-red/10 bottom-1/4 -right-10" />
      </div>

      <Header />
      <main className="flex-1 relative">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/category/:slug" element={<CategoryListing />} />
          <Route path="/search" element={<SearchResults />} />
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/sellers/:id" element={<SellerStorefront />} />
          <Route path="/post-requirement" element={<PostBuyRequirement />} />
          <Route path="/dashboard/buyer" element={<BuyerDashboard />} />
          <Route path="/dashboard/seller" element={<SellerDashboard />} />
          <Route path="/dashboard/agent" element={<AgentDashboard />} />
          <Route path="/admin" element={<AdminPanel />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/agent/login" element={<AgentLogin />} />
          <Route path="/agent/signup" element={<AgentSignup />} />
          <Route path="/wishlist" element={<Wishlist />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />
        </Routes>
      </main>
      <Footer />
      <CompareBar />
    </div>
  );
}
