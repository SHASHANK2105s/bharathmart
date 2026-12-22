// ============================================================================
// Technopac Master Data & Catalog (Synchronized with www.technopac.net live)
// 100% Parity with live Technopac production database and services
// ============================================================================

export interface MachineryProduct {
  id: string;
  technopacId?: number;
  name: string;
  categorySlug: string;
  categoryName: string;
  subCategoryName?: string;
  subCategoryId?: number;
  model: string;
  tagline: string;
  description: string;
  purpose?: string;
  howItWorks?: string;
  priceEstimate: string;
  capacity: string;
  speed: string;
  materialGrade: string;
  powerRequirement: string;
  controlSystem: string;
  dimensions: string;
  features: string[];
  applications: string[];
  imageUrl: string;
  images?: string[];
  videoUrls?: string[];
  specsRecord?: Record<string, any>;
  filterTags?: Array<{ id: number; name: string; slug: string; step: number }>;
  isPopular?: boolean;
  isFeatured?: boolean;
}

export interface MachineryCategory {
  id: string;
  technopacId?: number;
  name: string;
  slug: string;
  shortDesc: string;
  icon: string;
  imageUrl: string;
  itemCount: number;
  highlightSpecs: string[];
  subcategories: string[];
}

export interface TurnkeySolution {
  id: string;
  title: string;
  subtitle: string;
  industry: string;
  description: string;
  lineComponents: string[];
  targetOutput: string;
  compliance: string[];
  imageUrl: string;
}

export interface IndustrySector {
  id: string;
  name: string;
  slug: string;
  subtitle: string;
  description: string;
  keyChallengesSolved: string[];
  recommendedMachinery: string[];
  imageUrl: string;
}

export interface PackagingMaterialItem {
  id: string;
  name: string;
  title: string;
  image: string;
  description: string;
  outputSpeed?: string;
  badge?: string;
  compatibleMachines: string[];
}

export interface ClientPartnerLogo {
  name: string;
  logo: string;
}

export interface TopNotchProduct {
  id: number;
  name: string;
  category: string;
  purpose: string;
  image: string;
  speed: string;
  power: string;
  accuracy?: string;
  fillingRange?: string;
  airSupply?: string;
}

export interface WhyPartnerPoint {
  id: string;
  title: string;
  description: string;
  image: string;
  badge: string;
  gradient: string;
}

export interface EngineeringCapability {
  id: string;
  title: string;
  color: string;
  description: string;
  applications: string[];
  deliverables: string[];
  benefits: string[];
  image: string;
}

export const TECHNOPAC_COMPANY = {
  name: "Technopac Automation",
  brandName: "BharathMart | TECHNOPAC",
  tagline: "Thinking Beyond Boundaries",
  subTagline: "Leading Packaging Automation & Processing Solutions",
  foundedYear: 1999,
  yearsOfExperience: "25+",
  installations: "500+",
  globalClients: "40+",
  countriesExported: "10+",
  facilitySize: "50,000+ sq. ft.",
  certifications: ["ISO 9001:2015", "CE Certified", "GMP Compliant", "21 CFR Part 11"],
  headquarters: {
    id: "CBE",
    type: "Registered Office",
    address: "Sf. No. 10/2B, V.K.V Kumaraguru Nagar, Saravanampatti Post",
    city: "Coimbatore",
    state: "Tamil Nadu",
    pincode: "641035",
    country: "India",
    mapEmbedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3915.228121714951!2d77.0080794!3d11.096368799999999!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3ba85875eaf1cf25%3A0xff942bd75c60a458!2sSP%20AUTOMATION%20AND%20PACKAGIING%20MACHINE%20-%20TECHNOPAC!5e0!3m2!1sen!2sin!4v1778561324138!5m2!1sen!2sin"
  },
  regionalOffices: [
    {
      id: "HYD",
      city: "Hyderabad Office",
      address: "16, Industrial Development Area Rd, Kukatpally, Balanagar, Hyderabad, Telangana – 500037",
      type: "Regional Office",
      state: "Telangana",
      country: "India",
      role: "Regional Service & Sales Hub"
    },
    {
      id: "MYS",
      city: "Mysuru Office",
      address: "214 A, Rane Madras road, opp Nisarga Tech Park, Hebbal industrial area, Mysuru - 570018",
      type: "Regional Office",
      state: "Karnataka",
      country: "India",
      role: "Technical Engineering Support & Manufacturing Center",
      mapsUrl: "https://maps.app.goo.gl/zvKaPfFxAwadveFAA",
      mapEmbedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3897.497143438045!2d76.5941007!3d12.349595899999999!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3baf7b3268bc9b15%3A0x2f2a3d173598be1b!2sTechnopac%20Mysore!5e0!3m2!1sen!2sin!4v1785409763759!5m2!1sen!2sin"
    }
  ],
  internationalPresence: [
    { country: "China", name: "TECHNOPAC – BARTERS international HK Limited", address: "Shaoxing, China", contact: "+86 13575275254" },
    { country: "Sri Lanka", name: "TECHNOPAC – DSS TECHNO", address: "Pitakotte, Sri Lanka", contact: "Tel, Fax, Mobile" },
    { country: "Hong Kong", name: "TECHNOPAC – BARTERS international HK Limited", address: "Kowloon, Hong Kong", contact: "+852 95580041" },
    { country: "Kenya", name: "TECHNOPAC – Ponsel Enterprises (K) Ltd", address: "Nairobi, Kenya", contact: "+254 722894184" }
  ],
  globalPresence: [
    { country: "China", role: "Component Sourcing & Partner Hub (Shaoxing, +86 13575275254)" },
    { country: "Sri Lanka", role: "Direct Sales & Maintenance Partner (Pitakotte)" },
    { country: "Hong Kong", role: "International Trading & Logistics (Kowloon, +852 95580041)" },
    { country: "Kenya", role: "East Africa Automation Sales & Service (Nairobi, +254 722894184)" }
  ],
  contact: {
    phonePrimary: "+91 98432 62378",
    phoneSecondary: "+91 97871 62378",
    phoneTertiary: "+91 89400 02378",
    whatsapp: "9843262378",
    emailPrimary: "info@technopac.net",
    emailSales: "sales@technopac.net",
    emailAdmin: "admin@technopac.net",
    website: "https://www.technopac.net",
    workingHours: "Monday – Saturday: 9:00 AM – 7:00 PM IST"
  },
  socialLinks: {
    youtube: "https://www.youtube.com/user/Technopac100",
    instagram: "https://www.instagram.com/technopac_official/",
    facebook: "https://www.facebook.com/TechnopacOfficial/"
  },
  keyClients: [
    "Nestlé", "ITC Limited", "Procter & Gamble", "Unilever", "Britannia",
    "Tata Consumer Products", "Amul", "Aavin Dairy", "Glenmark Pharmaceuticals", "Cipla"
  ]
};

