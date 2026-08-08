import { Mail, Phone, MapPin } from "lucide-react";

export default function Contact() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="card p-8">
        <h1 className="font-display font-bold text-2xl mb-6">Contact Us</h1>
        <div className="space-y-4 text-sm">
          <div className="flex items-center gap-3">
            <span className="icon-btn-glass text-brand-blue">
              <Mail size={16} />
            </span>
            <span>support@bharathmart.example</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="icon-btn-glass text-brand-blue">
              <Phone size={16} />
            </span>
            <span>1800-000-0000 (toll-free, Mon–Sat 9am–7pm IST)</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="icon-btn-glass text-brand-blue">
              <MapPin size={16} />
            </span>
            <span>BharathMart HQ, Bengaluru, Karnataka, India</span>
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-8">
          For product- or order-specific questions, use the "Get Best Price" button on the relevant listing so
          the right seller sees your message directly.
        </p>
      </div>
    </div>
  );
}
