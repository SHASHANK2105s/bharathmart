import { Link, useNavigate } from "react-router-dom";
import { ShoppingCart, Package, Minus, Plus, Trash2 } from "lucide-react";
import { useCartStore } from "../store/cartStore";

export default function Cart() {
  const { items, updateQuantity, remove, totalAmount, sellerIds } = useCartStore();
  const navigate = useNavigate();
  const multiSeller = sellerIds().size > 1;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-1 flex items-center gap-2">
        <ShoppingCart className="text-brand-blue" size={22} /> My Cart
      </h1>
      <p className="text-sm text-gray-500 mb-6">Review your items before checkout.</p>

      {items.length === 0 ? (
        <div className="text-center text-gray-400 py-16">
          Your cart is empty — browse products and add them here.
        </div>
      ) : (
        <div className="grid md:grid-cols-3 gap-6">
          <div className="md:col-span-2 space-y-3">
            {multiSeller && (
              <div className="card p-4 text-sm text-brand-red bg-brand-red/5">
                Items from more than one seller are in your cart — checkout only supports one seller at a
                time. Remove items so everything left is from a single seller.
              </div>
            )}

            {items.map((item) => (
              <div key={item.productId} className="card p-4 flex items-center gap-4">
                <div className="w-16 h-16 shrink-0 rounded-xl bg-white/50 backdrop-blur-sm border border-white/40 flex items-center justify-center text-gray-300 overflow-hidden">
                  {item.product.images?.[0] ? (
                    <img src={item.product.images[0]} alt={item.product.name} className="w-full h-full object-cover" />
                  ) : (
                    <Package size={28} />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <Link to={`/products/${item.productId}`} className="font-semibold text-sm hover:text-brand-blue line-clamp-1">
                    {item.product.name}
                  </Link>
                  <p className="text-xs text-gray-500">
                    {item.product.seller?.companyName ?? "Seller"} · ₹
                    {item.product.priceMin ?? item.product.priceMax ?? 0} / unit
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                      className="icon-btn-glass text-gray-400 hover:text-brand-blue"
                      aria-label="Decrease quantity"
                    >
                      <Minus size={13} />
                    </button>
                    <span className="text-sm font-semibold w-8 text-center">{item.quantity}</span>
                    <button
                      onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                      className="icon-btn-glass text-gray-400 hover:text-brand-blue"
                      aria-label="Increase quantity"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <p className="font-bold text-sm text-brand-blue">
                    ₹{(item.quantity * (item.product.priceMin ?? item.product.priceMax ?? 0)).toLocaleString("en-IN")}
                  </p>
                  <button
                    onClick={() => remove(item.productId)}
                    className="text-gray-400 hover:text-brand-red"
                    aria-label="Remove item"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="card p-5 h-fit">
            <h3 className="font-semibold text-sm mb-3">Order Summary</h3>
            <div className="flex justify-between text-sm mb-4">
              <span className="text-gray-500">Total</span>
              <span className="font-bold text-brand-blue">₹{totalAmount().toLocaleString("en-IN")}</span>
            </div>
            <button
              onClick={() => navigate("/checkout")}
              disabled={multiSeller}
              className="btn-primary w-full"
            >
              Proceed to Checkout
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