export const MACHINERY_CATEGORIES: MachineryCategory[] = [
  {
    "id": "tp-cat-1",
    "technopacId": 1,
    "name": "Processing machines",
    "slug": "processing-machines",
    "shortDesc": "Industrial Processing machines engineered for high performance, compliance, and automated precision.",
    "icon": "cog",
    "imageUrl": "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=800&q=80",
    "itemCount": 56,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Blender",
      "Dryer",
      "Fryer",
      "Mixer",
      "Pulverizer",
      "Roaster",
      "Grinder",
      "Sigma mixer",
      "Silo",
      "RO Water Processing Unit",
      "Juice Processing Unit",
      "Destoner",
      "Grading Machine",
      "Mixing Tank",
      "Shifter",
      "UV Tunnel",
      "Vegetable Cutting Machine",
      "Retort Technology Machine",
      "Solar Dryers for Processing Food Items",
      "Solar Panels",
      "Flavour Mixing Machine",
      "Fluid Bed Dryer (FBD)",
      "Steam Jacketed Kettle",
      "PP Tray Making Machine",
      "Tamarind Cake Hydraulic Press Machine",
      "Oil Storage Tank",
      "Lemon grading machine",
      "Lemon juice processing machines",
      "Mysorepak making machine with speed controller",
      "Idiyappam making machine",
      "THENKUZAL MURUKKU MAKING  MACHINE - SMALL",
      "Dust collector",
      "Garlic peeler",
      "COIR AND HUSK MIXING MACHINE",
      "Rice washer",
      "Ball cutting machine   Pneumatic",
      "Oil extractor",
      "Banana Slicer",
      "Chocolate Melting Tank",
      "Chocolate Refiner",
      "Chocolate Conche",
      "Chocolate Holding Tank",
      "Chocolate Molding / Depositing Machine",
      "Cooling Cabinet / Tunnel",
      "Vegetable & Fruit Washing Machine",
      "vegetables & fruits peeling machine",
      "Vegetable & fruits automatic cutting/slicing machine",
      "Vegetable & fruits Blanching Machine",
      "Fruit & Vegetable Dehydrator",
      "Raw Milk Storage Tank",
      "Ingredient premix tank",
      "Milk homogenizer",
      "Buffer/balance tank",
      "Pet bottle retort sterilizer",
      "Retort cooling system",
      "Pasta Extruder"
    ]
  },
  {
    "id": "tp-cat-2",
    "technopacId": 2,
    "name": "Filling machines",
    "slug": "filling-machines",
    "shortDesc": "Filling machines are essential in industries such as: •\tFood & Beverage: For filling liquids, powders, and granules into various packaging types. •\tPharmaceuticals: For filling bottles, vials, and containers with liquid or powder medicines.",
    "icon": "layers",
    "imageUrl": "https://images.unsplash.com/photo-1581094794329-c8112a89af12?auto=format&fit=crop&w=800&q=80",
    "itemCount": 55,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Linear weigher",
      "Two Head Linear Weigher",
      "Liquid Filling Machines",
      "Single Head Filling Machine",
      "Two Head Filling Machine",
      "Four Head Filling Machine",
      "Six Head Filling Machines",
      "Multi Head Weigher Machine",
      "Cup Filler Machine",
      "Granule Filling Machine",
      "Pouch Filling Machine",
      "Tins Filling Machine",
      "Bottle Filling Machine",
      "Powder filling machine",
      "Four head linear weigher",
      "Granule Bottle Filling Machine",
      "Powder Bottle Filling Line",
      "Liquid Bottle Filling Line",
      "Can Filling Machine",
      "Drum/barrel Filling Machine",
      "Pickle Filling Machine",
      "Semi Automatic Liquid Filling Machine",
      "Multi Head Weighing with Form Filling Sealing Machine",
      "Automatic Rotary Type Cup Filling & Sealing Machine",
      "Rasamalai Packing Machine",
      "Automatic Ghee Filling Machine (3 Head)",
      "Semi Automatic Ghee Filling Machine",
      "Soap Oil Filling Machine",
      "Juice Filling Machine",
      "Rotary Liquid Filling Machine",
      "10 Head Multihead weigher",
      "Linear weigher for sugar packing",
      "Nozzle and syringe set with NRV",
      "Semi-automatic/Manual Induction sealer 100mm",
      "Two head weigher with collar  type",
      "Jam bottle filling machine   Hopper with jacketed heater",
      "Four head linear weigher with  FFS collar type",
      "Cup filler with FFS collar type –  Side seal",
      "Four head with FFS collar type – Centre seal",
      "Sauce in HDPE Bottle packing machine",
      "6 Head rotary vinegar  filling machine",
      "Head Multihead weigher with  VFSS (30-40 PPM)",
      "Multihead weigher with vertical  form fill sealing machine pneumatic based (speed  50-60 PPM)",
      "Semi-automatic tube filling  machine for cream",
      "8 Head Liquid filling machine",
      "Paint filling machine",
      "Oil filling machine",
      "10 lane Petri dish filling machine fully  automatic",
      "Single head honey filling  machine",
      "Multihead weigher with vertical  form fill sealing machine for sugar and Dhal items  (NF)",
      "Carrot powder filling machine",
      "Two head filling machine for pulpy  juice with capping machine",
      "Augur Form Filling Sealing Machine",
      "Automatic Ghee Filling Machine (6 Head )",
      "Single Head Tamrind Paste filling Machine"
    ]
  },
  {
    "id": "tp-cat-3",
    "technopacId": 3,
    "name": "Packing machines",
    "slug": "packing-machines",
    "shortDesc": "A semi-automatic sealing machine designed for food product packaging efficiently seals pouches with minimal manual effort. It typically combines automation with user intervention for tasks like positioning the product and sealing material, ",
    "icon": "package",
    "imageUrl": "https://images.unsplash.com/photo-1586864387634-30a9da146ddb?auto=format&fit=crop&w=800&q=80",
    "itemCount": 77,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Continuous band sealer",
      "VFFS machine",
      "HFFS machine",
      "Pouch Packing Machine",
      "Pick and Fill Sealing Machine",
      "Dip Tea Packing Machine",
      "Vacuum Packing Machine",
      "Flow Wrapping Machine",
      "Induction Sealing Machine",
      "Blister Packing Machine",
      "Rotary Pick and Place Machine for Stand-Up Pouches",
      "Double Chamber Vacuum Machine",
      "Heavy Duty Vacuum Machine (Horizontal Type)",
      "Manual Induction Sealing Machine/Handheld printer",
      "20–25 Liter Can Filling Machine",
      "100/200 Liter Drum Filling Machine",
      "Cotton Balls Packing Machine",
      "Rotary Water Bottle Filling Machine",
      "Rotary Soda Filling Machine",
      "Brown Sugar Cube Hydraulic Pressing Machine",
      "Curd Cup Filling Machine",
      "Flameproof Liquid Filling Machine",
      "Multi Track Packing Machine",
      "Tin Seaming Machine",
      "Wet Wipes Packing Machine",
      "Cap sterilizer machine",
      "Flow wrap machine",
      "Orientation Machine",
      "Petri Dish Filling Machine",
      "Rotary Oil Filling Machine",
      "Water Pack Packing Machine",
      "Thermoforming Machine",
      "Automatic Bottle Unscrambler Machine",
      "Granule Packing Machine",
      "CSM Machine-Liquid Sealing Machine",
      "Salt Packing Machine",
      "Camphor Packing Machine",
      "Grocery Packing Machine",
      "Sambhar / Rasam / Kesari Packaging Machine",
      "Rice Powder Packing Machine",
      "Sugar Packing Machine",
      "Sauce / JAM Packing Machine",
      "Masala Packing Machine",
      "Ghee Packing Machine",
      "Oil Packing Machine",
      "Seed Packing Machine",
      "Four head linear weigher with FFS collar type",
      "Semi-automatic sealing  machine",
      "14 Head Multihead weigher with  vertical form fill sealing machine for granule  packing",
      "Single chamber Vacuum  machine",
      "Single head linear weigher for  granule packing",
      "Automatic Rotary seaming  machine with Liquid nitrogen dosing machine",
      "Airlock with gear box & motor ½ Hp * 5",
      "FFS chute type for dry fruits  packing",
      "Sugar sachets automatic packing  machine for stick packets",
      "Horizontal Flow wrap machine  for wax stick packing",
      "Automatic Atta pouch packing  machine (5kgs)",
      "Honey stick pouch packing  machine",
      "Flow wrap machine for rusk packing  2 Row flow wrap",
      "3rd layer packing machine  for existing petri dish line",
      "Design development for stretch  pens packing automation",
      "FFS chute type for  Popcorn and snacks",
      "Stitching machine",
      "Honey pouch packing machine",
      "Chapati packing machine",
      "CPVC UPVC Packing Machine",
      "Adhesive Packing Machine",
      "Continuous Band Sealer (Horizontal -CBS H 910)",
      "Continuous Band Sealer (Vertical - CBS H 910 EHS)",
      "Chocolate Packing Machine",
      "Dehydrated Fruit & Vegetable Packing Machine (Semi-automatic)",
      "Milk pouch packing,",
      "Oil Pouch Packing Machine",
      "Sachet packing machine",
      "jamun cups packing machine",
      "Batter pouch fully automatic packing machine VFFS",
      "Semi-automatic batter filling machine"
    ]
  },
  {
    "id": "tp-cat-4",
    "technopacId": 4,
    "name": "Secondary packing",
    "slug": "secondary-packing",
    "shortDesc": "Secondary packaging machines are used for packaging products after they have been filled and sealed, typically involving processes like labeling, capping, wrapping, and grouping products for sale or distribution. These machines are critical",
    "icon": "package",
    "imageUrl": "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=800&q=80",
    "itemCount": 28,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Labelling machine",
      "Induction sealer",
      "Carton sealer",
      "Tapping Machine",
      "Shrink Tunnel",
      "Shrink Wrap Machine",
      "L-Sealer",
      "Tray Sealing Machine",
      "Stretch Wrapping Machine",
      "Web Sealing Machine",
      "Case Erector",
      "Palletizing Machine",
      "Capping Machine",
      "Strapping Machine",
      "Pouch Inserting Machine",
      "Automatic Cartoning Machine",
      "Heat Shrink Tunnel",
      "TIN Labeling Machine",
      "Semi-Automatic Shrink tunnel  with web sealer",
      "Shrink Tunnel with L Sealer",
      "Wet glue labelling machine",
      "Labelling machine for carton  box",
      "Labelling machine for round  bottles",
      "Automation for Lid pressing and Labelling",
      "4 sides labelling machine for  square bottle (1lit bottle) with suitable dye",
      "6 Head Petri dish  Capping automation service",
      "Automation for Lid pressing and  Labelling",
      "Horizontal Flow Wrapping Machine"
    ]
  },
  {
    "id": "tp-cat-5",
    "technopacId": 5,
    "name": "Industrial Conveyors",
    "slug": "conveyors",
    "shortDesc": "These conveyor systems help improve efficiency and productivity in various manufacturing, packaging, and handling environments by automating the movement of products, reducing the need for manual labour, and ensuring smoother workflows. ",
    "icon": "trending-up",
    "imageUrl": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=800&q=80",
    "itemCount": 34,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Belt conveyor",
      "Screw conveyor",
      "Bucket elevator",
      "Roller conveyor",
      "Handling conveyor",
      "Gravity Roller Conveyor",
      "Spiral Conveyor",
      "Rotary Conveyors",
      "Telescopic Conveyor",
      "Infeed Conveyor",
      "Outfeed Conveyor",
      "Transfer Conveyor",
      "Conveyor for Bagging System",
      "Conveyor with Sealing Machines",
      "Inspection conveyor",
      "Z-Type Bucket Conveyor",
      "Loading Conveyor (Belt Type)",
      "Slat Conveyor",
      "GI Round wire mesh conveyor",
      "Air removal conveyor   for VFFS machine attachment",
      "SS rotary turntable",
      "Hopper with loading conveyor",
      "Parallel Grib belt Conveyor",
      "Conveyor with  flameproof motor",
      "17 feet SS slatted conveyor made with an  SS frame.",
      "Automatic matrix formation  machine and conveyor",
      "Loading/Bucker conveyor with hopper and  vibro feeder",
      "Printer with additional conveyor",
      "Additional L-Type slat  for Conveyor",
      "Linear capping machine with  conveyor",
      "Inclined conveyor",
      "Vegetable & Fruits cooling conveyor",
      "Vegetables & Fruits Sorting & Inspection Conveyor",
      "Vacuum Conveyor"
    ]
  },
  {
    "id": "tp-cat-6",
    "technopacId": 6,
    "name": "Bagging mc",
    "slug": "bagging-mc",
    "shortDesc": "Bagging machines are used in various industries to efficiently package products into bags, ensuring secure and precise packaging for storage, transport, and retail. These machines can handle different types of materials, including powders, ",
    "icon": "shopping-bag",
    "imageUrl": "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80",
    "itemCount": 13,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Manual bagging",
      "Semi-auto bagging",
      "Jumbo bag filling",
      "Bagging Machines for Powder",
      "Bagging Machines for Granules",
      "Bag Filling Machines",
      "Bag Sealing Machine",
      "Bag Stitching Machine",
      "Double Stitching Machine",
      "Pick and Fill Bagging Machines",
      "Loading Conveyor",
      "Fully Automatic Bagging Machine",
      "Bagging machine for   Icing Sugar"
    ]
  },
  {
    "id": "tp-cat-7",
    "technopacId": 7,
    "name": "Special purpose machines",
    "slug": "special-purpose-machines",
    "shortDesc": "ROBOTICS AND INTEGRATION",
    "icon": "cpu",
    "imageUrl": "https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=800&q=80",
    "itemCount": 11,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Articulated Robots",
      "Palletizing Robots",
      "Soldering Robots",
      "Vision Cameras in Automation",
      "Head Pickers",
      "SCARA Robot",
      "Cobots (Collaborative Robots)",
      "Glue Dispensing Robots",
      "Pick & Place Robots",
      "Robot & Vision Camera Integration",
      "Hydraulic press"
    ]
  },
  {
    "id": "tp-cat-8",
    "technopacId": 8,
    "name": "Industrial projects",
    "slug": "industrial-projects",
    "shortDesc": "Industrial Industrial projects engineered for high performance, compliance, and automated precision.",
    "icon": "briefcase",
    "imageUrl": "https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=800&q=80",
    "itemCount": 13,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Noodles Manufacturing Line",
      "Energy/protein/peanut bar manufacturing line",
      "Spice Powder Manufacturing Line",
      "Juice Manufacturing Line",
      "RO Water Manufacturing Line",
      "Mango Pickle Manufacturing Line",
      "Chapati Manufacturing Line",
      "Batter Filling Machine",
      "Chocolate manufacturing line",
      "Dehydrated Fruits & Vegetables Manufacturing line",
      "Milkshake manufacturing line",
      "Ketchup manufacturing line",
      "6 Tons/HR Mango Pulp Processing Line -Complete Solution"
    ]
  },
  {
    "id": "tp-cat-9",
    "technopacId": 9,
    "name": "Design solutions",
    "slug": "design-solutions",
    "shortDesc": "Industrial Design solutions engineered for high performance, compliance, and automated precision.",
    "icon": "compass",
    "imageUrl": "https://images.unsplash.com/photo-1450101499163-c8848c66ca85?auto=format&fit=crop&w=800&q=80",
    "itemCount": 10,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Process Engineering Design",
      "Mechanical Design",
      "Electrical Design",
      "Instrumentation & Automation Design",
      "Civil & Structural Design",
      "HVAC Design",
      "Utility Design",
      "Plant Layout & 3D Modeling",
      "Packaging Line Design",
      "Documentation & Compliance"
    ]
  },
  {
    "id": "tp-cat-10",
    "technopacId": 10,
    "name": "Turnkey",
    "slug": "turnkey",
    "shortDesc": "At Technopac,  we specialize in delivering end-to-end turnkey projects for the Food, Pharma, and Chemical industries. From concept to commissioning, we provide complete design, construction, and machinery integration services tailored to yo",
    "icon": "check-circle",
    "imageUrl": "https://images.unsplash.com/photo-1606787366850-de6330128bfc?auto=format&fit=crop&w=800&q=80",
    "itemCount": 4,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Food Industry Turnkey Projects",
      "Pharma Industry Turnkey Projects",
      "Chemical Industry Turnkey Projects",
      "GHEE PLANT TURNKEY PROJECT"
    ]
  },
  {
    "id": "tp-cat-11",
    "technopacId": 11,
    "name": "Inspection & quality control equipments",
    "slug": "inspection-qc",
    "shortDesc": "These machines are used to ensure product quality, safety, and compliance before products are dispatched.",
    "icon": "shield-check",
    "imageUrl": "https://images.unsplash.com/photo-1581094271901-8022df4466f9?auto=format&fit=crop&w=800&q=80",
    "itemCount": 2,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "Check weigher",
      "Metal Detector"
    ]
  },
  {
    "id": "tp-cat-12",
    "technopacId": 12,
    "name": "Industrial Machine",
    "slug": "industrial-machine",
    "shortDesc": "Industrial Industrial Machine engineered for high performance, compliance, and automated precision.",
    "icon": "tool",
    "imageUrl": "https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?auto=format&fit=crop&w=800&q=80",
    "itemCount": 8,
    "highlightSpecs": [
      "SS304 / SS316 Sanitary Construction",
      "PLC & HMI Touchscreen Automation",
      "CE & ISO 9001:2015 Certified",
      "Customizable Sizing & Speed"
    ],
    "subcategories": [
      "3 Axis Machine",
      "Boiler",
      "Colour sorter LM32  model",
      "Inline Vibro Separator  Machine",
      "3 Axis control with PLC  & servo drive",
      "Heavy Duty Twin Shaft Paper, File & Carton Shredding Machine",
      "Coir pith feeding and weighing systems.",
      "Coir Pith Pneumatic Spreading Machine"
    ]
  }
];


