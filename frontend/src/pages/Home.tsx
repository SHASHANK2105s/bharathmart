import { FormEvent, useEffect, useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Search,
  ArrowRight,
  CheckCircle2,
  PhoneCall,
  ShieldCheck,
  Factory,
  Cpu,
  Layers,
  Sparkles,
  Award,
  Globe2,
  FileText,
  Sliders,
  ChevronRight,
  ChevronLeft,
  ExternalLink,
  MessageCircle,
  Clock,
  Wrench,
  Check,
  Star,
  Zap,
  Building2,
  Phone,
  Mail,
  MapPin,
  HelpCircle,
  Play,
  X,
  Video,
  Settings,
  Target,
  Gauge,
  ClipboardCheck,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import { Category, Product, PromoBanner, SellerProfile } from "../types";
import { useAuthStore } from "../store/authStore";
import { useTheme } from "../context/ThemeContext";
import ProductCard from "../components/ProductCard";
import RecentlyViewed from "../components/RecentlyViewed";
import AIRecommendations from "../components/AIRecommendations";
import PromoBannerCarousel from "../components/PromoBannerCarousel";
import { useSelectedCity } from "../components/LocationSelector";
import {
  TECHNOPAC_COMPANY,
  MACHINERY_CATEGORIES,
  TECHNOPAC_PRODUCTS,
  TURNKEY_SOLUTIONS_LIST,
  INDUSTRY_SECTORS,
  CLIENT_TESTIMONIALS,
  PACKAGING_MATERIALS,
  GLOBAL_CLIENT_PARTNERS,
  TOP_NOTCH_PRODUCTS,
  WHY_PARTNER_POINTS,
  MachineryProduct,
  PackagingMaterialItem,
} from "../data/technopacData";
import TrendingCategoriesMirrorCarousel from "../components/TrendingCategoriesMirrorCarousel";
import MotionHero from "../components/motion/MotionHero";
import ScrollytellingMotion from "../components/motion/ScrollytellingMotion";
import CenterstageSpotlightZoom from "../components/motion/CenterstageSpotlightZoom";
import PerspectiveCardsMotion from "../components/motion/PerspectiveCardsMotion";
import VirtualStudioShowroom from "../components/motion/VirtualStudioShowroom";
import TurnkeyLineEstimator from "../components/TurnkeyLineEstimator";
import { useSeo } from "../utils/useSeo";

interface MachineryVideoDemo {
  id: string;
  title: string;
  category: string;
  speed: string;
  accuracy: string;
  plc: string;
  image: string;
  videoDuration: string;
  videoUrl: string;
  description: string;
  specs: { label: string; value: string }[];
}

const MACHINERY_VIDEO_DEMOS: MachineryVideoDemo[] = [
  {
    id: "demo-vffs-multihead",
    title: "High-Speed Continuous VFFS Multihead Pouch Packing System",
    category: "VFFS & Form-Fill-Seal",
    speed: "120 Pouches / Min",
    accuracy: "±0.2g loadcell precision",
    plc: "Siemens S7-1500 + 10\" Schneider Touch HMI",
    image: "/content/product-image.jpeg",
    videoDuration: "2:45 min demo",
    videoUrl: "/videos/industry-bg-dark.mp4",
    description: "Continuous motion twin-belt vertical form-fill-seal system integrated with 14-head combination weigher for snacks, dry fruits, lentils, and confectionery.",
    specs: [
      { label: "Operating Speed", value: "80 – 120 bags / minute" },
      { label: "Pouch Format", value: "Pillow, Gusseted, Doypack pouch" },
      { label: "Weight Range", value: "10g – 1,000g per cycle" },
      { label: "Frame Material", value: "Stainless Steel SS304 / SS316 food-grade" },
      { label: "Pneumatic Control", value: "Festo / SMC valve manifold" },
    ],
  },
  {
    id: "demo-cup-tray-sealer",
    title: "Rotary Indexing Cup & Tray Sealing System with Gas Flushing (MAP)",
    category: "Thermoforming & Tray Sealing",
    speed: "60 Trays / Min",
    accuracy: "Hermetic heat seal leak-free",
    plc: "Delta Industrial PLC + Servo Indexing Drive",
    image: "/content/herobanner1.png",
    videoDuration: "3:12 min demo",
    videoUrl: "/videos/techno-header-banner.mp4",
    description: "Automated rotary turntable container sealing for ready-to-eat meals, curd cups, dairy sweets, and pharmaceuticals with sterile nitrogen gas flushing.",
    specs: [
      { label: "Output Capacity", value: "2,400 – 3,600 cups / hour" },
      { label: "Residual Oxygen", value: "< 0.5% with MAP gas purge" },
      { label: "Film Cutting", value: "Precision servo-driven contour shear" },
      { label: "Temperature Control", value: "Omron PID auto-tuning ±1°C" },
      { label: "Tooling Change", value: "Quick-release tool swap < 15 mins" },
    ],
  },
  {
    id: "demo-auger-powder-filler",
    title: "Precision Servo Auger Powder Filling & Rotary Capping Line",
    category: "Auger & Volumetric Fillers",
    speed: "45 – 65 Bottles / Min",
    accuracy: "±0.5% gravimetric accuracy",
    plc: "Omron Sysmac Motion Controller",
    image: "/content/heroBanner2.png",
    videoDuration: "2:10 min demo",
    videoUrl: "/videos/hero-bg.mp4",
    description: "Twin-head servo driven auger dosing machine with dust extraction hood and conveyorized rotary chuck capping for protein powder, spices, and chemicals.",
    specs: [
      { label: "Filling Range", value: "50g – 2,500g bottle / jar" },
      { label: "Dust Extraction", value: "Integrated laminar negative-pressure hood" },
      { label: "Agitator Drive", value: "Independent gear motor for hopper flow" },
      { label: "Safety Interlock", value: "No-container no-fill optical sensor" },
      { label: "Cleanability", value: "Tool-less hopper split for rapid washdown" },
    ],
  },
  {
    id: "demo-case-packer-taper",
    title: "End-of-Line Automated Case Packer & Robotic Palletizer",
    category: "Secondary Automation & Case Packing",
    speed: "25 Cartons / Min",
    accuracy: "100% tape adherence & barcode scan",
    plc: "Rockwell Allen-Bradley GuardLogix Safety PLC",
    image: "/content/herobanner3.png",
    videoDuration: "2:30 min demo",
    videoUrl: "/videos/category-listing-bg.mp4",
    description: "Automated secondary packaging line featuring carton erector, top & bottom self-adhesive taping, delta pick-and-place packer, and palletizer integration.",
    specs: [
      { label: "Packaging Rate", value: "Up to 25 shippers / minute" },
      { label: "Tape Width", value: "48mm – 75mm BOPP pressure-sensitive" },
      { label: "Delta Robot", value: "4-axis high-speed payload gripper" },
      { label: "Reject Mechanism", value: "Pneumatic pusher for underweight cases" },
      { label: "Line Sync", value: "EtherNet/IP integration with upstream packers" },
    ],
  },
  {
    id: "demo-bagging-stitching",
    title: "Heavy-Duty 25 – 50kg Open Mouth Bagging & Conveyor Sewing Line",
    category: "Bulk Bagging & Baling",
    speed: "400 Bags / Hour",
    accuracy: "Class III OIML ±20g per 50kg",
    plc: "Schneider Electric M241 + Dual Loadcell Gross Weigher",
    image: "/content/product-image.jpeg",
    videoDuration: "3:40 min demo",
    videoUrl: "/videos/industry-bg-dark.mp4",
    description: "Rugged bulk bagging station for rice, flour, grains, fertilizer, and animal feeds with dust-tight bag mouth clamp and automated Fischbein sewing head.",
    specs: [
      { label: "Bag Weight Scope", value: "10kg, 25kg, and 50kg bags" },
      { label: "Bag Types", value: "PP Woven, HDPE, Multi-wall kraft paper" },
      { label: "Sewing Head", value: "High-speed oil-bath lubricated seam" },
      { label: "Conveyor Length", value: "3.0m motorized slat / belt conveyor" },
      { label: "Gross Weigher", value: "Dual shear-beam stainless loadcells" },
    ],
  },
  {
    id: "demo-ribbon-blender",
    title: "Industrial Ribbon Blender & Pneumatic Vacuum Conveyor System",
    category: "Processing Machinery & Blenders",
    speed: "1,500 Kg / Batch",
    accuracy: "CV < 3% homogeneity in 6 mins",
    plc: "ABB Variable Frequency Inverter Drive",
    image: "/content/herobanner1.png",
    videoDuration: "1:55 min demo",
    videoUrl: "/videos/techno-header-banner.mp4",
    description: "Heavy-duty counter-flow double helical ribbon blender engineered for dry masala mixes, health powders, nutraceuticals, and chemical masterbatches.",
    specs: [
      { label: "Working Capacity", value: "500 to 3,000 Liters" },
      { label: "Discharge Valve", value: "Pneumatic knife gate zero-dead-space" },
      { label: "Surface Finish", value: "Mirror polish Ra < 0.4 µm interior" },
      { label: "Safety System", value: "Pneumatic interlock grid on top lid" },
      { label: "Vacuum Transfer", value: "Dense-phase pneumatic intake hopper" },
    ],
  },
];

const PROJECT_LIFECYCLE_STAGES = [
  {
    step: "01",
    title: "Requirement Analysis",
    subtitle: "Plant audit & throughput sizing",
    icon: Target,
    color: "from-blue-500 to-cyan-500",
    description: "Detailed evaluation of production targets, package dimensions, substrate barrier requirements, factory floor footprint, and automation objectives.",
    deliverables: ["Product Flowability Analysis", "Cycle Time Calculations", "Factory Layout Mapping"],
  },
  {
    step: "02",
    title: "Feasibility Study",
    subtitle: "Technical & financial viability",
    icon: FileText,
    color: "from-cyan-500 to-teal-500",
    description: "Comprehensive engineering simulation and capital expenditure modeling to ensure optimal ROI, minimal utility consumption, and rapid payback.",
    deliverables: ["Cost-Benefit Sizing", "OEE Target Projections", "Pneumatic & Electrical Load Report"],
  },
  {
    step: "03",
    title: "Engineering Design",
    subtitle: "3D CAD & custom automation",
    icon: Settings,
    color: "from-teal-500 to-emerald-500",
    description: "Parametric 3D SolidWorks design of framing, servo linkages, pneumatic routing, electrical safety interlocks, and user-friendly touch HMI panels.",
    deliverables: ["Full 3D Plant Assembly", "Electrical Schematics", "Bill of Materials (BOM)"],
  },
  {
    step: "04",
    title: "Precision Execution",
    subtitle: "Coimbatore 50,000 Sq. Ft. works",
    icon: Factory,
    color: "from-emerald-500 to-green-500",
    description: "In-house CNC machining, laser plate cutting, TIG precision welding of food-grade SS304/SS316, and ISO 9001:2015 rigorous assembly standards.",
    deliverables: ["CNC Precision Machining", "SS304 Hygienic Fabrication", "Internal Stage Quality Checks"],
  },
  {
    step: "05",
    title: "Commissioning & FAT",
    subtitle: "Rigorous Factory Acceptance Testing",
    icon: Gauge,
    color: "from-green-500 to-amber-500",
    description: "72-hour continuous dry-run and full-speed test runs with actual customer film and product before dispatch. Official FAT sign-off certificate issued.",
    deliverables: ["72h Dry & Wet Run Trials", "Loadcell & Speed Calibration", "Official FAT Certification"],
  },
  {
    step: "06",
    title: "Handover & 24/7 AMC",
    subtitle: "Training, spares & lifetime care",
    icon: ClipboardCheck,
    color: "from-amber-500 to-orange-500",
    description: "On-site installation by senior technicians, comprehensive operator certification, SOP documentation, and guaranteed pan-India AMC desk response.",
    deliverables: ["Operator SOP Certification", "Genuine Spare Parts Kit", "24/7 Emergency Service SLA"],
  },
];

export default function Home() {
  useSeo({
    title: "BharathMart — India's B2B Wholesale & Industrial Marketplace",
    description: "Source verified Indian manufacturers, packaging machinery, B2B bulk RFQs, enterprise procurement workflows, and escrow-protected orders.",
  });
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<string>("all");
  const [activeModalProduct, setActiveModalProduct] = useState<MachineryProduct | null>(null);
  const [activeVideoDemo, setActiveVideoDemo] = useState<MachineryVideoDemo | null>(null);

  // Hero Carousel State (4 Technopac Hero slides)
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isHoveredHero, setIsHoveredHero] = useState(false);

  // Packaging Material Interactive Selector State (Matches Technopac signature feature)
  const [activeMaterialIndex, setActiveMaterialIndex] = useState(0);
  const [isTransitioningMaterial, setIsTransitioningMaterial] = useState(false);

  // Industry Showcase State
  const [activeIndustryIndex, setActiveIndustryIndex] = useState(0);

  // Interactive Product Wizard State (Matches Technopac Product Wizard)
  const [wizardStep, setWizardStep] = useState(1);
  const [wizardIndustry, setWizardIndustry] = useState<string>("Food Processing");
  const [wizardFormat, setWizardFormat] = useState<string>("Pouch / Sachet");
  const [wizardSpeed, setWizardSpeed] = useState<string>("60 – 120 Packs/Min");
  const [wizardScope, setWizardScope] = useState<string>("Integrated Turnkey Line");
  const [wizardCompleted, setWizardCompleted] = useState(false);

  // Quick RFQ Form State
  const [rfqSubmitted, setRfqSubmitted] = useState(false);
  const [rfqData, setRfqData] = useState({
    name: "",
    email: "",
    phone: "",
    machineryInterest: "VFFS & Multihead Weighing",
    message: "",
  });

  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { theme } = useTheme();
  const { t } = useTranslation();
  const selectedCity = useSelectedCity();
  const [liveDeals, setLiveDeals] = useState<Product[]>([]);
  const [trendingProducts, setTrendingProducts] = useState<Product[]>([]);
  const [featuredSellers, setFeaturedSellers] = useState<SellerProfile[]>([]);
  const [promoBanners, setPromoBanners] = useState<PromoBanner[]>([]);
  const [wizardMatches, setWizardMatches] = useState<Product[]>([]);
  const [rfqError, setRfqError] = useState("");
  const [rfqSubmitting, setRfqSubmitting] = useState(false);

  useEffect(() => {
    const cityParam = selectedCity && selectedCity !== "All India" ? { city: selectedCity } : {};
    api.get<Category[]>("/categories").then((res) => setCategories(res.data || [])).catch(() => {});
    api.get<PromoBanner[]>("/promo-banners").then((res) => setPromoBanners(res.data || [])).catch(() => {});
    api.get<Product[]>("/products/deals", { params: cityParam }).then((res) => setLiveDeals((res.data || []).slice(0, 4))).catch(() => {});
    api.get<Product[]>("/products", { params: { sort: "popular", limit: "8", ...cityParam } }).then((res) => setTrendingProducts((res.data || []).slice(0, 8))).catch(() => {});
    api.get<SellerProfile[]>("/sellers", { params: cityParam }).then((res) => setFeaturedSellers((res.data || []).slice(0, 6))).catch(() => {});
  }, [selectedCity]);

  useEffect(() => {
    if (wizardStep !== 4) return;
    const kw = wizardFormat.split(" ")[0];
    api.get<Product[]>("/products", { params: { q: kw, limit: "3" } })
      .then((res) => setWizardMatches((res.data || []).slice(0, 3)))
      .catch(() => setWizardMatches([]));
  }, [wizardStep, wizardFormat]);

  // Technopac Hero Slides
  const heroSlides = [
    {
      tag: "Automation Experts",
      company: "Technopac",
      titlePrefix: "End-to-End",
      titleHighlight: "Packaging Solutions",
      highlightGradient: "from-blue-400 via-cyan-300 to-emerald-400",
      description: "Technopac delivers reliable packaging automation for Food, Pharma, Chemical, and FMCG industries.",
      borderAccent: "border-blue-500",
      image: "/content/herobanner1.png",
      primaryCta: "Explore All Products",
      primaryLink: "/products",
      secondaryCta: "Start Product Wizard",
      secondaryLink: "/products?mode=wizard",
    },
    {
      tag: "Certified Quality",
      company: "Technopac",
      titlePrefix: "Precision-Driven",
      titleHighlight: "Engineering",
      highlightGradient: "from-emerald-400 via-teal-300 to-cyan-400",
      description: "ISO-certified manufacturing with strict quality control ensuring durability, accuracy, and compliance across every machine.",
      borderAccent: "border-emerald-500",
      image: "/content/heroBanner2.png",
      primaryCta: "Quality Infrastructure",
      primaryLink: "/quality-infrastructure",
      secondaryCta: "Turnkey Plant Solutions",
      secondaryLink: "/turnkey-solutions",
    },
    {
      tag: "Pan-India Service",
      company: "Technopac",
      titlePrefix: "Reliable Support",
      titleHighlight: "Nationwide",
      highlightGradient: "from-amber-400 via-orange-400 to-yellow-300",
      description: "Pan-India service network with rapid deployment, genuine spare parts support, and 24/7 video diagnosis.",
      borderAccent: "border-amber-500",
      image: "/content/herobanner3.png",
      primaryCta: "Connect With Engineers",
      primaryLink: "/contact",
      secondaryCta: "Book Service Call",
      secondaryLink: "/contact?type=service",
    },
    {
      tag: "Turnkey Execution",
      company: "Technopac",
      titlePrefix: "Complete Turnkey",
      titleHighlight: "Automation Plants",
      highlightGradient: "from-cyan-300 via-blue-400 to-indigo-400",
      description: "From raw processing and secondary packaging to end-of-line case packing and automated robotic palletizing.",
      borderAccent: "border-cyan-500",
      image: "/content/product-image.jpeg",
      primaryCta: "View Turnkey Plants",
      primaryLink: "/turnkey-solutions",
      secondaryCta: "Estimate Your Line",
      secondaryLink: "#turnkey-wizard",
    },
  ];

  // Auto-rotate Hero Slides
  useEffect(() => {
    if (isHoveredHero) return;
    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroSlides.length);
    }, 6000);
    return () => clearInterval(interval);
  }, [isHoveredHero, heroSlides.length]);

  // Handle Packaging Material Selector click with smooth fade animation
  const handleMaterialSelect = (index: number) => {
    if (index === activeMaterialIndex) return;
    setIsTransitioningMaterial(true);
    setTimeout(() => {
      setActiveMaterialIndex(index);
      setIsTransitioningMaterial(false);
    }, 250);
  };

  const handleRfqSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setRfqError("");
    const description = `[${rfqData.machineryInterest}] ${rfqData.message.trim() || "Technical quotation request"} — Contact: ${rfqData.name} (${rfqData.phone}, ${rfqData.email})`;
    if (!user) {
      navigate(`/post-requirement?product=${encodeURIComponent(rfqData.machineryInterest)}&description=${encodeURIComponent(description)}`);
      return;
    }
    const defaultCat = categories[0]?.id;
    if (!defaultCat) {
      navigate(`/post-requirement?product=${encodeURIComponent(rfqData.machineryInterest)}`);
      return;
    }
    setRfqSubmitting(true);
    try {
      await api.post("/inquiries/buy-requirements", {
        categoryId: defaultCat,
        description,
        endUseApplication: rfqData.machineryInterest,
        deliveryCity: selectedCity && selectedCity !== "All India" ? selectedCity : undefined,
      });
      setRfqSubmitted(true);
      setRfqData({
        name: "",
        email: "",
        phone: "",
        machineryInterest: "VFFS & Multihead Weighing",
        message: "",
      });
    } catch (err: any) {
      setRfqError(err?.response?.data?.error || "Could not submit RFQ — please complete via Post Requirement.");
    } finally {
      setRfqSubmitting(false);
    }
  };

  const filteredProducts = useMemo(() => {
    return selectedCategoryTab === "all"
      ? TECHNOPAC_PRODUCTS
      : TECHNOPAC_PRODUCTS.filter((p) => p.categorySlug === selectedCategoryTab);
  }, [selectedCategoryTab]);

  const activeMaterial = useMemo(
    () => PACKAGING_MATERIALS[activeMaterialIndex] || PACKAGING_MATERIALS[0],
    [activeMaterialIndex]
  );

  return (
    <div className="min-h-screen bg-[#040812] text-slate-100 transition-colors selection:bg-emerald-500 selection:text-white">
      {/* =========================================================================
          THE TECHNOMART MOTION UI SUITE (INSPIRED BY DUBAI MOTION REVEAL VIDEO)
          ========================================================================= */}
      
      {/* 1. Motion Hero: Kinetic Typography, 3D Perspective Tilt, Telemetry HUD & Synthesizer */}
      <MotionHero />

      {/* 2. Scrollytelling Kinetic Statements: 25+ Years Legacy / 50k Sq Ft Works / 72h FAT Testing */}
      <ScrollytellingMotion />

      {/* 3. Centerstage 3D Spotlight & Deep Zoom: Bugatti-Style Studio reveal for Technopac Flagship Machinery */}
      <CenterstageSpotlightZoom />

      {/* 4. Perspective 3D Floating Cards: "We Don't Just Build Machines. We Engineer Production Value" */}
      <PerspectiveCardsMotion />

      {/* 5. Split-Screen Studio Showroom: Bold Model Codes, Technical Specs & Neon Ambience Switcher */}
      <VirtualStudioShowroom />

      {/* =========================================================================
          SECTION 2: LEADING THE FUTURE OF PACKAGING TECHNOLOGY (HIGH-CONTRAST STATS)
          ========================================================================= */}
      <section className="py-20 lg:py-28 bg-[#040814]/90 border-b border-white/10 relative overflow-hidden backdrop-blur-md">
        {/* Subtle Ambient Radial Highlight */}
        <div className="absolute top-1/2 left-1/4 -translate-y-1/2 w-96 h-96 bg-emerald-500/10 rounded-full blur-[130px] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="grid lg:grid-cols-12 gap-12 items-center">
            {/* Left Column: Heading and Story */}
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold uppercase tracking-wider shadow-[0_0_15px_rgba(16,185,129,0.2)]">
                <ShieldCheck size={14} /> Certified Engineering Excellence
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-tight">
                Leading the Future of Packaging Technology
              </h2>
              <p className="text-slate-300 text-base leading-relaxed">
                Headquartered in Coimbatore, India, Technopac Automation has set the global benchmark for high-speed, hygienic, and precise packaging automation for over 25 years. We empower manufacturing leaders worldwide with custom machinery and turnkey processing lines built for zero downtime.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 pt-2">
                <Link
                  to="/about"
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold rounded-xl text-sm transition shadow-lg shadow-emerald-500/25"
                >
                  <span>Our 25-Year Journey</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/quality-infrastructure"
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold rounded-xl text-sm transition"
                >
                  <span>50k Sq. Ft. Plant Tour</span>
                </Link>
              </div>
            </div>

            {/* Right Column: 4 Value Cards with High-Contrast KPIs */}
            <div className="lg:col-span-7 grid sm:grid-cols-2 gap-5">
              <div className="p-7 rounded-2xl bg-slate-900/80 border border-white/10 hover:border-emerald-500/40 shadow-2xl hover:shadow-[0_0_30px_rgba(16,185,129,0.15)] transition-all group">
                <div className="w-12 h-12 rounded-xl bg-blue-600/30 border border-blue-500/40 text-blue-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <Factory size={24} />
                </div>
                <div className="text-3xl font-black text-white mb-1">25+ Years</div>
                <div className="text-sm font-bold text-blue-400 mb-2">Decades of Legacy</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Founded in 1999, perfecting machinery design, continuous motion VFFS, and industrial blending technology.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-slate-900/80 border border-white/10 hover:border-emerald-500/40 shadow-2xl hover:shadow-[0_0_30px_rgba(16,185,129,0.15)] transition-all group">
                <div className="w-12 h-12 rounded-xl bg-emerald-600/30 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <Globe2 size={24} />
                </div>
                <div className="text-3xl font-black text-white mb-1">40+ Partners</div>
                <div className="text-sm font-bold text-emerald-400 mb-2">Global Client Trust</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Serving Fortune 500 & national giants including Nestlé, ITC, P&G, Britannia, Amul, and Glenmark.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-slate-900/80 border border-white/10 hover:border-emerald-500/40 shadow-2xl hover:shadow-[0_0_30px_rgba(16,185,129,0.15)] transition-all group">
                <div className="w-12 h-12 rounded-xl bg-amber-500/30 border border-amber-500/40 text-amber-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <Cpu size={24} />
                </div>
                <div className="text-3xl font-black text-white mb-1">500+</div>
                <div className="text-sm font-bold text-amber-400 mb-2">Installed Installations</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Active packaging lines delivering precision bagging, liquid bottling, and secondary carton packing.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-slate-900/80 border border-white/10 hover:border-emerald-500/40 shadow-2xl hover:shadow-[0_0_30px_rgba(16,185,129,0.15)] transition-all group">
                <div className="w-12 h-12 rounded-xl bg-purple-600/30 border border-purple-500/40 text-purple-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <Award size={24} />
                </div>
                <div className="text-3xl font-black text-white mb-1">99.4%</div>
                <div className="text-sm font-bold text-purple-400 mb-2">Uptime Reliability</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Engineered with premium Schneider Electric / Siemens PLC components and heavy-gauge SS304/SS316L frames.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3: INFINITE MARQUEE OF 40+ GLOBAL CLIENT LOGOS (HIGH-CONTRAST)
          ========================================================================= */}
      <section className="py-16 bg-[#03060F] border-b border-white/10 overflow-hidden relative">
        <div className="max-w-7xl mx-auto px-4 text-center mb-8">
          <h2 className="text-xs font-bold text-emerald-400 uppercase tracking-[0.25em]">
            Joining 40+ Global Partners in Food, Pharma, and Chemical Sectors
          </h2>
        </div>

        {/* Dual Fade Mask Marquee Wrapper */}
        <div className="relative overflow-hidden w-full">
          {/* Left Gradient Fade */}
          <div className="absolute left-0 top-0 bottom-0 w-20 sm:w-40 bg-gradient-to-r from-[#03060F] to-transparent z-10 pointer-events-none" />
          {/* Right Gradient Fade */}
          <div className="absolute right-0 top-0 bottom-0 w-20 sm:w-40 bg-gradient-to-l from-[#03060F] to-transparent z-10 pointer-events-none" />

          {/* Scrolling Logos */}
          <div className="flex w-max flex-nowrap animate-marquee gap-8 sm:gap-14 items-center py-4">
            {GLOBAL_CLIENT_PARTNERS.map((client, idx) => (
              <div
                key={`client-1-${idx}`}
                className="flex items-center justify-center min-w-[100px] sm:min-w-[140px] px-4 py-2 bg-white/5 rounded-xl border border-white/5 hover:border-white/20 transition-all duration-300"
              >
                <img
                  src={client.logo}
                  alt={client.name}
                  className="max-h-10 sm:max-h-14 w-auto object-contain filter brightness-110 hover:scale-110 transition-transform duration-300"
                />
              </div>
            ))}
            {/* Duplicated for seamless infinite ticker */}
            {GLOBAL_CLIENT_PARTNERS.map((client, idx) => (
              <div
                key={`client-2-${idx}`}
                className="flex items-center justify-center min-w-[100px] sm:min-w-[140px] px-4 py-2 bg-white/5 rounded-xl border border-white/5 hover:border-white/20 transition-all duration-300"
              >
                <img
                  src={client.logo}
                  alt={client.name}
                  className="max-h-10 sm:max-h-14 w-auto object-contain filter brightness-110 hover:scale-110 transition-transform duration-300"
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3.5: TRENDING CATEGORIES (3D MIRROR-BASED CAROUSEL SLIDES)
          ========================================================================= */}
      <TrendingCategoriesMirrorCarousel />

      {/* =========================================================================
          SECTION 3.6: LIVE MARKETPLACE DISCOVERY HUB (Deals, Trending, Sellers, Personalized)
          ========================================================================= */}
      <section className="py-12 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-10">
        {promoBanners.length > 0 && <PromoBannerCarousel banners={promoBanners} />}

        {user?.role === "BUYER" && (
          <AIRecommendations mode="personalized" title="Recommended For Your Procurement" />
        )}

        <RecentlyViewed />

        {trendingProducts.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold">
                  Trending Across BharathMart{selectedCity && selectedCity !== "All India" ? ` in ${selectedCity}` : ""}
                </h2>
                <p className="text-xs text-slate-400">Most viewed industrial &amp; retail listings right now</p>
              </div>
              <Link to="/products" className="text-xs font-semibold text-emerald-400 hover:underline">
                View all catalog →
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {trendingProducts.slice(0, 4).map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        )}

        {liveDeals.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold">Active Marketplace Deals</h2>
                <p className="text-xs text-slate-400">Verified B2C limited-time offers</p>
              </div>
              <Link to="/deals" className="text-xs font-semibold text-amber-400 hover:underline">
                All deals →
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {liveDeals.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        )}

        {featuredSellers.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold">Featured Verified Suppliers</h2>
                <p className="text-xs text-slate-400">Approved manufacturers and B2B/B2C storefronts</p>
              </div>
              <Link to="/suppliers" className="text-xs font-semibold text-blue-400 hover:underline">
                Browse directory →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {featuredSellers.map((s) => (
                <Link key={s.id} to={`/sellers/${s.id}`} className="card p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-sm truncate">{s.companyName}</p>
                    <p className="text-xs text-slate-400 truncate">
                      {s.city || "India"}{s.state ? `, ${s.state}` : ""} · {s.accountType}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {s.verificationStatus === "VERIFIED" && (
                      <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        Verified
                      </span>
                    )}
                    <p className="text-xs text-amber-400 font-semibold mt-1">{s.rating > 0 ? `${s.rating.toFixed(1)} ★` : "New"}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* =========================================================================
          SECTION 4: INNOVATIVE PACKAGING & AUTOMATION FOR MODERN INDUSTRIES
          ========================================================================= */}
      <section className="py-20 lg:py-28 bg-[#060D1B]/95 border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2 block">
              Multi-Sector Engineering
            </span>
            <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight mb-4">
              Innovative Packaging & Automation for Modern Industries
            </h2>
            <p className="text-slate-300 text-base">
              Custom-built machinery tailored to the rigorous hygiene, speed, and safety specifications of each sector.
            </p>
          </div>

          {/* Sector Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-center gap-3 mb-12">
            {[
              { name: "Food Processing & Packaging", image: "/content/foodImage.png" },
              { name: "Pharmaceutical & Biotech", image: "/content/pharmaImage.png" },
              { name: "Chemical & Agro-Chemical", image: "/content/chemicalImage.png" },
              { name: "Automobile Industry", image: "/content/automobileImage.png" },
              { name: "Special Turnkey Projects", image: "/content/turnkeyImage.png" },
            ].map((sector, index) => (
              <button
                key={index}
                onClick={() => setActiveIndustryIndex(index)}
                className={`px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold transition-all duration-200 ${
                  activeIndustryIndex === index
                    ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/30 scale-105 border border-emerald-400"
                    : "bg-slate-900/90 text-slate-300 border border-white/10 hover:border-emerald-500/50 hover:text-white"
                }`}
              >
                {sector.name}
              </button>
            ))}
          </div>

          {/* Active Industry Showcase Card */}
          {(() => {
            const sectors = [
              {
                title: "Food Processing & Packaging",
                description:
                  "Technopac delivers high-speed packaging lines for pouches, snacks, spices, grains, and ready-to-eat foods. Our automated solutions ensure maximum hygiene, shelf-life preservation with nitrogen flushing, and zero product breakage.",
                image: "/content/foodImage.png",
                highlights: [
                  "Sanitary SS304/SS316L Food-Contact Surfaces",
                  "Gentle Z-Bucket Elevators & Multihead Weighing",
                  "Nitrogen Gas Flush for Extended Shelf Life",
                  "Up to 120 Pouches Per Minute Continuous Motion",
                ],
                link: "/industries?sector=food",
              },
              {
                title: "Pharmaceutical & Biotech",
                description:
                  "Precision-engineered machines for cleanroom liquid filling, sterile bottle washing, ROPP capping, and secondary carton checkweighing. Built in strict compliance with WHO-GMP and US FDA 21 CFR Part 11 validation guidelines.",
                image: "/content/pharmaImage.png",
                highlights: [
                  "Class 100 LAF Cleanroom Tunnel Compatibility",
                  "CIP/SIP Automated Washdown Loops",
                  "Complete 21 CFR Part 11 Audit Trail History",
                  "No-Bottle No-Fill Drip-Free Servo Nozzles",
                ],
                link: "/industries?sector=pharma",
              },
              {
                title: "Chemical & Agro-Chemical",
                description:
                  "Heavy-duty packaging and filling systems tailored for aggressive liquids, fertilizer powders, and corrosive agrochemicals. Safe, ATEX flameproof, and abrasion-resistant engineering for harsh production environments.",
                image: "/content/chemicalImage.png",
                highlights: [
                  "Corrosion-Proof Hardened Augers & Valves",
                  "Gross/Net Weighing for 10kg to 50kg Heavy Sacks",
                  "Automated High-Speed Bag Stitching & Sealing",
                  "Robotic End-of-Line Palletizing Integration",
                ],
                link: "/industries?sector=chemicals",
              },
              {
                title: "Automobile Industry",
                description:
                  "Automated component packaging, strapping, corrosion-inhibitor (VCI) bag insertion, and heavy carton handling engineered for OEM and aftermarket automotive supply chains.",
                image: "/content/automobileImage.png",
                highlights: [
                  "Heavy Component Handling & Slat Conveyors",
                  "VCI Anti-Corrosion Film Insertion & Seal",
                  "Automated Box Strapping & Taping",
                  "High-Load Robotic Pick-and-Place Cells",
                ],
                link: "/industries?sector=automobile",
              },
              {
                title: "Special Turnkey Projects",
                description:
                  "Complete end-to-end automation from raw material bulk storage and ribbon blending to secondary case packaging and automated stretch wrapping. Built in our 50,000 sq ft Coimbatore manufacturing plant.",
                image: "/content/turnkeyImage.png",
                highlights: [
                  "3D Digital Twin Line Simulation & Optimization",
                  "Central SCADA & IoT Telemetry Architecture",
                  "Full Factory Acceptance Testing (FAT) in Coimbatore",
                  "Complete On-Site Commissioning & Operator Training",
                ],
                link: "/turnkey-solutions",
              },
            ];
            const current = sectors[activeIndustryIndex] || sectors[0];
            return (
              <div className="bg-slate-900/90 rounded-3xl p-6 sm:p-10 lg:p-12 shadow-2xl border border-white/15 grid lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-7 space-y-6">
                  <div className="inline-block px-3.5 py-1 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold rounded-md">
                    Sector Spotlight
                  </div>
                  <h3 className="text-2xl sm:text-4xl font-black text-white">
                    {current.title}
                  </h3>
                  <p className="text-slate-300 text-base leading-relaxed">
                    {current.description}
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3 pt-2">
                    {current.highlights.map((h, i) => (
                      <div key={i} className="flex items-start gap-2.5">
                        <CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                        <span className="text-xs sm:text-sm font-semibold text-slate-200">
                          {h}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-4 flex gap-4">
                    <Link
                      to={current.link}
                      className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
                    >
                      <span>Explore Sector Engineering</span>
                      <ArrowRight size={14} />
                    </Link>
                    <Link
                      to="/post-requirement"
                      className="inline-flex items-center gap-2 px-6 py-3 border border-white/20 hover:bg-white/10 text-white font-bold rounded-xl text-xs sm:text-sm transition"
                    >
                      <span>Request Proposal</span>
                    </Link>
                  </div>
                </div>

                <div className="lg:col-span-5 relative aspect-[4/3] rounded-2xl overflow-hidden shadow-2xl border border-white/20 bg-slate-950">
                  <img
                    src={current.image}
                    alt={current.title}
                    className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  <div className="absolute bottom-4 left-4 right-4 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-between">
                    <span>Engineered by Technopac</span>
                    <span className="bg-emerald-500 px-2.5 py-1 rounded-sm text-[10px] text-slate-950 font-black">Verified Production</span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      {/* =========================================================================
          SECTION 5: FIND SOLUTIONS BY PACKAGING MATERIAL (HIGH-CONTRAST 3D CARD)
          ========================================================================= */}
      <section className="w-full py-20 lg:py-28 px-4 sm:px-6 lg:px-16 bg-[#040812] border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto mb-12 sm:mb-16 text-center">
          <h2 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight mb-4 text-white mx-auto max-w-3xl">
            Find Solutions by Packaging Material
          </h2>
          <p className="text-slate-300 text-base sm:text-lg max-w-2xl mx-auto">
            Technopac provides specialized machinery designed for specific packaging formats. Select a format below to view compatible machines.
          </p>
        </div>

        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-8 lg:gap-20 items-center">
          {/* Left Column: 3D Animated Machine Display Card */}
          <div className="flex flex-col gap-4">
            <div className="relative h-[320px] sm:h-[460px] lg:h-[540px] w-full rounded-2xl sm:rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.8)] bg-gradient-to-br from-slate-950 via-[#0A1324] to-slate-950 border border-emerald-500/35 p-4 sm:p-6 flex flex-col justify-between ring-1 ring-white/10">
              {/* Radial Dot Backdrop */}
              <div
                className="absolute inset-0 opacity-15 pointer-events-none"
                style={{
                  backgroundImage: "radial-gradient(circle at 2px 2px, #10B981 1.5px, transparent 0)",
                  backgroundSize: "28px 28px",
                }}
              />

              {/* Centered Packaging Product Image */}
              <div className="absolute inset-0 flex items-center justify-center p-6 sm:p-8">
                <img
                  src={activeMaterial.image}
                  alt={activeMaterial.name}
                  loading="lazy"
                  decoding="async"
                  className={`w-full h-full max-h-[200px] sm:max-h-[340px] object-contain transition-all duration-700 ease-out filter drop-shadow-[0_15px_30px_rgba(0,0,0,0.9)] ${
                    isTransitioningMaterial
                      ? "opacity-0 scale-75 blur-sm"
                      : "opacity-100 scale-100 blur-0"
                  }`}
                />
              </div>

              {/* Shading Overlays */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/40 pointer-events-none" />

              {/* Top Details */}
              <div className="relative z-10 flex items-start justify-between gap-3 sm:gap-4">
                <div>
                  <h3
                    className={`text-xl sm:text-3xl font-black text-white drop-shadow-md transition-all duration-500 ${
                      isTransitioningMaterial ? "opacity-0 -translate-x-4" : "opacity-100 translate-x-0"
                    }`}
                  >
                    {activeMaterial.title}
                  </h3>
                  <div className="h-1.5 w-16 sm:w-24 bg-gradient-to-r from-emerald-400 to-cyan-400 rounded-full mt-1.5 sm:mt-2" />
                </div>
                <span className="bg-emerald-500 text-slate-950 text-[10px] sm:text-xs font-black uppercase px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full shadow-lg shrink-0">
                  {activeMaterial.name}
                </span>
              </div>

              {/* Bottom Details & Progress */}
              <div className="relative z-10 space-y-3 sm:space-y-4">
                <p
                  className={`text-white text-[11px] sm:text-sm bg-black/60 backdrop-blur-md p-3 sm:p-4 rounded-xl border border-white/15 transition-all duration-500 line-clamp-2 sm:line-clamp-none ${
                    isTransitioningMaterial ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"
                  }`}
                >
                  {activeMaterial.description}
                </p>

                {/* Progress Indicators & Counter */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    {PACKAGING_MATERIALS.map((_, i) => (
                      <button
                        key={i}
                        onClick={() => handleMaterialSelect(i)}
                        className={`h-2 sm:h-2.5 rounded-full transition-all duration-300 ${
                          i === activeMaterialIndex ? "w-8 sm:w-10 bg-emerald-400 shadow-md shadow-emerald-400/50" : "w-2 sm:w-2.5 bg-white/30 hover:bg-white/60"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-emerald-400 text-[10px] sm:text-xs font-mono font-bold">
                    0{activeMaterialIndex + 1} / 0{PACKAGING_MATERIALS.length}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Applications Header & Material Pill Selectors */}
          <div className="space-y-5 sm:space-y-6">
            <div className="inline-flex items-center gap-2 text-xs sm:text-sm text-emerald-400 font-bold uppercase tracking-wider">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
              <span>Applications</span>
            </div>

            <h3 className="text-2xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-tight">
              Packaging solutions designed for <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-300">
                every industry need
              </span>
            </h3>

            <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
              Explore a wide range of packaging formats engineered for safety, durability, and efficiency across industries. Technopac builds custom machinery tailored to every substrate, pouch geometry, and filling speed.
            </p>

            {/* Row 1 of Material Pills */}
            <div className="space-y-2.5 sm:space-y-3 pt-2">
              <div className="flex flex-wrap gap-2 sm:gap-3">
                {PACKAGING_MATERIALS.slice(0, 3).map((item, idx) => (
                  <button
                    key={item.id}
                    onClick={() => handleMaterialSelect(idx)}
                    className={`px-3.5 sm:px-6 py-2 sm:py-3 rounded-full text-xs sm:text-sm font-bold transition-all duration-200 active:scale-95 ${
                      activeMaterialIndex === idx
                        ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/40 scale-102 border border-emerald-400"
                        : "bg-slate-900/90 text-slate-200 border border-white/10 hover:border-emerald-500/50 hover:bg-slate-800"
                    }`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>

              {/* Row 2 of Material Pills */}
              <div className="flex flex-wrap gap-2 sm:gap-3">
                {PACKAGING_MATERIALS.slice(3).map((item, idx) => {
                  const actualIdx = idx + 3;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleMaterialSelect(actualIdx)}
                      className={`px-3.5 sm:px-6 py-2 sm:py-3 rounded-full text-xs sm:text-sm font-bold transition-all duration-200 active:scale-95 ${
                        activeMaterialIndex === actualIdx
                          ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/40 scale-102 border border-emerald-400"
                          : "bg-slate-900/90 text-slate-200 border border-white/10 hover:border-emerald-500/50 hover:bg-slate-800"
                      }`}
                    >
                      {item.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compatible Machines for Active Format */}
            <div className="bg-slate-900/90 p-5 rounded-2xl border border-white/15 space-y-3 mt-4">
              <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                Compatible Machinery Systems ({activeMaterial.name})
              </div>
              <div className="flex flex-wrap gap-2">
                {activeMaterial.compatibleMachines.map((m, i) => (
                  <span
                    key={i}
                    className="px-3 py-1.5 rounded-lg bg-slate-950 text-slate-200 text-xs font-semibold border border-white/10"
                  >
                    {m}
                  </span>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                <span className="font-semibold text-slate-300">
                  Standard Output Speed: <strong className="text-emerald-400">{activeMaterial.outputSpeed}</strong>
                </span>
                <Link
                  to="/products"
                  className="font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                >
                  <span>Browse Models</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 6: OUR TOP-NOTCH PRODUCTS (CYBER-DARK FEATURED MACHINERY)
          ========================================================================= */}
      <section className="py-20 lg:py-28 bg-[#060E1E] border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <div className="flex items-center justify-center gap-2 mb-3">
              <Star className="w-6 h-6 text-yellow-400 fill-current drop-shadow-[0_0_10px_rgba(250,204,21,0.5)]" />
              <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
                Our Top-Notch Products
              </h2>
            </div>
            <p className="text-slate-300 text-base sm:text-lg">
              Industry-leading solutions trusted by global customers
            </p>
          </div>

          {/* 3 Top Notch Product Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {TOP_NOTCH_PRODUCTS.map((prod) => (
              <div
                key={prod.id}
                className="relative group overflow-hidden isolate rounded-3xl bg-slate-900 border border-white/15 shadow-2xl h-[450px] flex flex-col justify-end p-6 cursor-pointer hover:border-emerald-500/60 hover:shadow-[0_0_40px_rgba(16,185,129,0.25)] transition-all duration-300"
                onClick={() => {
                  const match = TECHNOPAC_PRODUCTS.find((p) => p.name.includes(prod.name.split(" ")[0])) || TECHNOPAC_PRODUCTS[0];
                  setActiveModalProduct(match);
                }}
              >
                {/* Background Image */}
                <img
                  src={prod.image}
                  alt={prod.name}
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105 filter brightness-90"
                />

                {/* Top Category Badge */}
                <div className="absolute top-4 left-4 z-20">
                  <span className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-slate-950/90 text-white shadow-xl border border-white/15 backdrop-blur-md">
                    {prod.category}
                  </span>
                </div>

                {/* Dark Gradient Overlay */}
                <div className="absolute inset-0 z-10 bg-gradient-to-t from-black/95 via-black/60 to-transparent transition-opacity duration-300 opacity-90 group-hover:opacity-100" />

                {/* Slide-Up Content */}
                <div className="relative z-20 space-y-2">
                  <h3 className="text-xl sm:text-2xl font-bold text-white mb-2 leading-tight">
                    {prod.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 line-clamp-3 leading-relaxed">
                    {prod.purpose}
                  </p>

                  {/* Specs Pill List */}
                  <div className="grid grid-cols-2 gap-2 pt-2 text-[11px] text-slate-300 border-t border-white/20">
                    <div>Speed: <strong className="text-emerald-400">{prod.speed}</strong></div>
                    <div>Accuracy: <strong className="text-emerald-400">{prod.accuracy}</strong></div>
                  </div>

                  <div className="pt-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400 group-hover:underline flex items-center gap-1">
                      <span>View Technical Specs</span>
                      <ArrowRight size={13} />
                    </span>
                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-1 rounded-sm bg-white/10 text-white">
                      ISO 9001
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* View All Products CTA */}
          <div className="text-center mt-12">
            <Link
              to="/products"
              className="inline-flex items-center gap-2 px-8 py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-base rounded-full shadow-lg shadow-emerald-500/30 hover:scale-105 transition-all"
            >
              <span>View All Products</span>
              <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 7: COMPLETE INDUSTRIAL MACHINERY CATALOG (8 DIVISIONS)
          ========================================================================= */}
      <section id="machinery-catalog" className="py-20 lg:py-28 bg-[#040711] border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6">
            <div>
              <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider block mb-2">
                Coimbatore Manufacturing Facility
              </span>
              <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
                Industrial Machinery Divisions
              </h2>
            </div>
            <Link
              to="/products?mode=wizard"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold hover:bg-emerald-500/30 transition shadow-md"
            >
              <Sparkles size={14} className="text-yellow-400" />
              <span>Launch Machinery Wizard</span>
            </Link>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-4 mb-8 no-scrollbar">
            <button
              onClick={() => setSelectedCategoryTab("all")}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                selectedCategoryTab === "all"
                  ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/30 border border-emerald-400"
                  : "bg-slate-900/90 text-slate-300 border border-white/10 hover:border-emerald-500/40 hover:text-white"
              }`}
            >
              All Machinery ({TECHNOPAC_PRODUCTS.length})
            </button>
            {MACHINERY_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategoryTab(cat.slug)}
                className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                  selectedCategoryTab === cat.slug
                    ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/30 border border-emerald-400"
                    : "bg-slate-900/90 text-slate-300 border border-white/10 hover:border-emerald-500/40 hover:text-white"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Product Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {filteredProducts.map((prod) => (
              <div
                key={prod.id}
                className="bg-slate-900/80 rounded-2xl border border-white/10 overflow-hidden shadow-2xl hover:shadow-[0_0_35px_rgba(16,185,129,0.2)] hover:border-emerald-500/60 transition-all duration-300 flex flex-col group"
              >
                {/* Image Box */}
                <div className="relative aspect-[4/3] bg-slate-950 p-4 flex items-center justify-center overflow-hidden border-b border-white/10">
                  <img
                    src={prod.imageUrl}
                    alt={prod.name}
                    className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-500"
                  />
                  <span className="absolute top-3 left-3 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-900/90 text-white border border-white/15 shadow-md">
                    {prod.model}
                  </span>
                </div>

                {/* Body Details */}
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1">
                      {prod.categoryName}
                    </div>
                    <h3 className="text-sm font-bold text-white line-clamp-2 leading-snug group-hover:text-emerald-400 transition-colors">
                      {prod.name}
                    </h3>
                    <p className="text-xs text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                      {prod.description}
                    </p>
                  </div>

                  {/* Machine Specs Badges */}
                  <div className="space-y-1.5 pt-2 border-t border-white/10 text-[11px] text-slate-300">
                    <div className="flex justify-between">
                      <span>Speed:</span>
                      <strong className="text-emerald-400 font-semibold">{prod.speed}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Power:</span>
                      <strong className="text-slate-200 font-semibold">{prod.powerRequirement}</strong>
                    </div>
                  </div>

                  {/* Buttons */}
                  <div className="pt-2 flex gap-2">
                    <button
                      onClick={() => setActiveModalProduct(prod)}
                      className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition text-center"
                    >
                      View Specs
                    </button>
                    <Link
                      to="/post-requirement"
                      className="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center justify-center shadow-md"
                      title="Request Quotation"
                    >
                      Quote
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 8: WHY PARTNER WITH TECHNOPAC ? (CYBER-CHAMBER GLOW)
          ========================================================================= */}
      <section className="w-full py-24 md:py-32 bg-gradient-to-b from-[#040711] via-[#041612] to-[#040711] border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2 block">
              Global Trust & Originality
            </span>
            <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
              Why Partner With Technopac ?
            </h2>
            <p className="text-slate-300 text-base sm:text-lg mt-3">
              Certified quality, protected intellectual property, and decades of proven industrial performance.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {WHY_PARTNER_POINTS.map((item) => (
              <div
                key={item.id}
                className="bg-slate-900/90 rounded-3xl p-6 shadow-2xl border border-emerald-500/20 flex flex-col justify-between hover:shadow-[0_0_35px_rgba(16,185,129,0.25)] hover:border-emerald-500/60 hover:-translate-y-1 transition-all duration-300 group"
              >
                <div>
                  {/* Photo Container */}
                  <div className="relative aspect-[16/10] rounded-2xl overflow-hidden mb-5 bg-slate-950 shadow-inner border border-white/10">
                    <img
                      src={item.image}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 filter brightness-95"
                    />
                    <span className="absolute top-3 left-3 bg-slate-950/90 text-white text-[10px] font-black uppercase px-2.5 py-1 rounded-full shadow-lg border border-white/15">
                      {item.badge}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-white mb-2 leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between text-xs font-bold text-emerald-400">
                  <span>Verified Standard</span>
                  <Check size={14} className="text-emerald-400" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 8.5: LIVE MACHINERY VIDEO DEMONSTRATIONS (PARITY WITH TECHNOPAC.NET)
          ========================================================================= */}
      <section className="py-24 bg-[#030712] border-b border-white/10 relative overflow-hidden">
        {/* Background glow highlights */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-emerald-500/10 blur-[130px] rounded-full pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold tracking-wide uppercase shadow-[0_0_20px_rgba(16,185,129,0.2)] mb-3">
              <Video size={13} /> Real Factory Demonstrations
            </span>
            <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
              Machinery in Motion: Video Showcase
            </h2>
            <p className="text-slate-300 text-base sm:text-lg mt-3">
              Watch Technopac high-speed VFFS, continuous auger fillers, tray sealers, and secondary case packing lines running at customer factories and Coimbatore testing bays.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {MACHINERY_VIDEO_DEMOS.map((demo) => (
              <div
                key={demo.id}
                className="bg-slate-900/90 rounded-2xl border border-white/15 overflow-hidden shadow-2xl hover:border-emerald-500/60 hover:shadow-[0_0_35px_rgba(16,185,129,0.25)] transition-all duration-300 flex flex-col justify-between group"
              >
                <div>
                  {/* Video Thumbnail with Hover Overlay & Play Button */}
                  <div
                    onClick={() => setActiveVideoDemo(demo)}
                    className="relative aspect-video bg-slate-950 cursor-pointer overflow-hidden group/thumb"
                  >
                    <img
                      src={demo.image}
                      alt={demo.title}
                      className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform duration-500 filter brightness-90 group-hover/thumb:brightness-100"
                    />
                    <div className="absolute inset-0 bg-slate-950/40 group-hover/thumb:bg-slate-950/20 transition-colors flex items-center justify-center">
                      <div className="w-14 h-14 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center shadow-[0_0_30px_rgba(16,185,129,0.8)] group-hover/thumb:scale-110 group-hover/thumb:bg-emerald-400 transition-all">
                        <Play size={24} className="ml-1 fill-current text-slate-950" />
                      </div>
                    </div>
                    <span className="absolute bottom-3 right-3 bg-black/85 text-white text-[10px] font-bold px-2.5 py-1 rounded-md border border-white/20">
                      {demo.videoDuration}
                    </span>
                    <span className="absolute top-3 left-3 bg-emerald-500/90 text-slate-950 text-[10px] font-black uppercase px-2.5 py-0.5 rounded shadow">
                      {demo.speed}
                    </span>
                  </div>

                  {/* Card Content */}
                  <div className="p-6">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-1.5">
                      {demo.category}
                    </div>
                    <h3
                      onClick={() => setActiveVideoDemo(demo)}
                      className="text-base font-bold text-white leading-snug line-clamp-2 hover:text-emerald-300 cursor-pointer transition"
                    >
                      {demo.title}
                    </h3>
                    <p className="text-xs text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                      {demo.description}
                    </p>

                    <div className="mt-4 pt-4 border-t border-white/10 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Accuracy:</span>
                        <span className="text-white font-semibold">{demo.accuracy}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Controller:</span>
                        <span className="text-emerald-400 font-semibold line-clamp-1">{demo.plc}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Action */}
                <div className="p-6 pt-0">
                  <button
                    onClick={() => setActiveVideoDemo(demo)}
                    className="w-full py-2.5 px-4 rounded-xl bg-white/5 hover:bg-emerald-500 hover:text-slate-950 text-white font-bold text-xs border border-white/10 hover:border-emerald-400 flex items-center justify-center gap-2 transition duration-200"
                  >
                    <span>Watch Full Video & Specs</span>
                    <Play size={12} className="fill-current" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* FAT Visit Callout */}
          <div className="mt-16 bg-gradient-to-r from-emerald-950/60 via-slate-900 to-cyan-950/60 rounded-3xl p-8 border border-emerald-500/30 flex flex-col md:flex-row items-center justify-between gap-6 shadow-2xl">
            <div className="space-y-1 text-center md:text-left">
              <div className="text-sm font-black text-emerald-400 uppercase tracking-wider">
                Witness Your Product Running Live Before Dispatch
              </div>
              <div className="text-xl font-bold text-white">
                Schedule a Live Video Call or Coimbatore Works FAT Demonstration
              </div>
              <p className="text-xs text-slate-300">
                Send your material & films to our testing facility for live trial runs, cycle timing, and seal integrity tests.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/book-service"
                className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-lg transition flex items-center gap-2"
              >
                <Wrench size={14} /> Book FAT / Service
              </Link>
              <Link
                to="/contact"
                className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/15 transition flex items-center gap-2"
              >
                Schedule Factory Tour
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 9: INTERACTIVE PRODUCT WIZARD & LINE ESTIMATOR
          ========================================================================= */}
      <section id="turnkey-wizard" className="py-20 lg:py-28 bg-[#050B16] border-b border-white/10 relative">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="px-3.5 py-1 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-xs font-bold rounded-full shadow-[0_0_15px_rgba(16,185,129,0.2)]">
              Automated Recommendation Engine
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight mt-3 mb-2">
              Technopac Product Wizard
            </h2>
            <p className="text-slate-300 text-sm">
              Answer 4 questions to find the ideal packaging machine or complete turnkey line for your production facility.
            </p>
          </div>

          {/* Wizard Card */}
          <div className="bg-slate-900/90 rounded-3xl p-6 sm:p-10 border border-white/15 shadow-2xl">
            {/* Step Indicators */}
            <div className="flex items-center justify-between mb-8 pb-6 border-b border-white/10">
              {[1, 2, 3, 4].map((step) => (
                <div key={step} className="flex items-center gap-2">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition ${
                      step === wizardStep
                        ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/30 ring-4 ring-emerald-500/30"
                        : step < wizardStep
                        ? "bg-emerald-500 text-slate-950 font-black"
                        : "bg-slate-800 text-slate-500"
                    }`}
                  >
                    {step < wizardStep ? <Check size={14} /> : step}
                  </div>
                  <span className="text-xs font-bold text-slate-200 hidden sm:inline">
                    {step === 1 ? "Industry" : step === 2 ? "Format" : step === 3 ? "Speed" : "Scope"}
                  </span>
                </div>
              ))}
            </div>

            {/* Step 1: Industry */}
            {wizardStep === 1 && (
              <div className="space-y-4">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  Step 1: Select your target industry sector
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  {[
                    "Food Processing",
                    "Pharmaceuticals",
                    "Chemicals & Agro",
                    "FMCG & Personal Care",
                    "Coir & Commodities",
                    "Beverages & Dairy",
                  ].map((ind) => (
                    <button
                      key={ind}
                      onClick={() => setWizardIndustry(ind)}
                      className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl text-left border text-xs sm:text-sm font-bold transition active:scale-95 ${
                        wizardIndustry === ind
                          ? "bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-500/25"
                          : "bg-slate-950/90 text-slate-200 border-white/10 hover:border-emerald-500/50"
                      }`}
                    >
                      {ind}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 2: Format */}
            {wizardStep === 2 && (
              <div className="space-y-4">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  Step 2: Choose primary packaging format
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  {[
                    "Pouch / Sachet (VFFS)",
                    "Bottles & Jars",
                    "Heavy Sacks (10-50kg)",
                    "Tin Cans / Metal",
                    "Cups & Trays (MAP)",
                    "Cartons & Cases",
                  ].map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => setWizardFormat(fmt)}
                      className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl text-left border text-xs sm:text-sm font-bold transition active:scale-95 ${
                        wizardFormat === fmt
                          ? "bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-500/25"
                          : "bg-slate-950/90 text-slate-200 border-white/10 hover:border-emerald-500/50"
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 3: Speed */}
            {wizardStep === 3 && (
              <div className="space-y-4">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  Step 3: Select required production throughput
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  {[
                    "Up to 30 Packs / Min",
                    "30 – 60 Packs / Min",
                    "60 – 120 Packs / Min",
                    "120 – 200 Packs / Min",
                    "High-Speed 200+ BPM",
                  ].map((spd) => (
                    <button
                      key={spd}
                      onClick={() => setWizardSpeed(spd)}
                      className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl text-left border text-xs sm:text-sm font-bold transition active:scale-95 ${
                        wizardSpeed === spd
                          ? "bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-500/25"
                          : "bg-slate-950/90 text-slate-200 border-white/10 hover:border-emerald-500/50"
                      }`}
                    >
                      {spd}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 4: Scope & Instant Recommendation */}
            {wizardStep === 4 && (
              <div className="space-y-5 sm:space-y-6">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  Step 4: Automation Scope & Instant Machine Recommendation
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  {[
                    "Standalone Machine",
                    "Semi-Automatic System",
                    "Integrated Turnkey Line",
                  ].map((scp) => (
                    <button
                      key={scp}
                      onClick={() => setWizardScope(scp)}
                      className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl text-left border text-xs sm:text-sm font-bold transition active:scale-95 ${
                        wizardScope === scp
                          ? "bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-500/25"
                          : "bg-slate-950/90 text-slate-200 border-white/10 hover:border-emerald-500/50"
                      }`}
                    >
                      {scp}
                    </button>
                  ))}
                </div>

                {/* Instant Generated Recommendation */}
                <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-4 sm:p-6 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] sm:text-xs font-bold text-emerald-400 uppercase tracking-wider">
                      Recommended Catalog Configuration
                    </span>
                    <span className="text-[10px] sm:text-xs font-bold bg-emerald-500 text-slate-950 px-2.5 sm:px-3 py-0.5 rounded-full font-black shrink-0">
                      {wizardMatches.length > 0 ? `${wizardMatches.length} Live Matches` : "Custom Engineering"}
                    </span>
                  </div>
                  <h4 className="text-lg sm:text-xl font-bold text-white">
                    {wizardIndustry} • {wizardFormat} System
                  </h4>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    Configured for <strong className="text-white">{wizardSpeed}</strong> under <strong className="text-white">{wizardScope}</strong>.
                  </p>
                  {wizardMatches.length > 0 && (
                    <div className="grid sm:grid-cols-3 gap-2 pt-1">
                      {wizardMatches.map((m) => (
                        <Link
                          key={m.id}
                          to={`/products/${m.id}`}
                          className="p-2.5 rounded-xl bg-white/5 border border-white/10 hover:border-emerald-400 text-xs transition"
                        >
                          <p className="font-bold text-white line-clamp-1">{m.name}</p>
                          <p className="text-[11px] text-emerald-400 mt-0.5">{m.seller?.companyName || "Verified Seller"}</p>
                        </Link>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <Link
                      to="/post-requirement"
                      className="px-5 sm:px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md transition text-center active:scale-95"
                    >
                      Request Detailed CAD & Quote
                    </Link>
                    <a
                      href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
                      className="px-5 sm:px-6 py-3 bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs sm:text-sm rounded-xl transition flex items-center justify-center gap-1.5 active:scale-95 text-center"
                    >
                      <Phone size={13} />
                      <span>Speak with Application Engineer</span>
                    </a>
                  </div>
                </div>
              </div>
            )}

            {/* Wizard Navigation Footer */}
            <div className="flex items-center justify-between mt-8 pt-6 border-t border-white/10">
              <button
                disabled={wizardStep === 1}
                onClick={() => setWizardStep((prev) => Math.max(1, prev - 1))}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition"
              >
                Back
              </button>
              {wizardStep < 4 ? (
                <button
                  onClick={() => setWizardStep((prev) => Math.min(4, prev + 1))}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-md"
                >
                  Next Step
                </button>
              ) : (
                <button
                  onClick={() => setWizardStep(1)}
                  className="px-6 py-2.5 rounded-xl bg-white text-slate-900 font-black text-xs transition hover:bg-slate-200"
                >
                  Restart Wizard
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 9.2: INTERACTIVE TURNKEY PLANT SIZING & UTILITY ESTIMATOR
          ========================================================================= */}
      <section id="turnkey-estimator" className="py-20 bg-[#040914] border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <TurnkeyLineEstimator />
        </div>
      </section>

      {/* =========================================================================
          SECTION 9.5: 6-STAGE TURNKEY EXECUTION LIFECYCLE (1:1 PARITY WITH TECHNOPAC.NET)
          ========================================================================= */}
      <section className="py-24 bg-gradient-to-b from-[#050B16] via-[#040813] to-[#040813] border-b border-white/10 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 text-xs font-bold tracking-wide uppercase shadow-[0_0_20px_rgba(6,182,212,0.2)] mb-3">
              <Layers size={13} /> Engineering Delivery Framework
            </span>
            <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
              6-Stage Turnkey Plant Lifecycle
            </h2>
            <p className="text-slate-300 text-base sm:text-lg mt-3">
              From raw product intake and feasibility audit to FAT commissioning and 24/7 AMC support, Technopac delivers complete accountability at every milestone.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {PROJECT_LIFECYCLE_STAGES.map((stage) => {
              const StageIcon = stage.icon;
              return (
                <div
                  key={stage.step}
                  className="bg-slate-900/80 rounded-3xl p-7 border border-white/15 shadow-xl hover:border-cyan-500/50 hover:shadow-[0_0_30px_rgba(6,182,212,0.2)] transition-all duration-300 flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${stage.color} flex items-center justify-center text-slate-950 shadow-lg group-hover:scale-110 transition-transform`}>
                        <StageIcon size={22} className="stroke-[2.5]" />
                      </div>
                      <span className="text-3xl font-black text-slate-700 group-hover:text-cyan-400/40 transition-colors font-mono">
                        {stage.step}
                      </span>
                    </div>

                    <h3 className="text-xl font-bold text-white mb-1">
                      {stage.title}
                    </h3>
                    <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider mb-3">
                      {stage.subtitle}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed mb-6">
                      {stage.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-white/10 space-y-2">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Key Deliverables:
                    </div>
                    {stage.deliverables.map((del, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-slate-200">
                        <Check size={12} className="text-cyan-400 shrink-0" />
                        <span>{del}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-14 text-center">
            <Link
              to="/turnkey-solutions"
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-black text-xs sm:text-sm shadow-xl hover:shadow-cyan-500/30 transition-all"
            >
              <span>Explore Complete Turnkey Plant Engineering</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 10: WHAT OUR CLIENTS SAY (AUTHENTIC INDUSTRIAL QUOTES)
          ========================================================================= */}
      <section id="testimonials" className="py-20 lg:py-28 bg-[#040813] border-b border-white/10 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2 block">
              Proven Performance Across India & Overseas
            </span>
            <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
              What Our Clients Say
            </h2>
            <p className="text-slate-300 text-base mt-2">
              Feedback from plant managers, operations heads, and engineering directors who rely on Technopac machinery daily.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {CLIENT_TESTIMONIALS.slice(0, 3).map((item, idx) => (
              <div
                key={idx}
                className="bg-slate-900/85 rounded-3xl p-8 shadow-xl border border-white/10 flex flex-col justify-between hover:border-emerald-500/40 hover:shadow-[0_0_30px_rgba(16,185,129,0.15)] transition-all"
              >
                <div className="space-y-4">
                  <div className="flex gap-1 text-yellow-400">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} size={16} className="fill-current" />
                    ))}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed italic">
                    "{item.quote}"
                  </p>
                </div>

                <div className="mt-8 pt-6 border-t border-white/10 flex items-center gap-4">
                  <div className="w-11 h-11 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold text-sm">
                    {item.clientName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">
                      {item.clientName}
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      {item.location}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 11: COIMBATORE GLOBAL HQ & DIRECT RFQ FORM
          ========================================================================= */}
      <section className="py-20 lg:py-28 bg-[#03060F] relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-gradient-to-br from-slate-950 via-[#0A1224] to-slate-950 rounded-3xl p-8 sm:p-12 lg:p-16 text-white shadow-2xl border border-white/15 grid lg:grid-cols-12 gap-12 items-center">
            {/* Left Info Column */}
            <div className="lg:col-span-6 space-y-6">
              <span className="px-3.5 py-1 bg-emerald-500 text-slate-950 font-black text-xs uppercase tracking-wider rounded-sm shadow-md">
                Thinking Beyond Boundaries
              </span>
              <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight">
                Connect Directly With Technopac Engineers
              </h2>
              <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
                Whether you need a high-speed pouch packing machine, a complete turnkey processing plant, or custom tooling, our senior automation engineers in Coimbatore are ready to consult on your exact specifications.
              </p>

              <div className="space-y-4 pt-2 text-sm text-slate-300">
                <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{TECHNOPAC_COMPANY.headquarters.address}, {TECHNOPAC_COMPANY.headquarters.city} - {TECHNOPAC_COMPANY.headquarters.pincode}, {TECHNOPAC_COMPANY.headquarters.state}, India</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="w-5 h-5 text-emerald-400 shrink-0" />
                  <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="text-white hover:text-emerald-400 font-bold transition">
                    {TECHNOPAC_COMPANY.contact.phonePrimary} / {TECHNOPAC_COMPANY.contact.phoneSecondary}
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <Mail className="w-5 h-5 text-emerald-400 shrink-0" />
                  <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="text-white hover:text-emerald-400 font-bold transition">
                    {TECHNOPAC_COMPANY.contact.emailPrimary}
                  </a>
                </div>
              </div>
            </div>

            {/* Right RFQ Form Column */}
            <div className="lg:col-span-6 bg-slate-900/90 backdrop-blur-xl rounded-2xl p-6 sm:p-8 border border-white/15 shadow-2xl">
              {rfqSubmitted ? (
                <div className="text-center py-12 space-y-4">
                  <div className="w-16 h-16 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/40">
                    <Check size={32} />
                  </div>
                  <h3 className="text-2xl font-bold text-white">Inquiry Received</h3>
                  <p className="text-slate-300 text-sm max-w-sm mx-auto">
                    Thank you. Our Coimbatore packaging engineering department will review your specifications and contact you within 2-4 business hours.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleRfqSubmit} className="space-y-4">
                  <h3 className="text-xl font-bold text-white mb-2">Request Technical Quotation</h3>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name / Company</label>
                    <input
                      required
                      value={rfqData.name}
                      onChange={(e) => setRfqData({ ...rfqData, name: e.target.value })}
                      placeholder="e.g. Arvind Mehta, Plant Director"
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-white/20 text-white placeholder-slate-500 text-xs sm:text-sm focus:outline-none focus:border-emerald-400 transition"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Corporate Email</label>
                      <input
                        type="email"
                        required
                        value={rfqData.email}
                        onChange={(e) => setRfqData({ ...rfqData, email: e.target.value })}
                        placeholder="arvind@company.com"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-white/20 text-white placeholder-slate-500 text-xs sm:text-sm focus:outline-none focus:border-emerald-400 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Phone / WhatsApp</label>
                      <input
                        required
                        value={rfqData.phone}
                        onChange={(e) => setRfqData({ ...rfqData, phone: e.target.value })}
                        placeholder="+91 98432 xxxxx"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-white/20 text-white placeholder-slate-500 text-xs sm:text-sm focus:outline-none focus:border-emerald-400 transition"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Machinery / Project Category</label>
                    <select
                      value={rfqData.machineryInterest}
                      onChange={(e) => setRfqData({ ...rfqData, machineryInterest: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-white/20 text-white text-xs sm:text-sm focus:outline-none focus:border-emerald-400 transition"
                    >
                      <option value="VFFS & Multihead Weighing">Vertical Form Fill Sealing (VFFS)</option>
                      <option value="Multihead Weighers">Multihead Weighing Systems</option>
                      <option value="Continuous Band Sealing">Continuous Band Sealing Machines</option>
                      <option value="Processing & Blending">Processing & Sanitary Blending</option>
                      <option value="Liquid Bottling Lines">Liquid Bottling & Capping Lines</option>
                      <option value="Heavy Bagging 10-50kg">Heavy Bagging (10 – 50kg Sacks)</option>
                      <option value="Complete Turnkey Plant">Complete Turnkey Plant Project</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Product Details & Target Speed (BPM)</label>
                    <textarea
                      rows={3}
                      value={rfqData.message}
                      onChange={(e) => setRfqData({ ...rfqData, message: e.target.value })}
                      placeholder="Specify product type (powder, granules, liquid), package size, target speed, and delivery location..."
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-white/20 text-white placeholder-slate-500 text-xs sm:text-sm focus:outline-none focus:border-emerald-400 transition resize-none"
                    />
                  </div>
                  {rfqError && <p className="text-xs text-rose-400">{rfqError}</p>}
                  <button
                    type="submit"
                    disabled={rfqSubmitting}
                    className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold text-sm rounded-xl shadow-lg shadow-emerald-500/30 transition-all disabled:opacity-60"
                  >
                    {rfqSubmitting ? "Submitting RFQ..." : "Submit RFQ to Verified Suppliers"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          MODAL: MACHINERY SPECIFICATION DETAIL MODAL
          ========================================================================= */}
      {activeModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in-up">
          <div className="bg-slate-900 rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-white/20 shadow-2xl p-6 sm:p-8 relative">
            <button
              onClick={() => setActiveModalProduct(null)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-800 text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold text-base transition"
            >
              ✕
            </button>

            <div className="grid sm:grid-cols-2 gap-6 items-start">
              <div className="aspect-square rounded-2xl bg-slate-950 p-6 flex items-center justify-center overflow-hidden border border-white/10">
                <img
                  src={activeModalProduct.imageUrl}
                  alt={activeModalProduct.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>

              <div className="space-y-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  {activeModalProduct.categoryName} • {activeModalProduct.model}
                </span>
                <h3 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                  {activeModalProduct.name}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {activeModalProduct.description}
                </p>

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-950 p-4 rounded-xl border border-white/10">
                  <div>Speed: <strong className="text-emerald-400 block">{activeModalProduct.speed}</strong></div>
                  <div>Power: <strong className="text-white block">{activeModalProduct.powerRequirement}</strong></div>
                  <div>Capacity: <strong className="text-white block">{activeModalProduct.capacity}</strong></div>
                  <div>Control: <strong className="text-white block">{activeModalProduct.controlSystem}</strong></div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-bold text-white">Key Features:</div>
                  {activeModalProduct.features.slice(0, 3).map((f, i) => (
                    <div key={i} className="flex items-center gap-2 text-[11px] text-slate-300">
                      <Check size={12} className="text-emerald-400 shrink-0" />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-4 flex flex-col xs:flex-row gap-2.5 sm:gap-3">
                  <Link
                    to="/post-requirement"
                    onClick={() => setActiveModalProduct(null)}
                    className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition text-center active:scale-95"
                  >
                    Request Official Price Quote
                  </Link>
                  <a
                    href={`https://wa.me/919843262378?text=Hello%20Technopac,%20I%20am%20interested%20in%20${encodeURIComponent(
                      activeModalProduct.name
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-3 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 active:scale-95"
                  >
                    <MessageCircle size={15} />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: MACHINERY VIDEO DEMONSTRATION & ENGINEERING SPECIFICATIONS
          ========================================================================= */}
      {activeVideoDemo && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xl flex items-center justify-center p-4 animate-fade-in">
          <div className="relative w-full max-w-4xl bg-slate-900 border border-emerald-500/30 rounded-3xl overflow-hidden shadow-[0_0_60px_rgba(16,185,129,0.3)] max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-white/10 flex items-center justify-between bg-slate-950/80">
              <div className="space-y-1 pr-6">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                    {activeVideoDemo.speed}
                  </span>
                  <span className="text-xs font-bold text-emerald-400">
                    {activeVideoDemo.category}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white">
                  {activeVideoDemo.title}
                </h3>
              </div>
              <button
                onClick={() => setActiveVideoDemo(null)}
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-6">
              {/* Responsive Video Container with Cinematic Video Player & Industrial HUD */}
              <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-white/10 shadow-2xl group">
                <video
                  src={activeVideoDemo.videoUrl}
                  poster={activeVideoDemo.image}
                  autoPlay
                  controls
                  loop
                  playsInline
                  className="w-full h-full object-cover"
                />

                {/* Industrial HUD Overlay (Pointers-events-none so it doesn't block video playback controls) */}
                <div className="absolute top-4 left-4 flex items-center gap-2 pointer-events-none">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                  <span className="text-[11px] font-mono font-bold text-red-400 bg-black/80 px-2.5 py-0.5 rounded border border-red-500/30 uppercase tracking-widest backdrop-blur-md">
                    LIVE FAT DEMO • {activeVideoDemo.speed}
                  </span>
                </div>
              </div>

              {/* Machine Description */}
              <p className="text-sm text-slate-300 leading-relaxed">
                {activeVideoDemo.description}
              </p>

              {/* Engineering Specs Matrix */}
              <div className="bg-slate-950/90 rounded-2xl p-4 sm:p-5 border border-white/10">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-3 flex items-center gap-1.5">
                  <Settings size={14} /> Factory Acceptance Testing (FAT) Specifications
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {activeVideoDemo.specs.map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-white/5 border border-white/5">
                      <span className="text-slate-400">{s.label}:</span>
                      <span className="text-white font-bold">{s.value}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between p-2 rounded-lg bg-white/5 border border-white/5">
                    <span className="text-slate-400">Accuracy Tolerance:</span>
                    <span className="text-emerald-400 font-bold">{activeVideoDemo.accuracy}</span>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg bg-white/5 border border-white/5">
                    <span className="text-slate-400">Manufacturing Works:</span>
                    <span className="text-white font-bold">Coimbatore (ISO 9001:2015)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="p-4 sm:p-6 border-t border-white/10 bg-slate-950/90 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-400 hidden lg:block">
                Hotline: <strong className="text-white">+91 98432 62378</strong> • info@technopac.net
              </div>
              <div className="flex flex-col xs:flex-row items-stretch xs:items-center gap-2 sm:gap-3 w-full lg:w-auto">
                <Link
                  to={`/post-requirement?product=${encodeURIComponent(activeVideoDemo.title)}`}
                  onClick={() => setActiveVideoDemo(null)}
                  className="flex-1 px-4 sm:px-5 py-2.5 sm:py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg transition text-center active:scale-95"
                >
                  Request Official Quotation
                </Link>
                <Link
                  to="/book-service"
                  onClick={() => setActiveVideoDemo(null)}
                  className="px-4 py-2.5 sm:py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/15 transition text-center active:scale-95"
                >
                  Book Live FAT Trial
                </Link>
                <a
                  href={`https://wa.me/919843262378?text=Hello%20Technopac,%20I%20am%20watching%20the%20video%20demo%20for%20${encodeURIComponent(
                    activeVideoDemo.title
                  )}%20and%20would%20like%20commercial%20pricing.`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2.5 sm:py-3 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-emerald-500/30 transition active:scale-95"
                >
                  <MessageCircle size={15} />
                  <span>WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
