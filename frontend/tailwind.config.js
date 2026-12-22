/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      screens: {
        xs: "480px",
      },
      colors: {
        brand: {
          navy: "#0F172A",
          blue: "#1A3FA0",
          orange: "#F97316",
          saffron: "#FF9900",
          red: "#E63946",
          yellow: "#FFC93C",
          purple: "#6C3EC9",
          bg: "#F8FAFC",
          surface: "#FFFFFF",
          border: "#E2E8F0",
          text: "#0F172A",
          muted: "#475569",
        },
        // Dark theme surfaces: a cool navy family (not pure black) that
        // sits naturally under the blue/purple hero-gradient and glass
        // system, instead of fighting it. bg < surface < surface2 is the
        // elevation ramp — same idea as the light theme's white/70 → white/80
        // card hover step, just inverted.
        dark: {
          bg: "#0B0F1A",
          surface: "#131A2B",
          surface2: "#1B2438",
          border: "#2A3550",
          text: "#E7EAF3",
          textMuted: "#96A0B8",
        },
      },
      fontFamily: {
        display: ["Poppins", "Sora", "sans-serif"],
        body: ["Inter", "Roboto", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderRadius: {
        card: "14px",
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 16px rgba(15, 23, 42, 0.04)",
        "card-hover": "0 10px 28px rgba(26, 63, 160, 0.12), 0 2px 6px rgba(15, 23, 42, 0.05)",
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
      animation: {
        "fade-in-up": "fade-in-up 0.5s ease-out both",
        "marquee": "marquee 28s linear infinite",
        "marquee-reverse": "marquee-reverse 28s linear infinite",
      },
      keyframes: {
        "fade-in-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "marquee": {
          "0%": { transform: "translateX(0%)" },
          "100%": { transform: "translateX(-50%)" },
        },
        "marquee-reverse": {
          "0%": { transform: "translateX(-50%)" },
          "100%": { transform: "translateX(0%)" },
        },
      },
    },
  },
  plugins: [],
};