export const WIZARD_FILTERS_SCHEMA = [
  {
    "step": 1,
    "name": "Application",
    "tags": [
      {
        "id": 1,
        "name": "Pouch",
        "slug": "pouch",
        "step": 1
      },
      {
        "id": 2,
        "name": "Bottle",
        "slug": "bottle",
        "step": 1
      },
      {
        "id": 3,
        "name": "Jar",
        "slug": "jar",
        "step": 1
      },
      {
        "id": 4,
        "name": "Can",
        "slug": "can",
        "step": 1
      },
      {
        "id": 5,
        "name": "Carton",
        "slug": "carton",
        "step": 1
      },
      {
        "id": 6,
        "name": "Bag",
        "slug": "bag",
        "step": 1
      },
      {
        "id": 7,
        "name": "Tray",
        "slug": "tray",
        "step": 1
      },
      {
        "id": 8,
        "name": "Blister",
        "slug": "blister",
        "step": 1
      },
      {
        "id": 9,
        "name": "Vacuum",
        "slug": "vacuum",
        "step": 1
      },
      {
        "id": 10,
        "name": "Bulk",
        "slug": "bulk",
        "step": 1
      }
    ]
  },
  {
    "step": 2,
    "name": "Product Type",
    "tags": [
      {
        "id": 11,
        "name": "Powder",
        "slug": "powder",
        "step": 2
      },
      {
        "id": 12,
        "name": "Liquid",
        "slug": "liquid",
        "step": 2
      },
      {
        "id": 13,
        "name": "Semi-liquid",
        "slug": "semi-liquid",
        "step": 2
      },
      {
        "id": 14,
        "name": "Granules",
        "slug": "granules",
        "step": 2
      },
      {
        "id": 15,
        "name": "Solid",
        "slug": "solid",
        "step": 2
      },
      {
        "id": 16,
        "name": "Irregular",
        "slug": "irregular",
        "step": 2
      },
      {
        "id": 17,
        "name": "Fragile",
        "slug": "fragile",
        "step": 2
      }
    ]
  },
  {
    "step": 3,
    "name": "Size",
    "tags": [
      {
        "id": 18,
        "name": "1g-50g",
        "slug": "1g-50g",
        "step": 3
      },
      {
        "id": 19,
        "name": "50g-1kg",
        "slug": "50g-1kg",
        "step": 3
      },
      {
        "id": 20,
        "name": "1kg-5kg",
        "slug": "1kg-5kg",
        "step": 3
      },
      {
        "id": 21,
        "name": "5kg-25kg",
        "slug": "5kg-25kg",
        "step": 3
      },
      {
        "id": 22,
        "name": "25kg-50kg",
        "slug": "25kg-50kg",
        "step": 3
      },
      {
        "id": 23,
        "name": "Custom",
        "slug": "custom",
        "step": 3
      }
    ]
  },
  {
    "step": 4,
    "name": "Capacity",
    "tags": [
      {
        "id": 24,
        "name": "Low",
        "slug": "low",
        "step": 4
      },
      {
        "id": 25,
        "name": "Medium",
        "slug": "medium",
        "step": 4
      },
      {
        "id": 26,
        "name": "High",
        "slug": "high",
        "step": 4
      },
      {
        "id": 27,
        "name": "Very High",
        "slug": "very-high",
        "step": 4
      }
    ]
  },
  {
    "step": 5,
    "name": "Automation",
    "tags": [
      {
        "id": 28,
        "name": "Manual",
        "slug": "manual",
        "step": 5
      },
      {
        "id": 29,
        "name": "Semi-Automatic",
        "slug": "semi-automatic",
        "step": 5
      },
      {
        "id": 30,
        "name": "Fully Automatic",
        "slug": "fully-automatic",
        "step": 5
      },
      {
        "id": 31,
        "name": "Turnkey Project",
        "slug": "turnkey-project",
        "step": 5
      },
      {
        "id": 32,
        "name": "SPM",
        "slug": "spm",
        "step": 5
      }
    ]
  },
  {
    "step": 6,
    "name": "Industry",
    "tags": [
      {
        "id": 33,
        "name": "Food",
        "slug": "food",
        "step": 6
      },
      {
        "id": 34,
        "name": "Pharma",
        "slug": "pharma",
        "step": 6
      },
      {
        "id": 35,
        "name": "Chemical",
        "slug": "chemical",
        "step": 6
      },
      {
        "id": 36,
        "name": "Agriculture",
        "slug": "agriculture",
        "step": 6
      },
      {
        "id": 37,
        "name": "Dairy",
        "slug": "dairy",
        "step": 6
      },
      {
        "id": 38,
        "name": "Cosmetics",
        "slug": "cosmetics",
        "step": 6
      },
      {
        "id": 39,
        "name": "Industrial",
        "slug": "industrial",
        "step": 6
      },
      {
        "id": 40,
        "name": "FMCG",
        "slug": "fmcg",
        "step": 6
      }
    ]
  },
  {
    "step": 7,
    "name": "Material",
    "tags": [
      {
        "id": 41,
        "name": "Plastic",
        "slug": "plastic",
        "step": 7
      },
      {
        "id": 42,
        "name": "Laminated Film",
        "slug": "laminated-film",
        "step": 7
      },
      {
        "id": 43,
        "name": "Paper",
        "slug": "paper",
        "step": 7
      },
      {
        "id": 44,
        "name": "Woven Sacks",
        "slug": "woven-sacks",
        "step": 7
      },
      {
        "id": 45,
        "name": "Foil",
        "slug": "foil",
        "step": 7
      },
      {
        "id": 46,
        "name": "PET",
        "slug": "pet",
        "step": 7
      },
      {
        "id": 47,
        "name": "Glass",
        "slug": "glass",
        "step": 7
      },
      {
        "id": 48,
        "name": "Metal",
        "slug": "metal",
        "step": 7
      }
    ]
  },
  {
    "step": 8,
    "name": "Process",
    "tags": [
      {
        "id": 49,
        "name": "Mixing",
        "slug": "mixing",
        "step": 8
      },
      {
        "id": 50,
        "name": "Drying",
        "slug": "drying",
        "step": 8
      },
      {
        "id": 51,
        "name": "Grinding",
        "slug": "grinding",
        "step": 8
      },
      {
        "id": 52,
        "name": "Cleaning",
        "slug": "cleaning",
        "step": 8
      },
      {
        "id": 53,
        "name": "Sterilization",
        "slug": "sterilization",
        "step": 8
      },
      {
        "id": 54,
        "name": "Conveying",
        "slug": "conveying",
        "step": 8
      },
      {
        "id": 55,
        "name": "Palletizing",
        "slug": "palletizing",
        "step": 8
      }
    ]
  }
];

