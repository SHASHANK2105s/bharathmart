/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          blue: "#1A3FA0",
          red: "#E63946",
          yellow: "#FFC93C",
          purple: "#6C3EC9",
          bg: "#F7F8FA",
          text: "#1F2430",
        },
      },
      fontFamily: {
        display: ["Poppins", "Sora", "sans-serif"],
        body: ["Inter", "Roboto", "sans-serif"],
      },
      borderRadius: {
        card: "14px",
      },
      boxShadow: {
        card: "0 2px 10px rgba(31, 36, 48, 0.08)",
        "card-hover": "0 8px 24px rgba(26, 63, 160, 0.16)",
        glass: "0 8px 32px rgba(31, 36, 48, 0.12)",
        "glass-sm": "0 4px 16px rgba(31, 36, 48, 0.10)",
        "glass-lg": "0 20px 60px rgba(31, 36, 48, 0.18)",
        "glass-hover": "0 16px 44px rgba(26, 63, 160, 0.22)",
        "glass-inset": "inset 0 1px 0 0 rgba(255,255,255,0.6), inset 0 0 0 1px rgba(255,255,255,0.15)",
      },
      backgroundImage: {
        "hero-gradient": "linear-gradient(135deg, #1A3FA0 0%, #6C3EC9 100%)",
        "gold-gradient": "linear-gradient(135deg, #FFC93C 0%, #F4A100 100%)",
        "hot-gradient": "linear-gradient(135deg, #E63946 0%, #FF7A45 100%)",
        "premium-gradient": "linear-gradient(135deg, #6C3EC9 0%, #C43ECF 100%)",
        "glass-sheen": "linear-gradient(135deg, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0.08) 60%, rgba(255,255,255,0) 100%)",
        "glass-sheen-soft": "linear-gradient(180deg, rgba(255,255,255,0.65) 0%, rgba(255,255,255,0) 70%)",
      },
      backdropBlur: {
        xs: "2px",
      },
    },
  },
  plugins: [],
};
