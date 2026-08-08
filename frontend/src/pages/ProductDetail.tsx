import { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { Package, ShieldCheck, Star, ShoppingCart } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import InquiryModal from "../components/InquiryModal";
import ReportButton from "../components/ReportButton";
import { useCartStore } from "../store/cartStore";
import { useAuthStore } from "../store/authStore";

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState<Product | null>(null);
  const [showInquiry, setShowInquiry] = useState(false);
  const [activeImage, setActiveImage] = useState(0);
  const [added, setAdded] = useState(false);
  const addToCart = useCartStore((state) => state.add);
  const { user } = useAuthStore();

  useEffect(() => {
    if (!id) return;
    api.get(`/products/${id}`).then((res) => {
      setProduct(res.data);
      setActiveImage(0);
    });
  }, [id]);

  if (!product) return <div className="max-w-7xl mx-auto px-4 py-16 text-center text-gray-400">Loading...</div>;

  const priceLabel =
    product.priceMin && product.priceMax ? `₹${product.priceMin} – ₹${product.priceMax} / unit` : "Price on request";

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
        <div>
          <div className="aspect-square bg-white/70 backdrop-blur-md rounded-2xl border border-white/50 ring-1 ring-white/40 shadow-glass flex items-center justify-center text-gray-300 overflow-hidden">
            {product.images && product.images.length > 0 ? (
              <img
                src={product.images[activeImage] ?? product.images[0]}
                alt={product.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <Package size={80} />
            )}
          </div>
          {product.images && product.images.length > 1 && (
            <div className="flex gap-2 mt-3 overflow-x-auto">
              {product.images.map((url, i) => (
                <button
                  key={url}
                  onClick={() => setActiveImage(i)}
                  className={`w-16 h-16 shrink-0 rounded-lg overflow-hidden border-2 backdrop-blur-sm transition-all duration-200 ${
                    i === activeImage ? "border-brand-blue shadow-glass-sm" : "border-transparent hover:border-brand-blue/30"
                  }`}
                >
                  <img src={url} alt={`${product.name} ${i + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <h1 className="font-display font-bold text-2xl mb-2">{product.name}</h1>
          <p className="text-brand-blue font-bold text-xl mb-1">{priceLabel}</p>
          {product.moq && <p className="text-sm text-gray-500 mb-4">Minimum Order Quantity: {product.moq} units</p>}

          <p className="text-sm text-brand-text/80 mb-6 leading-relaxed">{product.description}</p>

          {product.specs && Object.keys(product.specs).length > 0 && (
            <div className="mb-6">
              <h3 className="font-semibold text-sm mb-2">Specifications</h3>
              <table className="w-full text-sm rounded-xl overflow-hidden bg-white/60 backdrop-blur-sm border border-white/50 ring-1 ring-white/30">
                <tbody>
                  {Object.entries(product.specs).map(([k, v]) => (
                    <tr key={k} className="odd:bg-white/40">
                      <td className="px-3 py-2 font-medium capitalize w-1/3">{k}</td>
                      <td className="px-3 py-2">{String(v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <button onClick={() => setShowInquiry(true)} className="btn-primary">
            Get Best Price
          </button>
          {(!user || user.role === "BUYER") && (
            <button
              onClick={() => {
                addToCart(product, product.moq || 1);
                setAdded(true);
              }}
              className="btn-secondary ml-3 inline-flex items-center gap-1.5"
            >
              <ShoppingCart size={15} /> Add to Cart
            </button>
          )}
          {added && (
            <button onClick={() => navigate("/cart")} className="ml-3 text-sm text-brand-blue underline">
              Added — view cart
            </button>
          )}
          {product.catalogPdfUrl && (
            <a
              href={product.catalogPdfUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary ml-3 inline-block"
            >
              Download Catalog (PDF)
            </a>
          )}

          {product.seller && (
            <Link to={`/sellers/${product.seller.id}`} className="card p-4 mt-6 flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-brand-blue/10 flex items-center justify-center text-brand-blue">
                <ShieldCheck size={22} />
              </div>
              <div className="flex-1">
                <p className="font-semibold text-sm">{product.seller.companyName}</p>
                <p className="text-xs text-gray-500">{product.seller.city}</p>
              </div>
              <div className="flex items-center gap-1 text-brand-yellow text-sm">
                <Star size={16} fill="currentColor" /> {product.seller.rating.toFixed(1)}
              </div>
            </Link>
          )}
        </div>
      </div>

      <div className="mt-6">
        <ReportButton targetType="PRODUCT" targetId={product.id} />
      </div>

      {showInquiry && product.seller && (
        <InquiryModal
          sellerId={product.seller.id}
          productId={product.id}
          productName={product.name}
          onClose={() => setShowInquiry(false)}
        />
      )}
    </div>
  );
}