export const CLIENT_TESTIMONIALS = [
  {
    "id": 1,
    "name": "Rajesh Kumar",
    "clientName": "Rajesh Kumar (ITC Limited)",
    "position": "Production Manager",
    "company": "ITC Limited",
    "location": "Mumbai, India",
    "rating": 5,
    "text": "Technopac's VFFS machines have revolutionized our snack packaging line. The precision and speed are unmatched. We've seen a 40% increase in productivity since installation.",
    "quote": "Technopac's VFFS machines have revolutionized our snack packaging line. The precision and speed are unmatched. We've seen a 40% increase in productivity since installation.",
    "image": "https://images.unsplash.com/photo-1472396961693-142e6e269027",
    "industry": "Food & Beverage",
    "verified": true
  },
  {
    "id": 2,
    "name": "Sarah Chen",
    "clientName": "Sarah Chen (Nestlé)",
    "position": "Operations Director",
    "company": "Nestlé",
    "location": "Singapore",
    "rating": 5,
    "text": "The multi-head weighing machine from Technopac has exceeded our expectations. Accurate weighing and consistent portion control have improved our product quality significantly.",
    "quote": "The multi-head weighing machine from Technopac has exceeded our expectations. Accurate weighing and consistent portion control have improved our product quality significantly.",
    "image": "https://images.unsplash.com/photo-1500375592092-40eb2168fd21",
    "industry": "Food Processing",
    "verified": true
  },
  {
    "id": 3,
    "name": "Dr. Amit Patel",
    "clientName": "Dr. Amit Patel (Aavin Dairy)",
    "position": "Plant Head",
    "company": "Aavin Dairy",
    "location": "Chennai, India",
    "rating": 5,
    "text": "Their bottle filling and capping line has been running flawlessly for 2 years. The after-sales support and maintenance service is exceptional. Highly recommended!",
    "quote": "Their bottle filling and capping line has been running flawlessly for 2 years. The after-sales support and maintenance service is exceptional. Highly recommended!",
    "image": "https://images.unsplash.com/photo-1504893524553-b855bce32c67",
    "industry": "Dairy",
    "verified": true
  },
  {
    "id": 4,
    "name": "Michael Thompson",
    "clientName": "Michael Thompson (P&G)",
    "position": "Engineering Manager",
    "company": "P&G",
    "location": "Ohio, USA",
    "rating": 5,
    "text": "Technopac delivered a complete packaging solution that integrated seamlessly with our existing production line. Their engineering expertise is world-class.",
    "quote": "Technopac delivered a complete packaging solution that integrated seamlessly with our existing production line. Their engineering expertise is world-class.",
    "image": "https://images.unsplash.com/photo-1506744038136-46273834b3fb",
    "industry": "Consumer Goods",
    "verified": true
  },
  {
    "id": 5,
    "name": "Priya Sharma",
    "clientName": "Priya Sharma (Britannia Industries)",
    "position": "Quality Head",
    "company": "Britannia Industries",
    "location": "Bangalore, India",
    "rating": 5,
    "text": "The automated pouch packaging system has eliminated manual errors and improved our packaging consistency. ROI was achieved within 18 months.",
    "quote": "The automated pouch packaging system has eliminated manual errors and improved our packaging consistency. ROI was achieved within 18 months.",
    "image": "https://images.unsplash.com/photo-1501854140801-50d01698950b",
    "industry": "Biscuits & Snacks",
    "verified": true
  },
  {
    "id": 6,
    "name": "James Wilson",
    "clientName": "James Wilson (Unigen Pharmaceuticals)",
    "position": "Production Supervisor",
    "company": "Unigen Pharmaceuticals",
    "location": "London, UK",
    "rating": 5,
    "text": "GMP compliant machinery with precise controls. Perfect for our pharmaceutical packaging requirements. The training provided by their team was comprehensive.",
    "quote": "GMP compliant machinery with precise controls. Perfect for our pharmaceutical packaging requirements. The training provided by their team was comprehensive.",
    "image": "https://images.unsplash.com/photo-1615729947596-a598e5de0ab3",
    "industry": "Pharmaceuticals",
    "verified": true
  }
];

