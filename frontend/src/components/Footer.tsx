import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="relative bg-brand-text text-gray-300 mt-16 rounded-t-3xl overflow-hidden">
      <div
        className="absolute inset-x-0 top-0 h-px pointer-events-none"
        style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)" }}
      />
      <div className="max-w-7xl mx-auto px-4 py-10 grid grid-cols-2 md:grid-cols-4 gap-6 text-sm">
        <div>
          <h4 className="text-white font-semibold mb-3">BharathMart</h4>
          <p className="text-gray-400 text-xs leading-relaxed">India Manufactures. BharathMart Connects.</p>
        </div>
        <div>
          <h4 className="text-white font-semibold mb-3">Company</h4>
          <ul className="space-y-1.5">
            <li><Link to="/about" className="hover:text-white">About Us</Link></li>
            <li><Link to="/contact" className="hover:text-white">Contact</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-white font-semibold mb-3">Support</h4>
          <ul className="space-y-1.5">
            <li><Link to="/faq" className="hover:text-white">Help / FAQ</Link></li>
            <li><Link to="/terms" className="hover:text-white">Terms of Use</Link></li>
            <li><Link to="/privacy" className="hover:text-white">Privacy Policy</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-white font-semibold mb-3">For Sellers</h4>
          <ul className="space-y-1.5">
            <li><Link to="/signup" className="hover:text-white">Sell on BharathMart</Link></li>
            <li><Link to="/dashboard/seller" className="hover:text-white">Membership Plans</Link></li>
          </ul>
        </div>
      </div>
      <div className="text-center text-xs text-gray-500 py-4 border-t border-gray-700">
        © {new Date().getFullYear()} BharathMart. All rights reserved.
      </div>
    </footer>
  );
}