export const CASE_STUDIES_LIST = [
  {
    "name": "ITC Limited",
    "title": "Complete Packaging Line Success Story",
    "duration": "3:24",
    "thumbnail": "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158"
  },
  {
    "name": "Nestlé Singapore",
    "title": "Multi-Head Weighing System Implementation",
    "duration": "2:15",
    "thumbnail": "https://images.unsplash.com/photo-1518770660439-4636190af475"
  },
  {
    "name": "P&G Manufacturing",
    "title": "Automated Production Line Tour",
    "duration": "4:32",
    "thumbnail": "https://images.unsplash.com/photo-1605810230434-7631ac76ec81"
  }
];

export const IMPACT_METRICS = [
  {
    "number": "98%",
    "label": "Customer Satisfaction"
  },
  {
    "number": "40%",
    "label": "Average Productivity Increase"
  },
  {
    "number": "18",
    "label": "Months Average ROI"
  },
  {
    "number": "99.5%",
    "label": "Machine Uptime"
  }
];

export const ENGINEERING_CAPABILITIES: EngineeringCapability[] = [
  {
    "id": "process",
    "title": "Process Engineering Design",
    "color": "from-blue-500 to-cyan-500",
    "description": "We develop and optimize process flows to ensure efficient, safe, and cost-effective production operations. Our process engineering team combines decades of industry experience with cutting-edge simulation tools.",
    "applications": [
      "Manufacturing lines for food, APIs, and chemical products",
      "Optimization of energy and raw material consumption",
      "Identification and elimination of production bottlenecks",
      "Process scale-up from lab to commercial production",
      "Debottlenecking studies for existing facilities",
      "Process safety analysis and HAZOP studies"
    ],
    "deliverables": [
      "Process Flow Diagrams (PFDs)",
      "Piping & Instrumentation Diagrams (P&IDs)",
      "Mass and energy balance calculations",
      "Process simulation and optimization studies",
      "Equipment specifications and datasheets",
      "Process safety management documentation"
    ],
    "benefits": [
      "Reduced operational costs by 15-25%",
      "Improved product quality and consistency",
      "Enhanced process safety and reliability",
      "Faster time-to-market for new products"
    ],
    "image": "https://images.unsplash.com/photo-1581094794329-c8112a89af12?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "mechanical",
    "title": "Mechanical Design",
    "color": "from-orange-500 to-red-500",
    "description": "Our mechanical engineering services focus on robust, hygienic, and industry-compliant equipment and systems. We ensure all designs meet international standards like ASME, API, and PED.",
    "applications": [
      "Pressure vessels and storage tanks (ASME/PED compliant)",
      "Stainless steel piping for hygienic lines (3A standards)",
      "Mixers, reactors, and processing equipment",
      "Material handling systems and conveyors",
      "Packaging machinery integration",
      "Equipment foundation and support structures"
    ],
    "deliverables": [
      "Equipment selection and sizing calculations",
      "3D CAD models and assembly drawings",
      "Piping layouts and isometric drawings",
      "Structural platforms and equipment supports",
      "Bill of materials and vendor specifications",
      "Installation and maintenance manuals"
    ],
    "benefits": [
      "Extended equipment lifespan",
      "Reduced maintenance downtime",
      "Improved operational safety",
      "Full regulatory compliance"
    ],
    "image": "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "electrical",
    "title": "Electrical Design",
    "color": "from-purple-500 to-indigo-500",
    "description": "We design reliable and safe electrical systems to ensure uninterrupted plant operations. Our designs incorporate redundancy, energy efficiency, and advanced protection systems.",
    "applications": [
      "MCC panels for automated production lines",
      "Power distribution for entire manufacturing facilities",
      "Electrical safety and redundancy systems",
      "UPS and emergency power systems",
      "Lighting design for industrial and cleanroom areas",
      "Earthing and lightning protection systems"
    ],
    "deliverables": [
      "Electrical load calculations and diversity analysis",
      "Single Line Diagrams (SLDs)",
      "Panel and control cabinet designs",
      "Cable schedules and routing layouts",
      "Lighting layouts and lux level calculations",
      "Protection coordination studies"
    ],
    "benefits": [
      "99.9% uptime reliability",
      "Energy cost reduction up to 20%",
      "Enhanced electrical safety",
      "Scalable for future expansion"
    ],
    "image": "https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "automation",
    "title": "Instrumentation & Automation",
    "color": "from-green-500 to-emerald-500",
    "description": "We enable precision, consistency, and automation through advanced control systems. Our solutions integrate seamlessly with Industry 4.0 platforms for real-time monitoring and analytics.",
    "applications": [
      "Automated filling, blending, and batching systems",
      "Flow, temperature, and pressure monitoring",
      "PLC and SCADA-based plant control",
      "Recipe management and batch tracking",
      "Real-time process monitoring and analytics",
      "Integration with MES and ERP systems"
    ],
    "deliverables": [
      "Instrument hook-up drawings",
      "Control philosophy and logic diagrams",
      "PLC/SCADA system architecture",
      "HMI screen designs and navigation",
      "Alarm management philosophy",
      "Loop tuning and commissioning procedures"
    ],
    "benefits": [
      "99% batch consistency",
      "Reduced operator intervention by 70%",
      "Real-time production visibility",
      "Paperless documentation and audit trails"
    ],
    "image": "https://images.unsplash.com/photo-1518770660439-4636190af475?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "civil",
    "title": "Civil & Structural Design",
    "color": "from-slate-600 to-slate-800",
    "description": "Our civil and structural designs ensure durability, safety, and regulatory compliance. We specialize in industrial structures that withstand heavy loads and harsh operating conditions.",
    "applications": [
      "GMP-compliant industrial buildings",
      "Heavy equipment foundations and plinths",
      "Steel structures for mezzanines and platforms",
      "Warehouse and storage facility design",
      "Road and drainage infrastructure",
      "Seismic-resistant structural design"
    ],
    "deliverables": [
      "Site grading and drainage plans",
      "Foundation and structural steel design",
      "Industrial building layouts and elevations",
      "RCC and steel structural detailing",
      "Soil investigation and geotechnical reports",
      "Construction drawings and specifications"
    ],
    "benefits": [
      "50+ year structural lifespan",
      "Full code compliance (IS, ASTM, Eurocode)",
      "Optimized material usage",
      "Fast-track construction support"
    ],
    "image": "https://images.unsplash.com/photo-1541888946425-d81bb19240f5?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "hvac",
    "title": "HVAC & Cleanroom Design",
    "color": "from-cyan-400 to-blue-500",
    "description": "We design HVAC and cleanroom systems to maintain controlled environments and air quality. Our designs comply with ISO 14644, FDA, and EU GMP standards.",
    "applications": [
      "Cleanrooms for pharmaceutical manufacturing (Grade A-D)",
      "Positive/negative pressure areas in food plants",
      "Temperature and humidity control systems",
      "Particle count and air change rate optimization",
      "HEPA filtration and air handling units",
      "Environmental monitoring systems"
    ],
    "deliverables": [
      "Heat load calculations (HVAC and process)",
      "Ducting and airflow diagrams",
      "Cleanroom zoning and pressure cascades",
      "Filter selection and sizing",
      "Air balance calculations",
      "Validation protocols (IQ/OQ/PQ)"
    ],
    "benefits": [
      "ISO Class 5-8 cleanroom compliance",
      "30% energy savings vs. conventional HVAC",
      "Maintained environmental parameters 24/7",
      "Reduced contamination risk"
    ],
    "image": "https://images.unsplash.com/photo-1581094271901-8022df4466f9?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "utility",
    "title": "Utility Systems Design",
    "color": "from-amber-500 to-orange-600",
    "description": "We engineer essential utility systems that support continuous and efficient plant operations. Our designs ensure reliability, efficiency, and regulatory compliance.",
    "applications": [
      "Steam systems for sterilization and heating",
      "Chilled water systems for process cooling",
      "Compressed air and nitrogen generation",
      "Purified water and WFI systems (pharma)",
      "Effluent and wastewater treatment",
      "Fire fighting and safety systems"
    ],
    "deliverables": [
      "Steam and condensate distribution networks",
      "Water treatment and wastewater management",
      "Compressed air distribution and quality specs",
      "Utility load calculations and sizing",
      "Piping layouts and equipment selection",
      "Energy optimization studies"
    ],
    "benefits": [
      "40% reduction in utility costs",
      "99.5% system availability",
      "Full environmental compliance",
      "Scalable for capacity expansion"
    ],
    "image": "https://images.unsplash.com/photo-1587293852726-70cdb56c2866?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "packaging",
    "title": "Packaging Line Design",
    "color": "from-pink-500 to-rose-500",
    "description": "We design efficient and scalable packaging solutions for diverse products and pack formats. Our expertise spans from high-speed bottling to flexible pouching systems.",
    "applications": [
      "High-speed bottling and pouching lines (up to 600 BPM)",
      "Cartoning, case packing, and palletizing",
      "Integration of labellers and inspection units",
      "Multi-format packaging flexibility",
      "Serialization and track-and-trace systems",
      "End-of-line automation and robotics"
    ],
    "deliverables": [
      "Primary and secondary packaging layouts",
      "Conveyor and material flow design",
      "Equipment specification and selection",
      "Line balancing and throughput analysis",
      "Changeover time optimization",
      "OEE improvement strategies"
    ],
    "benefits": [
      "Up to 95% OEE achievement",
      "50% faster changeover times",
      "Reduced packaging waste",
      "Improved product presentation"
    ],
    "image": "https://images.unsplash.com/photo-1586864387634-30a9da146ddb?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  },
  {
    "id": "compliance",
    "title": "Documentation & Compliance",
    "color": "from-teal-500 to-green-600",
    "description": "We provide complete technical and regulatory documentation to support audits, approvals, and handover. Our documentation ensures seamless project closure and operational readiness.",
    "applications": [
      "Pharma validation and qualification (FDA/EU GMP)",
      "Food safety documentation (FSSAI, HACCP)",
      "Statutory approvals and NOCs",
      "Final project handover documentation",
      "Standard operating procedures (SOPs)",
      "Training materials and manuals"
    ],
    "deliverables": [
      "DQ, IQ, OQ, and PQ documentation",
      "As-built drawings and O&M manuals",
      "Support for FSSAI, FDA, and GMP approvals",
      "Equipment qualification protocols",
      "Change control documentation",
      "Regulatory submission packages"
    ],
    "benefits": [
      "First-time audit approval success",
      "Reduced regulatory risk",
      "Faster time to market",
      "Complete audit trail"
    ],
    "image": "https://images.unsplash.com/photo-1450101499163-c8848c66ca85?ixlib=rb-4.0.3&q=85&fm=jpg&crop=entropy&cs=srgb&w=1600"
  }
];

export const TURNKEY_MEGA_PROJECTS = {
  "food": {
    "id": "food",
    "title": "Food Processing Mega-Projects",
    "image": "https://images.unsplash.com/photo-1606787366850-de6330128bfc?ixlib=rb-4.0.3&auto=format&fit=crop&w=1600&q=80",
    "description": "We execute greenfield and brownfield projects for the F&B sector, adhering to EHEDG and FSSAI hygiene standards. From raw material intake to palletized finish goods.",
    "capabilities": [
      "Dairy: Pasteurization, UHT, Cheese & Powder Plants",
      "Beverages: Aseptic Blending, Carbonation & Bottling",
      "Snacks: Extrusion, Frying, Seasoning & Packaging",
      "Cold Chain: Industrial Refrigeration & Blast Freezing"
    ]
  },
  "pharma": {
    "id": "pharma",
    "title": "Pharmaceutical Manufacturing Facilities",
    "image": "https://images.unsplash.com/photo-1581093458891-2f308909bee5?ixlib=rb-4.0.3&auto=format&fit=crop&w=1600&q=80",
    "description": "Delivering containment solutions and sterile manufacturing lines. We specialize in OSD, Injectables, and API plants with integrated containment and barrier technology.",
    "capabilities": [
      "Sterile Lines: Vial, Ampoule & Prefilled Syringes",
      "Solid Dosage: Granulation, Compression & Coating",
      "Biotech: Fermentation & Downstream Processing",
      "Water Systems: Generation & Loop Design (WFI/PW)"
    ]
  },
  "chemical": {
    "id": "chemical",
    "title": "Specialty Chemical & Petrochem",
    "image": "https://images.unsplash.com/photo-1532601224476-15c79f2f7a51?ixlib=rb-4.0.3&auto=format&fit=crop&w=1600&q=80",
    "description": "Handling hazardous chemistries with intrinsic safety. We design reactors, distillation columns, and solvent recovery systems with strict adherence to process safety.",
    "capabilities": [
      "Reaction Engineering: Continuous & Batch Reactors",
      "Separation: Distillation, Extraction & Crystallization",
      "Safety: Explosion Proof (ATEX) Electrical Systems",
      "Environment: ZLD (Zero Liquid Discharge) Plants"
    ]
  }
};

export const PROJECT_EXECUTION_LIFECYCLE = [
  {
    "step": 1,
    "title": "Consultation",
    "description": "Understanding your vision, throughput requirements, and facility layout."
  },
  {
    "step": 2,
    "title": "Feasibility Study",
    "description": "Technical and financial viability analysis with preliminary engineering."
  },
  {
    "step": 3,
    "title": "Engineering Design",
    "description": "Detailed 3D models, P&IDs, electrical schematics, and equipment specs."
  },
  {
    "step": 4,
    "title": "Execution",
    "description": "Fabrication, assembly, precision construction, and electrical integration."
  },
  {
    "step": 5,
    "title": "Commissioning",
    "description": "Rigorous testing, trial batches, and performance qualification."
  },
  {
    "step": 6,
    "title": "Handover & Support",
    "description": "Staff operator training, complete DQ/IQ/OQ documentation, and 24/7 service."
  }
];

export const TURNKEY_SOLUTIONS_LIST: TurnkeySolution[] = [
  {
    id: "tk-spice-processing",
    title: "Complete Automated Spice Processing & VFFS Packaging Plant",
    subtitle: "From raw whole spices to sterilized, finely blended, and high-speed pouch-packed goods.",
    industry: "Food & Spices",
    description: "End-to-end turnkey facility comprising raw spice cleaning, destoning, cryogenic/impact pulverizing, double helical ribbon blending with liquid oil atomization, sanitary Z-bucket conveying, multihead weigher VFFS pouch packaging, dynamic checkweighing, and secondary carton packing.",
    lineComponents: [
      "Vibratory Destoner & Magnetic Separator",
      "Impact Pulverizer with Cyclone Collector",
      "Double Helical Ribbon Blender (2000L)",
      "Sanitary Z-Bucket Elevator",
      "Servo Multihead Weigher & VFFS Line",
      "Dynamic Checkweigher & Metal Detector",
      "Automatic Case Packer & Carton Taper"
    ],
    targetOutput: "1,500 to 3,000 kg / Hour (Pouching 60-120 BPM)",
    compliance: ["FSSAI", "ISO 22000", "CE Certified", "GMP Sanitary"],
    imageUrl: "/media/categories/food-products.jpg",
  },
  {
    id: "tk-pharma-liquids",
    title: "WHO-GMP Compliant Pharmaceutical Liquid Formulation & Bottling Plant",
    subtitle: "Cleanroom Class 10,000 / 100 integrated preparation, filling, capping, and serialization line.",
    industry: "Pharmaceuticals",
    description: "State-of-the-art sterile liquid manufacturing line designed with jacketed mixing reactors, vacuum transfer, multi-head rotary servo piston fillers, nitrogen inerting, ROPP capping, induction sealing, online checkweighing, and 2D barcode serialization for global track-and-trace.",
    lineComponents: [
      "Jacketed SS316L Reactor with High-Shear Homogenizer",
      "Automated Rotary Bottle Washing & Sterilization Tunnel",
      "Multi-Head Rotary Servo Piston Filler (CIP/SIP)",
      "Rotary Pick-and-Place ROPP / Screw Capping Machine",
      "Induction Cap Sealer & High-Speed Labeler",
      "Dynamic In-Line Checkweigher & Vision Inspection",
      "21 CFR Part 11 SCADA Central Data Historian"
    ],
    targetOutput: "3,600 to 7,200 Bottles / Hour",
    compliance: ["US FDA 21 CFR Part 11", "WHO-GMP", "Schedule M", "CE"],
    imageUrl: "/media/categories/medical.jpg",
  },
  {
    id: "tk-chemical-bulk",
    title: "Heavy Chemical, Fertilizer & Agro Bulk Packing Turnkey Line",
    subtitle: "Corrosion-resistant automated bulk dosing, 10-50kg bagging, and robotic palletizing.",
    industry: "Chemicals & Agro",
    description: "Engineered for harsh, abrasive, and corrosive chemical environments. Includes stainless steel storage hoppers, dust-tight tubular screw feeders, gross/net automatic open-mouth bagging, automated bag stitching, robotic palletizer, and automatic stretch hood wrapping.",
    lineComponents: [
      "Bulk Storage Silos & Loss-in-Weight Screw Feeders",
      "Automated Dual-Nozzle Open Mouth Bagging Station",
      "Heavy-Duty Bag Incline Conveyor & Flattener",
      "Automated High-Speed Bag Stitching System",
      "4-Axis High-Payload Robotic Palletizing Cell",
      "Rotary Turntable Pallet Stretch Wrapping Machine"
    ],
    targetOutput: "600 to 1,000 Bags / Hour (25 to 50 Metric Tons/Hr)",
    compliance: ["ATEX Flameproof Zone 22", "CE", "ISO 9001:2015"],
    imageUrl: "/media/categories/chemicals.jpg",
  },
  {
    id: "tk-coir-agro",
    title: "Pneumatic Coir Pith Material Feeding & Bale Packing Plant",
    subtitle: "High-volume compressed coir pith de-fibering, weighing, and bale packaging automation.",
    industry: "Agro Commodities & Coir Pith",
    description: "Custom turnkey solution specifically engineered for the coir pith and substrate export industry in Coimbatore and South India. Incorporates pneumatic spreading, moisture conditioning, high-tonnage hydraulic baling, and automatic shrink strapping for global container shipments.",
    lineComponents: [
      "Pneumatic Fiber Spreader & Screen Cleaner",
      "Automated Moisture Addition & Blender Tank",
      "High-Pressure Hydraulic Compression Baler (5kg & 25kg)",
      "Automated Bale Ejection & Stacking Station",
      "Heavy-Duty Polyethylene Shrink Wrapping System"
    ],
    targetOutput: "120 to 250 Bales / Hour",
    compliance: ["Industrial CE", "ISO 9001:2015"],
    imageUrl: "/media/categories/agriculture.jpg",
  },
];

export const INDUSTRY_SECTORS: IndustrySector[] = [
  {
    id: "food-beverages",
    name: "Food & Beverages",
    slug: "food-beverages",
    subtitle: "Spices, Bakery, Grains, Dairy, Edible Oils, and Snacks",
    description: "Meeting stringent sanitary standards with washdown-ready stainless steel machinery designed for zero residue, allergen isolation, and high-speed packaging.",
    keyChallengesSolved: [
      "Fragile snack breakage prevention via gentle Z-bucket conveying",
      "Accurate spice powder micro-dosing without dusting or clogging",
      "Extended shelf life through nitrogen gas flushing in VFFS packaging",
      "Rapid recipe and film changeover for multi-SKU production"
    ],
    recommendedMachinery: ["Ribbon Blenders", "VFFS Pouch Packers", "Auger Fillers", "Multihead Weighers", "Dynamic Checkweighers"],
    imageUrl: "/media/categories/food-products.jpg",
  },
  {
    id: "pharmaceuticals",
    name: "Pharmaceuticals & Life Sciences",
    slug: "pharmaceuticals",
    subtitle: "Oral Liquids, Dry Powders, Granules, Ointments, and Tablets",
    description: "Engineered strictly in accordance with WHO-GMP, Schedule M, and US FDA 21 CFR Part 11 requirements. Features sanitary mirror-finish SS316L contact parts and complete qualification dossiers.",
    keyChallengesSolved: [
      "Cleanroom compatibility with Class 100 LAF integration",
      "Complete batch traceability with automated audit trail logging",
      "100% dynamic weight verification and reject segregation",
      "Clean-In-Place (CIP) and Steam-In-Place (SIP) validation"
    ],
    recommendedMachinery: ["V-Blenders", "GMP Rotary Liquid Fillers", "Automatic Capping Machines", "Inspection Systems", "Carton Checkweighers"],
    imageUrl: "/media/categories/medical.jpg",
  },
  {
    id: "chemicals-agro",
    name: "Chemicals, Agrochemicals & Fertilizers",
    slug: "chemicals-agro",
    subtitle: "Pesticides, Pigments, Resins, Detergents, and Bulk Minerals",
    description: "Heavy-duty machinery built to withstand corrosive chemicals, abrasive minerals, and explosive dust atmospheres with ATEX-certified components.",
    keyChallengesSolved: [
      "Abrasion-resistant hardfacing on blenders and screw augers",
      "Dust-tight pneumatic clamps preventing airborne chemical exposure",
      "High-speed 10-50kg bagging with gross/net weighing precision",
      "Robotic end-of-line palletizing for heavy sack handling"
    ],
    recommendedMachinery: ["Double Cone Blenders", "Valve Bag Fillers", "Open Mouth Bagging Units", "Tubular Screw Feeders", "Robotic Palletizers"],
    imageUrl: "/media/categories/chemicals.jpg",
  },
  {
    id: "fmcg-cosmetics",
    name: "FMCG, Cosmetics & Personal Care",
    slug: "fmcg-cosmetics",
    subtitle: "Lotions, Shampoos, Creams, Soaps, and Household Cleaners",
    description: "High-aesthetic packaging automation offering drip-free piston filling for viscous liquids, high-speed flow wrapping for soaps, and premade pouch packaging.",
    keyChallengesSolved: [
      "Dripless filling of high-viscosity lotions and foaming soaps",
      "Premium zipper stand-up pouch handling without crease marks",
      "High-speed horizontal flow wrapping of irregular items",
      "Automated case packing into retail-ready counter display cartons"
    ],
    recommendedMachinery: ["Viscous Paste Fillers", "Rotary Premade Pouch Pack", "Horizontal Flow Wrappers", "Case Packers"],
    imageUrl: "/media/categories/health-beauty.jpg",
  },
  {
    id: "coir-agro-commodities",
    name: "Coir Pith & Agro Commodities",
    slug: "coir-agro-commodities",
    subtitle: "Coir Pith Blocks, Horticultural Substrates, and Bulk Agro",
    description: "Pioneering specialized engineering solutions rooted in Coimbatore's premier coir and agro manufacturing ecosystem, built for high-volume export packaging.",
    keyChallengesSolved: [
      "High-throughput pneumatic spreading and destoning of raw coir",
      "Hydraulic high-tonnage compaction into 5kg briquettes and 25kg bales",
      "Automated weighing and shrink-strap bundling for sea containers"
    ],
    recommendedMachinery: ["Pneumatic Spreaders", "Hydraulic Balers", "Heavy-Duty Bagging Units", "Belt & Slat Conveyors"],
    imageUrl: "/media/categories/agriculture.jpg",
  },
];

export const PACKAGING_MATERIALS: PackagingMaterialItem[] = [
  {
    id: "pouches",
    name: "Pouches",
    title: "Flexible Packaging",
    image: "/content/Pouches.png",
    description: "High-performance packaging solutions engineered for precision, speed, and reliability across three-side seal, center-seal, and stand-up zipper pouches.",
    compatibleMachines: ["Vertical Form Fill Sealers (VFFS)", "Multihead Weigher Pouch Lines", "Rotary Premade Pouch Pack"],
    outputSpeed: "Up to 120 Pouches / Min",
    badge: "Most Popular",
  },
  {
    id: "tin",
    name: "Tin Cans",
    title: "Metal Packaging",
    image: "/content/tins.png",
    description: "Automated tin can seaming, powder micro-dosing, vacuum nitrogen flushing, and tamper-proof metal lid crimping systems.",
    compatibleMachines: ["Rotary Tin Can Seamers", "Servo Auger Can Fillers", "Vacuum Gas Flushing Stations"],
    outputSpeed: "30 – 80 Cans / Min",
    badge: "Aero & Food Grade",
  },
  {
    id: "cups",
    name: "Cups & Trays",
    title: "Food Containers",
    image: "/content/cupsandtrays.png",
    description: "High-speed rotary cup filling and tray sealers with Modified Atmosphere Packaging (MAP) for dairy, ready-to-eat meals, and deli foods.",
    compatibleMachines: ["Rotary Cup Filling & Sealing", "Linear MAP Tray Sealers", "Multi-Head Portion Fillers"],
    outputSpeed: "40 – 100 Trays / Min",
    badge: "MAP Freshness",
  },
  {
    id: "bags",
    name: "Bags",
    title: "Carry & Storage Bags",
    image: "/content/bags.png",
    description: "Heavy-duty gross/net weighing bagging machines engineered for 10kg to 50kg open-mouth and valve sacks with automatic bag stitching.",
    compatibleMachines: ["Open Mouth Bagging Station", "Valve Bag Impeller Fillers", "Automatic Bag Stitchers"],
    outputSpeed: "600 – 1,000 Bags / Hour",
    badge: "Heavy Duty 50kg",
  },
  {
    id: "boxes",
    name: "Cartons / Boxes",
    title: "Corrugated Packaging",
    image: "/content/boxes.png",
    description: "End-of-line secondary packaging solutions including high-speed carton erectors, robotic pick-and-place case packers, and automated case tapers.",
    compatibleMachines: ["Automatic Case Erectors", "Robotic Case Packers", "Top & Bottom Carton Sealers"],
    outputSpeed: "Up to 25 Cases / Min",
    badge: "End-of-Line",
  },
  {
    id: "bottles",
    name: "Bottles",
    title: "Liquid Packaging",
    image: "/content/bottles.png",
    description: "Turnkey monoblock bottling plants integrating bottle rinsing, sterile servo piston or flowmeter filling, ROPP/screw capping, and induction foil sealing.",
    compatibleMachines: ["Rotary Monoblock Bottling Line", "Linear Servo Liquid Fillers", "ROPP Cap Sealing System"],
    outputSpeed: "Up to 120 Bottles / Min",
    badge: "cGMP Sanitary",
  },
];

export const GLOBAL_CLIENT_PARTNERS: ClientPartnerLogo[] = [
  { name: "Himalaya", logo: "/customerlogos/himalaya.png" },
  { name: "TT", logo: "/customerlogos/TT.png" },
  { name: "Aavin", logo: "/customerlogos/aavin.png" },
  { name: "P&G", logo: "/customerlogos/p&g.png" },
  { name: "ITC", logo: "/customerlogos/itc.png" },
  { name: "Britannia", logo: "/customerlogos/britannia.png" },
  { name: "Nestle", logo: "/customerlogos/nestle.png" },
  { name: "McDowell", logo: "/customerlogos/mcdowell.jpg" },
  { name: "RKG", logo: "/customerlogos/rkg.jpeg" },
  { name: "Sika", logo: "/customerlogos/sika.jpeg" },
  { name: "Glenmark", logo: "/customerlogos/glenmark.png" },
  { name: "Amul", logo: "/customerlogos/amul.png" },
  { name: "Nandini", logo: "/customerlogos/nandini.jpeg" },
  { name: "Mother Dairy", logo: "/customerlogos/mother-dairy.png" },
  { name: "Murugappa", logo: "/customerlogos/murugappa.png" },
  { name: "Milma", logo: "/customerlogos/milma.jpeg" },
];

export const TOP_NOTCH_PRODUCTS: TopNotchProduct[] = [
  {
    id: 1,
    name: "Vertical Form Fill Sealing Machine (VFFS)",
    category: "Automatic packing machine",
    purpose: "High-precision packaging solution for powder & granule products with advanced servo sealing technology and PLC touch controls.",
    image: "/content/T4M-1034.JPG",
    speed: "40 – 120 Bags/Min",
    power: "3.5 kW, 3-Phase",
    accuracy: "±0.5% – 1%",
  },
  {
    id: 2,
    name: "Multihead weigher with VFFS",
    category: "High Accuracy/speed packing machine",
    purpose: "A high-speed combination system designed to weigh and fill snacks, grains, and frozen foods using 10/14 precision digital weighing heads.",
    image: "/content/Multihead.jpg",
    speed: "60 – 140 Bags/Min",
    power: "4.8 kW, 3-Phase",
    accuracy: "±0.2 – 0.5g",
  },
  {
    id: 3,
    name: "Continuous band sealing machine",
    category: "Semi-automatic packing machine",
    purpose: "Continuous band sealing machine suitable for pharmaceuticals, chemicals, dairy, cosmetics, food, seeds, automobile and electronic parts packaging.",
    image: "/content/CBS V 910.JPG",
    speed: "0 – 16 Meters/Min",
    power: "750 W, Single Phase",
    accuracy: "Constant Heat PID",
  },
  {
    id: 4,
    name: "Industrial Double Helical Ribbon Blender",
    category: "Processing Machines",
    purpose: "Homogeneous powder and granule blending with zero dead zones, counter-acting double ribbons, and liquid atomization.",
    image: "/content/product-image.jpeg",
    speed: "25 – 45 RPM VFD",
    power: "11 kW, 3-Phase 415V",
    accuracy: "99.8% Homogeneity",
  },
  {
    id: 5,
    name: "Automatic Servo Auger Powder Filler",
    category: "Filling Machines",
    purpose: "Brushless direct-drive servo auger dosing with micro-gram repeatability, anti-dust shroud, and split hopper.",
    image: "/content/Pouches.png",
    speed: "25 – 65 Fills/Min",
    power: "2.2 kW, 3-Phase 415V",
    accuracy: "±0.5% Gravimetric",
  },
  {
    id: 6,
    name: "High-Speed Dynamic Checkweigher",
    category: "Inspection & Quality Control",
    purpose: "100% inline package weight verification with German EMFR loadcell, pneumatic rejector, and 21 CFR Part 11 reporting.",
    image: "/content/boxes.png",
    speed: "Up to 150 Packs/Min",
    power: "0.8 kW, Single Phase 220V",
    accuracy: "±0.2g Dynamic",
  },
];

export const WHY_PARTNER_POINTS: WhyPartnerPoint[] = [
  {
    id: "experience",
    title: "Decades of Experience",
    description: "Since 1999, we've perfected our craft, delivering reliable and innovative packaging automation engineering solutions across 500+ industrial installations.",
    image: "/whychooseus/experience.jpg",
    badge: "Est. 1999",
    gradient: "from-blue-600 to-sky-400",
  },
  {
    id: "trademark",
    title: "Registered Trademark ®",
    description: "Our brand is legally registered and protected under trademark law, ensuring authenticity, trust, and originality in every automation solution we deliver.",
    image: "/whychooseus/trademark.jpg",
    badge: "Official ®",
    gradient: "from-purple-600 to-indigo-400",
  },
  {
    id: "iec",
    title: "IEC Certified Exporter",
    description: "Holding a valid Import Export Code (IEC), we are authorized and accredited to deliver world-class automation and packaging lines across international markets.",
    image: "/whychooseus/IEC.jpg",
    badge: "Global Exporter",
    gradient: "from-amber-600 to-yellow-400",
  },
  {
    id: "quality",
    title: "Certified Quality",
    description: "Our ISO 9001:2015 & CE certifications guarantee the highest international standards of quality, operator safety, and operational precision across all equipment.",
    image: "/whychooseus/iso.jpg",
    badge: "ISO 9001:2015",
    gradient: "from-emerald-600 to-teal-400",
  },
];
