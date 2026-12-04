// ============================================================================
// Technopac Master Data & Catalog for Mobile (Synchronized with www.technopac.net)
// 100% Parity with live Technopac production database and services
// ============================================================================

export const TECHNOPAC_COMPANY = {
  name: "Technopac Automation",
  brandName: "TechnoMart | TECHNOPAC",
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
    address: "Sf. No. 10/2B, V.K.V Kumaraguru Nagar, Saravanampatti Post",
    city: "Coimbatore",
    state: "Tamil Nadu",
    pincode: "641035",
    country: "India",
    mapsUrl: "https://maps.google.com/?q=SP+AUTOMATION+AND+PACKAGING+MACHINE+TECHNOPAC+Coimbatore"
  },
  regionalOffices: [
    {
      city: "Hyderabad Office",
      address: "16, Industrial Development Area Rd, Kukatpally, Balanagar, Hyderabad, Telangana – 500037",
      type: "Regional Office",
      state: "Telangana",
      country: "India",
      role: "Regional Service & Sales Hub"
    },
    {
      city: "Mysuru Office",
      address: "214 A, Rane Madras road, opp Nisarga Tech Park, Hebbal industrial area, Mysuru - 570018",
      type: "Regional Office",
      state: "Karnataka",
      country: "India",
      role: "Technical Engineering Support & Manufacturing Center",
      mapsUrl: "https://maps.app.goo.gl/zvKaPfFxAwadveFAA"
    }
  ],
  internationalPresence: [
    { country: "China", name: "TECHNOPAC – BARTERS international HK Limited", address: "Shaoxing, China", contact: "+86 13575275254" },
    { country: "Sri Lanka", name: "TECHNOPAC – DSS TECHNO", address: "Pitakotte, Sri Lanka", contact: "Tel, Fax, Mobile" },
    { country: "Hong Kong", name: "TECHNOPAC – BARTERS international HK Limited", address: "Kowloon, Hong Kong", contact: "+852 95580041" },
    { country: "Kenya", name: "TECHNOPAC – Ponsel Enterprises (K) Ltd", address: "Nairobi, Kenya", contact: "+254 722894184" }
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

export const PACKAGING_SUBSTRATES = [
  { id: 'pouches', label: 'Pouches & Sachets', icon: '📦', desc: 'VFFS, Stand-Up Zipper, 3/4 Side Seal', target: 'tp-vffs-servo-100' },
  { id: 'cans', label: 'Tin Cans & Jars', icon: '🥫', desc: 'Powder Auger, Seamer, Induction Capping', target: 'tp-auger-filler-servo' },
  { id: 'trays', label: 'Cups & Trays', icon: '🍱', desc: 'Thermoforming, Cup Fill-Seal, MAP Trays', target: 'tp-vffs-servo-100' },
  { id: 'bags', label: 'Bulk Bags (10-50kg)', icon: '🌾', desc: 'Open Mouth, Valve Bag, FIBC Jumbo', target: 'tp-open-mouth-bagger' },
  { id: 'cartons', label: 'Corrugated Cartons', icon: '📦', desc: 'Robotic Pick & Place, Case Packer, Taping', target: 'tp-case-packer-robotic' },
  { id: 'bottles', label: 'Bottles & Vials', icon: '🍾', desc: 'Liquid Monoblock, ROPP Capping, Labeling', target: 'tp-turnkey-pharma-plant' },
];

export const MACHINERY_CATEGORIES = [
  {
    "id": "tp-cat-1",
    "name": "Processing machines",
    "slug": "processing-machines",
    "shortDesc": "Industrial Processing machines engineered for high performance.",
    "icon": "cog",
    "imageUrl": "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=800&q=80",
    "itemCount": 56,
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
    "name": "Filling machines",
    "slug": "filling-machines",
    "shortDesc": "Filling machines are essential in industries such as: •\tFood & Beverage: For filling liquids, powders, and granules into various packaging types. •\tPharmaceuticals: For filling bot",
    "icon": "layers",
    "imageUrl": "https://images.unsplash.com/photo-1581094794329-c8112a89af12?auto=format&fit=crop&w=800&q=80",
    "itemCount": 55,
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
    "name": "Packing machines",
    "slug": "packing-machines",
    "shortDesc": "A semi-automatic sealing machine designed for food product packaging efficiently seals pouches with minimal manual effort. It typically combines automation with user intervention f",
    "icon": "package",
    "imageUrl": "https://images.unsplash.com/photo-1586864387634-30a9da146ddb?auto=format&fit=crop&w=800&q=80",
    "itemCount": 77,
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
    "name": "Secondary packing",
    "slug": "secondary-packing",
    "shortDesc": "Secondary packaging machines are used for packaging products after they have been filled and sealed, typically involving processes like labeling, capping, wrapping, and grouping pr",
    "icon": "package",
    "imageUrl": "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=800&q=80",
    "itemCount": 28,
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
    "name": "Industrial Conveyors",
    "slug": "conveyors",
    "shortDesc": "These conveyor systems help improve efficiency and productivity in various manufacturing, packaging, and handling environments by automating the movement of products, reducing the ",
    "icon": "trending-up",
    "imageUrl": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=800&q=80",
    "itemCount": 34,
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
    "name": "Bagging mc",
    "slug": "bagging-mc",
    "shortDesc": "Bagging machines are used in various industries to efficiently package products into bags, ensuring secure and precise packaging for storage, transport, and retail. These machines ",
    "icon": "shopping-bag",
    "imageUrl": "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80",
    "itemCount": 13,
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
    "name": "Special purpose machines",
    "slug": "special-purpose-machines",
    "shortDesc": "ROBOTICS AND INTEGRATION",
    "icon": "cpu",
    "imageUrl": "https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=800&q=80",
    "itemCount": 11,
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
    "name": "Industrial projects",
    "slug": "industrial-projects",
    "shortDesc": "Industrial Industrial projects engineered for high performance.",
    "icon": "briefcase",
    "imageUrl": "https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=800&q=80",
    "itemCount": 13,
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
    "name": "Design solutions",
    "slug": "design-solutions",
    "shortDesc": "Industrial Design solutions engineered for high performance.",
    "icon": "compass",
    "imageUrl": "https://images.unsplash.com/photo-1450101499163-c8848c66ca85?auto=format&fit=crop&w=800&q=80",
    "itemCount": 10,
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
    "name": "Turnkey",
    "slug": "turnkey",
    "shortDesc": "At Technopac,  we specialize in delivering end-to-end turnkey projects for the Food, Pharma, and Chemical industries. From concept to commissioning, we provide complete design, con",
    "icon": "check-circle",
    "imageUrl": "https://images.unsplash.com/photo-1606787366850-de6330128bfc?auto=format&fit=crop&w=800&q=80",
    "itemCount": 4,
    "subcategories": [
      "Food Industry Turnkey Projects",
      "Pharma Industry Turnkey Projects",
      "Chemical Industry Turnkey Projects",
      "GHEE PLANT TURNKEY PROJECT"
    ]
  },
  {
    "id": "tp-cat-11",
    "name": "Inspection & quality control equipments",
    "slug": "inspection-qc",
    "shortDesc": "These machines are used to ensure product quality, safety, and compliance before products are dispatched.",
    "icon": "shield-check",
    "imageUrl": "https://images.unsplash.com/photo-1581094271901-8022df4466f9?auto=format&fit=crop&w=800&q=80",
    "itemCount": 2,
    "subcategories": [
      "Check weigher",
      "Metal Detector"
    ]
  },
  {
    "id": "tp-cat-12",
    "name": "Industrial Machine",
    "slug": "industrial-machine",
    "shortDesc": "Industrial Industrial Machine engineered for high performance.",
    "icon": "tool",
    "imageUrl": "https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?auto=format&fit=crop&w=800&q=80",
    "itemCount": 8,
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

export const TECHNOPAC_PRODUCTS = [
  {
    "id": "tp-m-350",
    "name": "Semi-automatic batter filling machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Semi-automatic batter filling machine",
    "model": "TP-350-SEMI-AUT",
    "tagline": "The machine is designed for accurate and hygienic filling of batter into containers or pouches, ensuring consistent filling quantities while reducing manual labour and product wastage. It is suitable for small, medium, and growing food-processing units requiring a simple and efficient batter filling solution.",
    "description": "The Semi-Automatic Batter Filling Machine is a food-grade filling system designed for accurately dispensing liquid and semi-liquid batter into pouches, cups, containers, or other suitable packaging formats. The machine combines controlled filling with manual loading and unloading of containers, making it suitable for small and medium-scale batter production units. It helps maintain consistent filling quantities, reduce product wastage, and improve packaging efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10–40 Packs/Minute",
    "speed": "Up to 20–40 Fills/Min (Depending on Product & Quantity)",
    "materialGrade": "SS304 / Food-Grade Construction",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Foot Switch / Push Button",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pneumatic/Piston Filling System",
      "Single/Multiple Filling Nozzle Option",
      "Adjustable Filling Volume",
      "Digital Weight/Volume Control",
      "Manual Container Loading",
      "Foot Pedal Operation",
      "Anti-Drip Filling Nozzle",
      "SS304 Food Grade Construction"
    ],
    "applications": [
      "Food",
      "Ready-to-Cook Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1791006145554.png",
    "images": [
      "http://api.technopac.net/files/1791006145554.png"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-349",
    "name": "Batter pouch fully automatic packing machine VFFS",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Batter pouch fully automatic packing machine VFFS",
    "model": "TP-349-BATTER-P",
    "tagline": "The machine is designed for accurate and hygienic packing of food batter into pouches, providing consistent pack weights, reducing product wastage and manual handling, and improving overall packaging speed and productivity. It is suitable for commercial food-processing and ready-to-cook batter manufacturers.",
    "description": "The Batter Pouch Fully Automatic Packing Machine – VFFS (Vertical Form Fill Seal) is an automated packaging system designed for accurately filling and sealing liquid or semi-liquid food batter into pouches. The machine forms the pouch from a continuous roll of packaging film, fills the required quantity of batter, and performs heat sealing and cutting automatically. It provides hygienic, consistent, and efficient packaging with minimal manual intervention.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20–80 Pouches/Minute",
    "speed": "Up to 30–80 Pouches/Min (Depending on Product & Pack Size)",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Fully Automatic VFFS System",
      "Liquid/Paste Piston Pump Filling",
      "Automatic Film Unwinding",
      "Vertical Pouch Forming",
      "Filling & Sealing",
      "Servo-Driven Film Pulling",
      "PLC & HMI Touchscreen Control",
      "Adjustable Filling Volume"
    ],
    "applications": [
      "Food",
      "Ready-to-Cook Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1791005570519.png",
    "images": [
      "http://api.technopac.net/files/1791005570519.png"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-348",
    "name": "jamun cups packing machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "jamun cups packing machine",
    "model": "TP-348-JAMUN-CU",
    "tagline": "The purpose of the Jamun Cups Packing Machine is to automate the filling and sealing of jamun products into individual cups. It reduces manual intervention, improves packaging speed and provides consistent portion control and reliable sealing.",
    "description": "The Jamun Cups Packing Machine is an automatic packaging solution designed for efficiently filling and sealing jamun-based products into individual cups. The machine is suitable for hygienic and consistent cup filling, sealing and packaging operations, helping improve production efficiency while maintaining uniform filling and sealing quality.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20–80 Cups/Minute",
    "speed": "Up to 30–80 Cups/Min (Depending on Product & Pack Size)",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Cup Feeding",
      "Jamun Placement System",
      "Syrup/Ingredient Filling Option",
      "Cup Positioning",
      "Automatic Foil Sealing",
      "Adjustable Filling Volume",
      "PLC & HMI Control",
      "Servo/Indexing System"
    ],
    "applications": [
      "Sweets",
      "Desserts",
      "Ready-to-Eat Food Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1790837112147.png",
    "images": [
      "http://api.technopac.net/files/1790837112147.png"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-347",
    "name": "6 Tons/HR Mango Pulp Processing Line -Complete Solution",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "6 Tons/HR Mango Pulp Processing Line -Complete Solution",
    "model": "TP-347-6-TONSHR",
    "tagline": "The purpose of this processing line is to efficiently convert fresh mangoes into high-quality mango pulp on an industrial scale. It helps reduce manual processing, improve production efficiency and maintain consistent product quality and hygiene.",
    "description": "The 6 Tons/HR Mango Pulp Processing Line is a complete industrial solution designed for high-capacity mango pulp production. The integrated line can handle major processing stages such as mango washing, sorting, pulp extraction, refining, heat treatment, storage and filling. The system is designed for efficient, hygienic and consistent mango pulp processing.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "6 Tons/HR",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "The 6 Tons/HR Mango Pulp Processing Line has a processing capacity of up to 6 tons of fresh mangoes per hour and is designed for automatic and continuous operation. The line can be manufactured using food-grade stainless steel and integrated with a PLC-based control system for efficient process monitoring and operation. It includes essential processing stages such as mango washing",
      "sorting",
      "pulp extraction",
      "refining",
      "pasteurization and storage. The complete system can be customized according to production capacity",
      "product requirements and packaging needs",
      "making it suitable for hygienic and efficient large-scale mango pulp processing."
    ],
    "applications": [
      "Fruit Pulp",
      "Beverage Processing Industry"
    ],
    "imageUrl": "http://api.technopac.net/files/1790832971596.jpeg",
    "images": [
      "http://api.technopac.net/files/1790832971596.jpeg"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-346",
    "name": "Adhesive Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Adhesive Packing Machine",
    "model": "TP-346-ADHESIVE",
    "tagline": "The machine is designed for accurate filling and efficient packing of adhesive and glue products, ensuring consistent pack quantities, reducing product wastage, minimizing manual handling, and improving packaging productivity. It is suitable for small, medium, and large-scale adhesive manufacturing and packaging operations.",
    "description": "The Adhesive Packing Machine is an automatic or semi-automatic packaging system designed for accurately filling and packing liquid, semi-liquid, and viscous adhesive products into suitable containers such as bottles, jars, tubes, pouches, and cartridges. The machine provides controlled filling, sealing, and packing operations while minimizing product wastage and maintaining consistent pack quantity.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Less than 50 g",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Precision Adhesive Filling System",
      "Piston/Pump Filling Mechanism",
      "Adjustable Filling Volume",
      "Heated Hopper Option for High-Viscosity Adhesives",
      "Anti-Drip Filling Nozzle",
      "Temperature Control",
      "PLC & HMI Control",
      "Automatic Pouch/Bottle Filling & Sealing"
    ],
    "applications": [
      "Adhesive",
      "Glue",
      "Viscous Product Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1790143338244.png",
    "images": [
      "http://api.technopac.net/files/1790143338244.png"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-345",
    "name": "Coir Pith Pneumatic Spreading Machine",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "Coir Pith Pneumatic Spreading Machine",
    "model": "TP-345-COIR-PIT",
    "tagline": "The machine is designed for uniform spreading of coir pith and coco peat, providing controlled distribution over drying or processing areas. It helps reduce manual material handling, improve spreading consistency and overall productivity, and is suitable for large-scale coir pith processing operations.",
    "description": "The Coir Pith Pneumatic Spreading Machine is an industrial material-handling system designed for the controlled and uniform spreading of processed coir pith or coco peat over a designated area. It uses a pneumatic conveying system with a blower, feeding arrangement, conveying pipeline, and adjustable spreading nozzles to distribute coir pith evenly. The system helps reduce manual labour and provides consistent spreading during coir pith processing, drying, composting, and growing-media preparation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pneumatic Spreading System",
      "Uniform Coir Pith Distribution",
      "Air Blower System",
      "Adjustable Spreading Width",
      "Controlled Material Feeding",
      "Conveyor Integration",
      "Adjustable Air Pressure",
      "Continuous Operation"
    ],
    "applications": [
      "Coir pith processing plants",
      "Coco peat manufacturing",
      "Coir pith drying yards",
      "Composting facilities",
      "Agriculture and horticulture",
      "Nurseries and greenhouse applications"
    ],
    "imageUrl": "http://api.technopac.net/files/1789986003298.png",
    "images": [
      "http://api.technopac.net/files/1789986003298.png"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-344",
    "name": "Coir pith feeding and weighing systems.",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "Coir pith feeding and weighing systems.",
    "model": "TP-344-COIR-PIT",
    "tagline": "Used for controlled feeding and accurate weighing of coir pith before further processing or packaging. It helps maintain uniform material quantity, reduce manual handling, improve weighing accuracy, and provide a consistent feed rate to downstream equipment.",
    "description": "A Coir Pith Feeding and Weighing System is an industrial material handling and weighing system designed for the controlled feeding, conveying, and accurate weighing of coir pith or coco peat before further processing or packaging. The system helps maintain a consistent flow of material and accurately measures the required quantity for briquetting, block making, bagging, or other coir pith processing applications. It can be integrated with conveyors, hoppers, weighing units, and automatic controls for continuous operation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Suitable Carbon Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Digital Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Coir Pith Feeding",
      "Accurate Weighing System",
      "Continuous Material Feeding",
      "Controlled Material Flow",
      "Adjustable Feeding Rate",
      "Load Cell Based Weighing",
      "Hopper Feeding System",
      "Uniform Material Feeding"
    ],
    "applications": [
      "Coir Pith",
      "Coco Peat",
      "Agricultural Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789986078277.png",
    "images": [
      "http://api.technopac.net/files/1789986078277.png"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-343",
    "name": "Sachet packing machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Sachet packing machine",
    "model": "TP-343-SACHET-P",
    "tagline": "Used for accurately filling and sealing products into small sachets of different sizes and quantities while reducing manual handling, product wastage, and packaging time.",
    "description": "A Sachet Packing Machine is an automatic packaging machine designed for filling and sealing liquid, powder, granule, or other free-flowing products into small individual sachets. The machine can perform film feeding, pouch forming, product dosing, heat sealing, cutting, and sachet discharge in a continuous operation. It is suitable for high-speed, hygienic, and consistent single-use packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30–300 Sachets/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Digital Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Sachet Forming",
      "Filling & Sealing",
      "Volumetric Cup Filler",
      "Auger Filler",
      "Liquid Piston Filler",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "Adjustable Filling Volume"
    ],
    "applications": [
      "Food",
      "Dairy",
      "FMCG",
      "Pharmaceutical",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789194727335.jpg",
    "images": [
      "http://api.technopac.net/files/1789194727335.jpg",
      "http://api.technopac.net/files/1789194727337.jpg",
      "http://api.technopac.net/files/1789194727338.jpg"
    ],
    "isPopular": true,
    "isFeatured": true
  },
  {
    "id": "tp-m-342",
    "name": "Milk pouch packing",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Milk pouch packing,",
    "model": "TP-342-MILK-POU",
    "tagline": "Used for automatically filling and sealing milk into pouches of different capacities while maintaining consistent fill quantity, hygienic packaging, leak-proof sealing, and high production speed.",
    "description": "A Milk Pouch Packing Machine is an automatic packaging machine designed for accurately filling and sealing liquid milk into flexible polyethylene or laminated pouches. The machine performs pouch forming, milk filling, sealing, cutting, and pouch discharge in a continuous operation. It is designed for hygienic milk packaging with consistent pack volume, reliable sealing, and high production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500–2,000 Pouches/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Form Fill Seal System",
      "Vertical Form Fill Seal (VFFS)",
      "Milk Pouch Forming",
      "Accurate Volumetric Filling",
      "PLC & HMI Control",
      "Adjustable Filling Volume",
      "No Pouch–No Fill System",
      "Automatic Film Tracking"
    ],
    "applications": [
      "Dairy",
      "Milk Processing",
      "Beverage Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789191739976.jpg",
    "images": [
      "http://api.technopac.net/files/1789191739976.jpg",
      "http://api.technopac.net/files/1789191739977.jpg"
    ],
    "isPopular": true,
    "isFeatured": false
  },
  {
    "id": "tp-m-340",
    "name": "Ketchup manufacturing line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Ketchup manufacturing line",
    "model": "TP-340-KETCHUP-",
    "tagline": "Used for the hygienic and efficient production of ketchup and tomato-based sauces with consistent formulation, viscosity, flavour, colour, and quality while reducing manual processing and improving production capacity.",
    "description": "A Ketchup Manufacturing Line is an integrated food-processing system designed for the complete production of tomato ketchup and other tomato-based sauces, from raw material preparation to final filling and packaging. The line can include tomato washing, sorting, pulping, refining, ingredient mixing, cooking, homogenization, deaeration, cooling, filling, sealing, and packaging. It provides consistent taste, texture, viscosity, colour, hygiene, and production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Complete Ketchup Processing Line",
      "Tomato Pulp Preparation System",
      "Mixing Tank",
      "Ingredient Blending System",
      "High-Shear Mixer",
      "Homogenizer",
      "Heating System",
      "Cooking System"
    ],
    "applications": [
      "Food",
      "Sauce",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789119743920.jpeg",
    "images": [
      "http://api.technopac.net/files/1789119743920.jpeg"
    ],
    "isPopular": true,
    "isFeatured": false
  },
  {
    "id": "tp-m-339",
    "name": "Milkshake manufacturing line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Milkshake manufacturing line",
    "model": "TP-339-MILKSHAK",
    "tagline": "Used for the hygienic and efficient production of different varieties of milkshakes and flavoured milk beverages with consistent taste, texture, viscosity, flavour, and quality.",
    "description": "A Milkshake Manufacturing Line is an integrated dairy and beverage processing system designed for the complete production of milkshakes and flavoured milkshake beverages, from ingredient preparation and mixing to homogenization, pasteurization, cooling, filling, sealing, and packaging. The line can process milk with sugar, milk powder, flavourings, cocoa, fruit preparations, stabilizers, and other ingredients to produce smooth, consistent, hygienic, and ready-to-drink milkshake products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Milkshake Mixing System",
      "Ingredient Mixing Tank",
      "High-Shear Mixer",
      "Homogenizer",
      "Pasteurization System",
      "Product Holding Tank",
      "Cooling System",
      "Refrigeration Unit"
    ],
    "applications": [
      "Dairy",
      "Beverage",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789118808290.jpg",
    "images": [
      "http://api.technopac.net/files/1789118808290.jpg",
      "http://api.technopac.net/files/1789118808292.jpg"
    ],
    "isPopular": true,
    "isFeatured": false
  },
  {
    "id": "tp-m-338",
    "name": "Retort cooling system",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Retort cooling system",
    "model": "TP-338-RETORT-C",
    "tagline": "Used for rapidly and uniformly cooling heat-processed products after sterilization while maintaining controlled pressure and temperature conditions. It helps prepare the products for safe handling, labeling, storage, and secondary packaging.",
    "description": "A Retort Cooling System is an industrial cooling system used after the thermal sterilization or pasteurization cycle of packaged food and beverage products. It gradually reduces the temperature of the containers using controlled cooling water circulation, helping protect product quality and minimize thermal shock or deformation of the packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 10,000 Litres/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Retort Cooling System",
      "Rapid Product Cooling",
      "Chilled Water Circulation",
      "Cooling Water Tank",
      "Circulation Pump",
      "Plate Heat Exchanger",
      "Temperature Control System",
      "Automatic Cooling Cycle"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Dairy Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789117931295.jpg",
    "images": [
      "http://api.technopac.net/files/1789117931295.jpg",
      "http://api.technopac.net/files/1789117931296.jpg"
    ],
    "isPopular": true,
    "isFeatured": false
  },
  {
    "id": "tp-m-337",
    "name": "Pet bottle retort sterilizer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Pet bottle retort sterilizer",
    "model": "TP-337-PET-BOTT",
    "tagline": "Used for thermal sterilization of sealed PET bottles to improve product safety and shelf life while maintaining the required product quality. It is also used for products that require controlled heat treatment after filling and sealing.",
    "description": "A PET Bottle Retort Sterilizer is an industrial thermal processing system designed to sterilize heat-processable products filled and sealed in PET bottles. The machine uses controlled temperature, pressure, and processing time to reduce microorganisms and improve the shelf stability of packaged products. It is suitable for applications requiring commercial sterilization or pasteurization of packaged liquid and semi-liquid food products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 2,000 Bottles/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PET Bottle Retort Sterilization System",
      "Hot Water Spray/Immersion Sterilization",
      "Controlled Temperature & Pressure",
      "Automatic Temperature Control",
      "Digital Temperature Display",
      "PLC & HMI Control",
      "Adjustable Sterilization Time",
      "Cooling System"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Processed Food Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789117213409.jpg",
    "images": [
      "http://api.technopac.net/files/1789117213409.jpg",
      "http://api.technopac.net/files/1789117213411.jpg",
      "http://api.technopac.net/files/1789117213412.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-336",
    "name": "Buffer/balance tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Buffer/balance tank",
    "model": "TP-336-BUFFERBA",
    "tagline": "Used to maintain a continuous and uniform product flow between processing machines, provide temporary product storage, balance variations in inlet and outlet flow, and prevent frequent starting and stopping of connected equipment.",
    "description": "A Buffer/Balance Tank is a stainless-steel process tank used in dairy, food, beverage, and liquid-processing plants to temporarily hold and regulate product flow between different processing stages. It acts as an intermediate storage vessel, ensuring a steady and controlled supply to downstream equipment while accommodating variations in flow rate and preventing interruptions in the production line.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100–5000 Litres (Customizable)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Dairy",
      "Food",
      "Beverage Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789116706781.jpg",
    "images": [
      "http://api.technopac.net/files/1789116706781.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-335",
    "name": "Milk homogenizer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Milk homogenizer",
    "model": "TP-335-MILK-HOM",
    "tagline": "Used to uniformly disperse milk fat and other components throughout milk, reducing separation and improving the stability, texture, appearance, and shelf-life characteristics of milk and dairy products.",
    "description": "A Milk Homogenizer is a dairy-processing machine designed to reduce the size of fat globules in milk and distribute them uniformly throughout the liquid. It helps prevent cream separation and produces a smooth, stable, and consistent milk emulsion. The machine is widely used in dairy and milk-processing plants for improving the texture, appearance, and stability of milk and milk-based products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 10,000 Litres/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "High-Pressure Homogenization System",
      "Stainless Steel SS304/SS316 Construction",
      "Sanitary Food-Grade Design",
      "High-Pressure Pump",
      "Homogenizing Valve",
      "Multi-Stage Homogenization Option",
      "Adjustable Homogenizing Pressure",
      "Pressure Gauge"
    ],
    "applications": [
      "Dairy",
      "Food Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789110078070.jpg",
    "images": [
      "http://api.technopac.net/files/1789110078070.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-334",
    "name": "Ingredient premix tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Ingredient premix tank",
    "model": "TP-334-INGREDIE",
    "tagline": "Used for accurately mixing and preparing ingredient premixes before feeding them into cooking, processing, filling, or packaging systems. It helps maintain uniform composition and consistent product quality.",
    "description": "An Ingredient Premix Tank is a stainless-steel processing vessel designed for preparing, mixing, and holding liquid or semi-liquid ingredient premixes before they are transferred to the next stage of production. It provides controlled and hygienic mixing of multiple ingredients to achieve a uniform and consistent mixture. The tank can be equipped with an agitator, heating system, temperature control, and hygienic piping according to the application.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Dairy",
      "Pharmaceutical",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789108933525.jpg",
    "images": [
      "http://api.technopac.net/files/1789108933525.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-333",
    "name": "Raw Milk Storage Tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Raw Milk Storage Tank",
    "model": "TP-333-RAW-MILK",
    "tagline": "Used for hygienically storing raw milk before pasteurization, separation, homogenization, or other dairy-processing operations while maintaining the required temperature and product quality.",
    "description": "A Raw Milk Storage Tank is a hygienic stainless-steel storage vessel designed for the temporary storage and preservation of raw milk before further processing. It maintains milk in a controlled environment and is commonly equipped with an agitator, insulation, and temperature monitoring system to help maintain product quality and prevent contamination. The tank is suitable for dairy processing plants and milk collection facilities.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 20,000 Litres",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Raw Milk Storage Tank",
      "SS304/SS316 Food Grade Construction",
      "Vertical/Horizontal Tank Design",
      "Insulated Tank Body",
      "Cooling/Chilling System",
      "Temperature Control",
      "Digital Temperature Display",
      "CIP Cleaning System"
    ],
    "applications": [
      "Dairy",
      "Milk Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789107047460.jpg",
    "images": [
      "http://api.technopac.net/files/1789107047460.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-332",
    "name": "Automatic Atta Pouch Packing Machine(5 Kg)",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Automatic Atta pouch packing  machine (5kgs)",
    "model": "TP-332-AUTOMATI",
    "tagline": "The primary purpose of the machine is to automate the weighing and packing of 5 kg atta pouches with consistent weight and sealing quality. It reduces manual labor, minimizes product wastage, improves packaging speed, and maintains hygienic handling of flour.",
    "description": "An Automatic Atta Pouch Packing Machine (5 Kg) is an automatic packaging machine designed for accurately weighing and packing wheat flour (atta) into 5 kg pouches. The machine integrates weighing, pouch forming, filling, sealing, and cutting operations to provide consistent and hygienic packaging. It is suitable for flour mills, food-processing units, and FMCG packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100/pack",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Heavy-Duty Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "5 kg Atta",
      "Flour Packing"
    ],
    "imageUrl": "http://api.technopac.net/files/1788521847657.png",
    "images": [
      "http://api.technopac.net/files/1788521847657.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-331",
    "name": "Dehydrated Fruits & Vegetables Manufacturing line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Dehydrated Fruits & Vegetables Manufacturing line",
    "model": "TP-331-DEHYDRAT",
    "tagline": "Used for large-scale processing of fresh fruits and vegetables into dehydrated products with reduced moisture content and extended shelf life. The line helps minimize manual processing, maintain consistent product quality, and improve overall production efficiency.",
    "description": "A Dehydrated Fruits & Vegetables Manufacturing Line is an integrated food-processing production line designed for washing, preparation, cutting, blanching, drying, cooling, and packing of fruits and vegetables. The line combines multiple processing stages to efficiently convert fresh produce into shelf-stable dehydrated products while maintaining product quality, colour, flavour, and texture. The complete line can be customized according to the product, production capacity, and required final moisture level.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Semi-Automatic Weighing & Packing System",
      "Manual Product Feeding",
      "Adjustable Filling Weight",
      "Digital Weight Controller",
      "Pouch/Bag Filling & Sealing",
      "Adjustable Sealing Temperature",
      "Foot Pedal Operation",
      "Pneumatic Sealing System"
    ],
    "applications": [
      "Food Processing",
      "Dehydrated Food Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788414119390.png",
    "images": [
      "http://api.technopac.net/files/1788414119390.png",
      "http://api.technopac.net/files/1788586311177.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-330",
    "name": "Dehydrated Fruit & Vegetable Packing Machine (Semi-automatic)",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Dehydrated Fruit & Vegetable Packing Machine (Semi-automatic)",
    "model": "TP-330-DEHYDRAT",
    "tagline": "Used for accurate filling and sealing of dehydrated fruits and vegetables into different pack sizes. It helps improve packing speed, product hygiene, weighing accuracy and consistency compared with manual packing.",
    "description": "A Dehydrated Fruit & Vegetable Packing Machine (Semi-Automatic) is a food packaging machine designed for weighing, filling and sealing dehydrated fruits and vegetables into pouches or bags. It provides accurate product filling, reliable sealing and improved packaging efficiency while reducing manual handling. The machine is suitable for different types of dried and dehydrated products and can be customized according to pack size and product characteristics.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10–40 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Semi-Automatic Weighing & Packing System",
      "Volumetric Cup/Linear Weigher Option",
      "Manual Product Feeding",
      "Adjustable Filling Weight",
      "Digital Weight Controller",
      "Pouch/Bag Filling & Sealing",
      "Foot Pedal Operation",
      "Pneumatic/Servo Sealing System"
    ],
    "applications": [
      "Dehydrated fruits",
      "dried vegetables",
      "dried mango",
      "dried banana",
      "dried pineapple",
      "dried apple"
    ],
    "imageUrl": "http://api.technopac.net/files/1788348050982.png",
    "images": [
      "http://api.technopac.net/files/1788348050982.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-329",
    "name": "Vegetables & Fruits Sorting & Inspection Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Vegetables & Fruits Sorting & Inspection Conveyor",
    "model": "TP-329-VEGETABL",
    "tagline": "Used for inspecting and separating products according to quality, size, colour, shape or visible defects before further processing, packing or dispatch. It helps maintain consistent product quality and reduces manual sorting effort.",
    "description": "A Sorting & Inspection Conveyor is an industrial conveyor system designed for continuous inspection, sorting and quality checking of products during food-processing and packaging operations. It allows operators or automated inspection systems to identify and remove defective, damaged, discoloured, undersized, oversized or foreign-contaminated products. The conveyor provides smooth product movement and improves quality control and production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500–5,000 kg/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Food-Grade Material",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous Inspection Conveyor",
      "Belt Conveyor System",
      "Adjustable Conveyor Speed",
      "Variable Speed Drive",
      "SS304 Food Grade Construction",
      "Inspection Platform",
      "LED Inspection Lighting",
      "Adjustable Height"
    ],
    "applications": [
      "Food Processing",
      "Quality Control",
      "Packaging Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788346441171.png",
    "images": [
      "http://api.technopac.net/files/1788346441171.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-328",
    "name": "Vegetable & Fruits cooling conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Vegetable & Fruits cooling conveyor",
    "model": "TP-328-VEGETABL",
    "tagline": "Used for continuous cooling of hot or warm products after cooking, baking, frying, blanching, drying or other heat-treatment processes. It helps achieve the required product temperature before handling, further processing or packaging.",
    "description": "A Cooling Conveyor is an industrial material-handling and food-processing conveyor system designed to cool hot or warm products during continuous production. It transfers products through a controlled cooling area using ambient air or forced air circulation, helping reduce product temperature before further processing, inspection or packaging. The conveyor can be customized in length, width, belt type and cooling arrangement according to the application.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500–5,000 kg/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Food-Grade Material",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous Cooling System",
      "Conveyor Belt",
      "Forced Air Cooling",
      "Air Blower/Fan System",
      "Adjustable Conveyor Speed",
      "Variable Speed Drive",
      "SS304 Food Grade Construction",
      "Perforated/Mesh Belt Option"
    ],
    "applications": [
      "Food Processing",
      "Bakery",
      "Confectionery",
      "Packaging Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788345910745.png",
    "images": [
      "http://api.technopac.net/files/1788345910745.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-327",
    "name": "Fruit & Vegetable Dehydrator",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Fruit & Vegetable Dehydrator",
    "model": "TP-327-FRUIT-VE",
    "tagline": "Used for removing moisture from fresh fruits and vegetables to increase shelf life, prevent microbial spoilage and produce dried food products suitable for storage, further processing and packaging.",
    "description": "A Fruit & Vegetable Dehydrator is an industrial food-processing machine designed to remove moisture from fruits and vegetables using controlled hot air circulation. It helps extend shelf life, reduce moisture content and preserve the natural colour, flavour and nutritional properties of the products. The machine provides uniform drying and is suitable for small, medium and large-scale food-processing operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50–1,000 kg/batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Hot Air Circulation System",
      "Uniform Air Distribution",
      "Adjustable Drying Temperature",
      "Adjustable Drying Time",
      "Multiple Tray Configuration",
      "SS304 Food Grade Construction",
      "Digital Temperature Controller",
      "Humidity Control Optional"
    ],
    "applications": [
      "Food Processing",
      "Dehydration",
      "Dry Food Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788344252256.png",
    "images": [
      "http://api.technopac.net/files/1788344252256.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-326",
    "name": "Vegetable & fruits Blanching Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Vegetable & fruits Blanching Machine",
    "model": "TP-326-VEGETABL",
    "tagline": "Used to heat-treat fruits and vegetables before further processing. It helps preserve colour, flavour and texture, reduces enzymatic activity and prepares products for freezing, dehydration, canning and other food-processing operations.",
    "description": "A Vegetable & Fruits Blanching Machine is an industrial food-processing machine designed for blanching fresh fruits and vegetables using hot water or steam for a controlled period. It helps deactivate enzymes, reduce microbial load, preserve natural colour, maintain texture and prepare products for further processing such as freezing, drying, canning or packaging. The machine provides uniform and continuous blanching with controlled temperature and processing time.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100–2,000 kg/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Hot Water/Steam Blanching System",
      "Continuous Conveyorized Operation",
      "Adjustable Blanching Temperature",
      "Adjustable Blanching Time",
      "SS304 Food Grade Construction",
      "Steam or Electric Heating Option",
      "Water Circulation System",
      "Temperature Control System"
    ],
    "applications": [
      "Food Processing",
      "Frozen Food",
      "Canning Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788343171254.png",
    "images": [
      "http://api.technopac.net/files/1788343171254.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-325",
    "name": "Vegetable & fruits automatic cutting/slicing machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Vegetable & fruits automatic cutting/slicing machine",
    "model": "TP-325-VEGETABL",
    "tagline": "Used for fast and uniform cutting, slicing, chopping or dicing of fruits and vegetables before cooking, processing, dehydration, freezing or packaging. It improves production efficiency and provides consistent cut sizes.",
    "description": "A Vegetable & Fruits Automatic Cutting/Slicing Machine is an industrial food-processing machine designed for automatic and uniform cutting, slicing, dicing and chopping of fruits and vegetables. It provides consistent product size and shape while reducing manual labour, processing time and product handling. The cutting system can be customized with different blades and cutting arrangements according to the product and required cut size.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100–2,000 kg/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic cutting and slicing system",
      "adjustable cutting thickness",
      "interchangeable cutting blades",
      "continuous operation",
      "uniform slicing",
      "high-speed cutting mechanism",
      "SS304 food-grade construction",
      "hygienic design"
    ],
    "applications": [
      "Food Processing",
      "Frozen Food",
      "Vegetable Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788342250357.png",
    "images": [
      "http://api.technopac.net/files/1788342250357.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-324",
    "name": "vegetables & fruits peeling machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "vegetables & fruits peeling machine",
    "model": "TP-324-VEGETABL",
    "tagline": "Used for fast and consistent removal of the outer skin from fruits and vegetables before cutting, slicing, processing, cooking or packaging. It improves processing speed, hygiene and product uniformity while reducing manual peeling operations.",
    "description": "An Automatic Peeling Machine is an industrial food-processing machine designed to efficiently remove the outer skin or peel from fruits and vegetables. It uses mechanical peeling, abrasive rollers, rotating blades or other suitable peeling mechanisms to provide uniform peeling with minimum product damage and reduced manual labour. The machine is suitable for continuous processing and can be customized according to the product and required capacity.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100–2,000 kg/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic peeling system",
      "continuous operation",
      "abrasive/roller or blade peeling mechanism",
      "adjustable peeling time",
      "uniform peeling",
      "gentle product handling",
      "SS304 food-grade construction",
      "hygienic design"
    ],
    "applications": [
      "Food Processing",
      "Vegetable Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788341482686.png",
    "images": [
      "http://api.technopac.net/files/1788341482686.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-323",
    "name": "Vegetable & Fruit Washing Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Vegetable & Fruit Washing Machine",
    "model": "TP-323-VEGETABL",
    "tagline": "Used for hygienically cleaning fruits and vegetables before further processing, cutting, peeling, grading, packing or cooking. It helps maintain product quality and improves overall food-processing hygiene.",
    "description": "A Vegetable & Fruit Washing Machine is an industrial food-processing machine designed for efficient washing and cleaning of fresh fruits and vegetables. It removes soil, dust, mud, surface impurities and other contaminants using water circulation, spraying, bubbling or mechanical washing. The machine provides hygienic and consistent cleaning while reducing manual labour and improving processing efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500–5,000 kg/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control Panel / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous washing system",
      "rotating/brush or bubble washing mechanism",
      "high-pressure water spray",
      "adjustable washing time",
      "gentle product handling",
      "SS304 food-grade construction",
      "hygienic design",
      "water circulation system"
    ],
    "applications": [
      "Food Processing",
      "Fresh Produce Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788340882279.png",
    "images": [
      "http://api.technopac.net/files/1788340882279.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-322",
    "name": "chocolate manufacturing line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Chocolate manufacturing line",
    "model": "TP-322-CHOCOLAT",
    "tagline": "Used for continuous and hygienic production of different types of chocolate products with consistent taste, texture, shape, weight, and appearance while improving production capacity and reducing manual handling.",
    "description": "A Chocolate Manufacturing Line is an integrated food processing system designed for the complete production of chocolate products, from raw material processing to final forming and cooling. The line can include cocoa and sugar processing, mixing, refining, conching, tempering, moulding, cooling, and chocolate demoulding. It provides consistent product quality, texture, shape, and weight while reducing manual operations and improving production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Complete Chocolate Processing Line",
      "Chocolate Melting System",
      "Chocolate Refiner",
      "Conche Machine",
      "Chocolate Tempering Machine",
      "Chocolate Holding Tank",
      "Depositing Machine",
      "Moulding System"
    ],
    "applications": [
      "Confectionery",
      "Food Processing",
      "Chocolate Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788339924126.png",
    "images": [
      "http://api.technopac.net/files/1788339924126.png",
      "http://api.technopac.net/files/1788349889121.jpeg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-321",
    "name": "Single Head Tamrind Paste filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Single Head Tamrind Paste filling Machine",
    "model": "TP-321-SINGLE-H",
    "tagline": "Used for accurate and hygienic filling of tamarind paste and other thick food products into containers, ensuring consistent filling quantity, reduced product wastage, and easy operation.",
    "description": "A Single Head Tamarind Paste Filling Machine is a semi-automatic filling system designed for accurate filling of tamarind paste and other thick, viscous food products into jars, bottles, pouches, or containers. The machine uses a precision piston filling mechanism to handle high-viscosity products smoothly while maintaining consistent filling quantities and minimizing product wastage.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 40 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "Pneumatic / Digital Control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Single Head Piston Filling System",
      "Pneumatic/Servo Piston Operation",
      "High-Viscosity Product Handling",
      "Adjustable Filling Volume",
      "High Filling Accuracy (±0.5–1%)",
      "Anti-Drip Filling Nozzle",
      "SS304 Food Grade Product Contact Parts",
      "Hopper with Agitator (Optional)"
    ],
    "applications": [
      "Food Processing",
      "FMCG",
      "Pickle",
      "Sauce",
      "Paste Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1787983600650.png",
    "images": [
      "http://api.technopac.net/files/1787983600650.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-320",
    "name": "Chocolate Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Chocolate Packing Machine",
    "model": "TP-320-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Packing Machine is to automate the wrapping and sealing of chocolate products with consistent packaging quality. It reduces manual handling, improves production efficiency, protects chocolates from moisture and contamination, and provides a professional retail-ready finish.",
    "description": "A Chocolate Packing Machine is an automatic packaging system designed to pack chocolate bars, tablets, candies, pralines, and other confectionery products into hygienic and attractive packages. The machine can perform product feeding, film wrapping, sealing, cutting, and finished-pack discharge in a continuous operation. It can be configured for different chocolate shapes, sizes, packaging materials, and production speeds.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 300 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Heavy-Duty Fabricated Frame",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Horizontal Flow Wrap/Chocolate Wrapping System",
      "Servo Driven Operation",
      "PLC & HMI Touch Screen Control",
      "Automatic Product Feeding",
      "High-Speed Packaging",
      "Adjustable Pack Length",
      "Photoelectric Film Tracking",
      "Centre Seal with End Sealing"
    ],
    "applications": [
      "Chocolate",
      "Confectionery Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1787809723188.png",
    "images": [
      "http://api.technopac.net/files/1787809723188.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-319",
    "name": "Demolding Table",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Cooling Cabinet / Tunnel",
    "model": "TP-319-DEMOLDIN",
    "tagline": "The primary purpose of a Demolding Table is to efficiently remove molded products from their molds without damaging their shape or surface finish. It improves handling efficiency, reduces manual effort, and provides a clean and organized workstation for transferring products to the next processing stage.",
    "description": "A Demolding Table is a specialized worktable used in chocolate and confectionery processing to assist in removing solidified products from molds. It provides a stable and hygienic working surface for controlled demolding and product handling. The table can be designed with manual or assisted demolding features according to production requirements.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Small Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz (if vibratory)",
    "controlSystem": "Manual / Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chocolate Bars",
      "Chocolate Tablets",
      "Chocolate Blocks",
      "Chocolate Coins",
      "Chocolate Bites",
      "Chocolate Pralines",
      "Chocolate Bonbons",
      "Chocolate Truffles"
    ],
    "applications": [
      "Molded Product Demolding",
      "Handling"
    ],
    "imageUrl": "http://api.technopac.net/files/1787808715836.png",
    "images": [
      "http://api.technopac.net/files/1787808715836.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-318",
    "name": "Chocolate Cooling Cabinet / Tunnel",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Cooling Cabinet / Tunnel",
    "model": "TP-318-CHOCOLAT",
    "tagline": "The primary purpose of a Cooling Cabinet / Tunnel is to reduce product temperature and solidify products under controlled conditions. It improves product quality, shape retention, surface finish, and production consistency while enabling continuous processing.",
    "description": "A Cooling Cabinet / Tunnel is an industrial cooling system designed to rapidly and uniformly cool food and confectionery products after processing, molding, depositing, baking, coating, or packaging. It provides controlled temperature and airflow to achieve consistent product cooling and solidification. The system can be supplied as a compact cooling cabinet or as a continuous cooling tunnel according to production requirements.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Small Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chocolate Bars",
      "Chocolate Tablets",
      "Chocolate Blocks",
      "Chocolate Coins",
      "Chocolate Bites",
      "Chocolate Pralines",
      "Chocolate Bonbons",
      "Chocolate Truffles"
    ],
    "applications": [
      "Product Cooling",
      "Solidification"
    ],
    "imageUrl": "http://api.technopac.net/files/1787807804019.png",
    "images": [
      "http://api.technopac.net/files/1787807804019.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-317",
    "name": "Chocolate Molding / Depositing Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Chocolate Molding / Depositing Machine",
    "model": "TP-317-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Molding / Depositing Machine is to automate the accurate depositing and molding of chocolate products. It improves production speed, portion consistency, product appearance, and hygiene while reducing manual handling and chocolate wastage.",
    "description": "A Chocolate Molding / Depositing Machine is a precision confectionery machine designed to deposit accurately measured quantities of tempered chocolate into molds, trays, or other forming cavities. It provides consistent portioning, controlled deposition, and uniform product shape for efficient chocolate production. The machine can be integrated with chocolate tempering, cooling, demolding, and packaging systems.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Small Chocolate Moulds",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Heavy-Duty Fabricated Frame",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chocolate Bars",
      "Chocolate Tablets",
      "Chocolate Blocks",
      "Chocolate Coins",
      "Chocolate Bites",
      "Chocolate Pralines",
      "Chocolate Bonbons",
      "Chocolate Truffles"
    ],
    "applications": [
      "Chocolate Depositing",
      "Molding"
    ],
    "imageUrl": "http://api.technopac.net/files/1787806450503.png",
    "images": [
      "http://api.technopac.net/files/1787806450503.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-316",
    "name": "Chocolate Tempering Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Chocolate Holding Tank",
    "model": "TP-316-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Tempering Machine is to produce properly tempered chocolate with stable crystal structure. It improves the finished chocolate's appearance, texture, hardness, shelf stability, and resistance to fat bloom.",
    "description": "A Chocolate Tempering Machine is a specialized chocolate-processing machine designed to heat, cool, and reheat chocolate through a controlled temperature cycle to develop stable cocoa butter crystals. Proper tempering gives chocolate a smooth texture, glossy appearance, good snap, and improved resistance to melting. It is widely used for chocolate molding, coating, enrobing, and confectionery production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "5 – 10 kg",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Food Grade Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Digital Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Milk Chocolate",
      "Dark Chocolate",
      "White Chocolate",
      "Compound Chocolate",
      "Chocolate Bars",
      "Chocolate Coatings",
      "Chocolate Moulds",
      "Pralines"
    ],
    "applications": [
      "Chocolate Melting",
      "Tempering",
      "Temperature Maintenance"
    ],
    "imageUrl": "http://api.technopac.net/files/1787743064482.png",
    "images": [
      "http://api.technopac.net/files/1787743064482.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-315",
    "name": "Chocolate Holding Tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Chocolate Holding Tank",
    "model": "TP-315-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Holding Tank is to maintain melted chocolate at the required processing temperature and consistency. It provides continuous and controlled chocolate supply to downstream machines while reducing the need for repeated melting and manual handling.",
    "description": "A Chocolate Holding Tank is a temperature-controlled stainless-steel tank designed to store and maintain melted chocolate in a uniform liquid state before further processing. It uses controlled heating and gentle agitation to maintain consistent temperature and prevent chocolate from solidifying or settling. The tank is suitable for chocolate molding, enrobing, filling, coating, and other confectionery operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 – 50 Litres",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Milk Chocolate",
      "Dark Chocolate",
      "White Chocolate",
      "Compound Chocolate",
      "Chocolate Coating",
      "Chocolate Sauce",
      "Chocolate Syrup",
      "Chocolate Ganache"
    ],
    "applications": [
      "Melted Chocolate Holding",
      "Temperature Maintenance"
    ],
    "imageUrl": "http://api.technopac.net/files/1787741691561.png",
    "images": [
      "http://api.technopac.net/files/1787741691561.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-314",
    "name": "Chocolate Conche",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Chocolate Conche",
    "model": "TP-314-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Conche is to develop the desired smooth texture, rich flavor, and aroma of chocolate. It also helps reduce residual moisture and unwanted volatile compounds while producing a more uniform and refined chocolate mass.",
    "description": "A Chocolate Conche is a specialized chocolate-processing machine used to improve the texture, flavor, aroma, and smoothness of chocolate after refining. It continuously agitates and aerates the chocolate mass while applying controlled heat, helping remove unwanted moisture and volatile flavors. The machine is suitable for processing milk, dark, white, and compound chocolate.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 – 50 kg/batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Food Grade Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Milk Chocolate",
      "Dark Chocolate",
      "White Chocolate",
      "Compound Chocolate",
      "Chocolate Mass",
      "Chocolate Coating",
      "Chocolate Paste",
      "Chocolate Cream"
    ],
    "applications": [
      "Chocolate Mass Conching"
    ],
    "imageUrl": "http://api.technopac.net/files/1787741516753.png",
    "images": [
      "http://api.technopac.net/files/1787741516753.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-313",
    "name": "Chocolate Refiner",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Chocolate Refiner",
    "model": "TP-313-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Refiner is to produce a smooth, fine, and uniform chocolate mass by reducing coarse ingredient particles. It improves chocolate texture and consistency and prepares the chocolate for subsequent processing such as conching, tempering, molding, or enrobing.",
    "description": "A Chocolate Refiner is a confectionery processing machine designed to reduce the particle size of cocoa, sugar, milk solids, and other chocolate ingredients to produce a smooth and fine chocolate mass. It uses controlled grinding and refining action to achieve the desired particle size, texture, and mouthfeel. The machine is suitable for chocolate manufacturers, confectionery producers, and bakery industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 – 50 kg/batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chocolate Refining System",
      "Fine Particle Size Reduction",
      "Smooth Chocolate Texture",
      "Continuous Refining",
      "Efficient Mixing",
      "Homogeneous Chocolate Mass",
      "Adjustable Refining Time",
      "Temperature Control"
    ],
    "applications": [
      "Milk Chocolate",
      "Dark Chocolate",
      "White Chocolate",
      "Compound Chocolate",
      "Couverture Chocolate",
      "Cocoa Mass"
    ],
    "imageUrl": "http://api.technopac.net/files/1787655301055.png",
    "images": [
      "http://api.technopac.net/files/1787655301055.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-312",
    "name": "Chocolate Melting Tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Chocolate Melting Tank",
    "model": "TP-312-CHOCOLAT",
    "tagline": "The primary purpose of a Chocolate Melting Tank is to safely melt solid chocolate and maintain it in a uniform liquid state for continuous production. It helps maintain consistent temperature, reduces manual handling, prevents localized overheating, and improves chocolate processing efficiency.",
    "description": "Description\r\n\r\nA Chocolate Melting Tank is a temperature-controlled processing vessel designed to melt and maintain chocolate at a consistent temperature before further processing, filling, coating, or molding. The tank uses controlled heating and gentle agitation to achieve uniform melting while preventing overheating and burning. It is suitable for chocolate manufacturers, bakeries, confectionery producers, and food processing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 – 50 Litres",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Control System",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Milk Chocolate",
      "Dark Chocolate",
      "White Chocolate",
      "Compound Chocolate",
      "Chocolate Coating",
      "Chocolate Sauce",
      "Chocolate Syrup",
      "Chocolate Ganache"
    ],
    "applications": [
      "Chocolate Melting",
      "Temperature Maintenance"
    ],
    "imageUrl": "http://api.technopac.net/files/1787653130407.png",
    "images": [
      "http://api.technopac.net/files/1787653130407.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-311",
    "name": "Heavy Duty Twin Shaft Paper, File & Carton Shredding Machine",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "Heavy Duty Twin Shaft Paper, File & Carton Shredding Machine",
    "model": "TP-311-HEAVY-DU",
    "tagline": "Used for heavy-duty shredding and volume reduction of paper, files, documents, cardboard, cartons, and packaging waste to facilitate recycling, disposal, transportation, and waste management.",
    "description": "A Heavy Duty Twin Shaft Paper, File & Carton Shredding Machine is an industrial shredding system designed for efficient size reduction of paper waste, files, cardboard, cartons, documents, and other fibrous materials. It is equipped with two counter-rotating shafts fitted with hardened cutting blades that pull, tear, and shred the material into smaller pieces. The heavy-duty construction makes it suitable for continuous operation in recycling plants, waste management facilities, packaging industries, and document destruction applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 1,500 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "Heavy-Duty Mild Steel",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Heavy-Duty Twin Shaft Shredding System",
      "Dual Counter-Rotating Shafts",
      "High-Torque Gearbox",
      "Heavy-Duty Shredding Blades",
      "Hardened Alloy Steel Cutters",
      "Automatic Reverse on Overload",
      "Overload Protection",
      "PLC Control"
    ],
    "applications": [
      "Recycling",
      "Waste Management",
      "Packaging",
      "Document Destruction"
    ],
    "imageUrl": "http://api.technopac.net/files/1786947240064.png",
    "images": [
      "http://api.technopac.net/files/1786947240064.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-310",
    "name": "Automatic Ghee Filling Machine (6 Head )",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Automatic Ghee Filling Machine (6 Head )",
    "model": "TP-310-AUTOMATI",
    "tagline": "Used for accurate and high-speed filling of ghee into containers while maintaining consistent fill quantity, minimizing spillage, reducing manual handling, and improving overall production efficiency.",
    "description": "An Automatic Ghee Filling Machine (6 Head) is a high-speed liquid and semi-viscous product filling system designed for accurately filling ghee into bottles, jars, tins, and other containers. Equipped with six filling heads, the machine can fill six containers simultaneously, providing consistent filling accuracy, hygienic operation, reduced product wastage, and high production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 – 180 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Cow Ghee",
      "Buffalo Ghee",
      "Clarified Butter",
      "Dairy Fat Products",
      "Cooking Ghee",
      "Flavoured Ghee",
      "Ayurvedic/Herbal Ghee",
      "Similar Viscous Dairy Products"
    ],
    "applications": [
      "Dairy",
      "Food Processing",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1786689800410.png",
    "images": [
      "http://api.technopac.net/files/1786689800410.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-309",
    "name": "Continuous Band Sealer – Vertical (CBS H 910 EHS)",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous Band Sealer (Vertical - CBS H 910 EHS)",
    "model": "CBS H 910 EHS",
    "tagline": "The primary purpose of the CBS H 910 EHS is to automatically seal filled bags and pouches continuously while maintaining consistent sealing quality. Its vertical configuration helps prevent liquid or loose products from reaching the sealing area during operation.",
    "description": "A Continuous Band Sealer (Vertical – CBS H 910 EHS) is a continuous heat-sealing machine designed to seal pre-filled pouches and bags in a vertical orientation. It is particularly suitable for liquid, semi-liquid, powder, and granular products where the bag needs to remain upright during sealing. The machine provides continuous and consistent sealing for high-volume packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 20 Packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Temperature Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Spice Powder",
      "Flour",
      "Rice",
      "Pulses",
      "Sugar",
      "Salt",
      "Snacks",
      "Namkeen"
    ],
    "applications": [
      "Liquid Products",
      "Juice",
      "Oil",
      "Ghee",
      "Honey",
      "Pickle"
    ],
    "imageUrl": "http://api.technopac.net/files/1788327503578.png",
    "images": [
      "http://api.technopac.net/files/1788327503578.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-308",
    "name": "Continuous Band Sealer (Horizontal -CBS H 910)",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous Band Sealer (Horizontal -CBS H 910)",
    "model": "CBS H 910",
    "tagline": "The primary purpose of the Continuous Band Sealer is to provide fast, consistent, and reliable sealing of filled pouches and bags. It improves packaging efficiency, reduces manual sealing work, protects products from moisture and contamination, and is suitable for continuous production.",
    "description": "A Continuous Band Sealer (Horizontal – CBS H 910) is a continuous packaging machine designed to seal pre-filled thermoplastic bags and pouches. It uses a moving conveyor and heated sealing belts to create a consistent, airtight seal. The horizontal configuration is suitable for products that can be conveyed and positioned horizontally, including powders, granules, snacks, grains, and various food and non-food products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 20 Packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Temperature Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Spice Powder",
      "Flour",
      "Rice",
      "Pulses",
      "Sugar",
      "Salt",
      "Snacks",
      "Namkeen"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788326888739.png",
    "images": [
      "http://api.technopac.net/files/1788326888739.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-307",
    "name": "Horizontal Flow Wrapping Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Horizontal Flow Wrapping Machine",
    "model": "TP-307-HORIZONT",
    "tagline": "The primary purpose of a Horizontal Flow Wrapping Machine is to provide fast, hygienic, and attractive individual product packaging. It reduces manual packing, improves production efficiency, protects products from dust and moisture, and provides consistent sealed packages.",
    "description": "A Horizontal Flow Wrapping Machine is an automatic packaging machine designed to continuously wrap individual products in a flexible film and create sealed packages. The machine uses a horizontal feeding system and performs film forming, product wrapping, longitudinal sealing, end sealing, and cutting in a continuous operation. It is suitable for food, bakery, confectionery, pharmaceutical, and general consumer products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 60 Packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "Stainless Steel / Heavy-Duty Fabricated Frame",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Biscuits",
      "Cookies",
      "Rusk",
      "Bread",
      "Buns",
      "Cakes",
      "Muffins",
      "Chocolates"
    ],
    "applications": [
      "Biscuits",
      "Cookies",
      "Rusk",
      "Bread",
      "Cakes",
      "Buns"
    ],
    "imageUrl": "http://api.technopac.net/files/1788517943500.jpg",
    "images": [
      "http://api.technopac.net/files/1788517943500.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-306",
    "name": "Augur Form Filling Sealing Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Augur Form Filling Sealing Machine",
    "model": "TP-306-AUGUR-FO",
    "tagline": "The primary purpose of an Auger FFS Machine is to automate the packaging of powdered products with consistent weight, hygienic handling, reduced product wastage, and high production efficiency. It is especially suitable for fine and free-flowing or semi-free-flowing powders.",
    "description": "An Auger Form Fill Seal (FFS) Machine is an automatic powder packaging machine designed to accurately measure, fill, and seal powdered products into flexible pouches. The auger dosing system provides controlled and consistent filling, while the FFS mechanism forms the pouch from a continuous roll of packaging film, fills the measured powder, seals the pouch, and cuts it automatically.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 40 Packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Spice Powder",
      "Chilli Powder",
      "Turmeric Powder",
      "Coriander Powder",
      "Cumin Powder",
      "Garam Masala",
      "Sambar Powder",
      "Rasam Powder"
    ],
    "applications": [
      "Spice Powders",
      "Turmeric Powder",
      "Chilli Powder",
      "Coriander Powder",
      "Garam Masala",
      "Curry Powder"
    ],
    "imageUrl": "http://api.technopac.net/files/1788242879861.jpg",
    "images": [
      "http://api.technopac.net/files/1788242879861.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-305",
    "name": "CPVC UPVC Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "CPVC UPVC Packing Machine",
    "model": "TP-305-CPVC-UPV",
    "tagline": "The primary purpose of a CPVC / UPVC Packing Machine is to automate the packing of plastic pipes and fittings while ensuring consistent quantity, secure packaging, reduced manual handling, and improved production efficiency. It helps protect products from dust, scratches, and damage during storage and transportation.",
    "description": "A CPVC / UPVC Packing Machine is an automated packaging system designed for packing CPVC and UPVC pipes, fittings, and related plastic plumbing products into pouches, bags, bundles, or other suitable packaging formats. The machine can be customized for product counting, grouping, bag forming, sealing, labeling, and discharge according to the product size and packing requirement.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Pipes/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "CPVC Pipes",
      "UPVC Pipes",
      "PVC Pipes",
      "Plumbing Pipes",
      "Water Supply Pipes",
      "Drainage Pipes",
      "Electrical Conduit Pipes",
      "Pressure Pipes"
    ],
    "applications": [
      "Pipes",
      "Fittings",
      "Plastic Plumbing Products"
    ],
    "imageUrl": "http://api.technopac.net/files/1788326532713.png",
    "images": [
      "http://api.technopac.net/files/1788326532713.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-304",
    "name": "Banana Slicer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Banana Slicer",
    "model": "TP-304-BANANA-S",
    "tagline": "The primary purpose of a Banana Slicer is to automate banana cutting and produce uniform slices for further processing. It reduces labor, improves production efficiency, maintains consistent slice thickness, and minimizes product handling.",
    "description": "A Banana Slicer Machine is a food-processing machine designed to automatically slice peeled bananas into uniform pieces of consistent thickness. It helps improve slicing speed, product consistency, and hygiene while reducing manual cutting operations. The machine can be configured for different slice thicknesses according to the final product requirement.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 250 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Banana Chips",
      "Raw Banana Chips",
      "Plantain Chips",
      "Fried Banana Chips",
      "Dried Banana Slices",
      "Dehydrated Banana Slices",
      "Banana Wafers",
      "Banana Snack Slices"
    ],
    "applications": [
      "Banana Chips",
      "Fried Banana Chips",
      "Dried Banana Slices",
      "Dehydrated Banana",
      "Banana Powder Production",
      "Banana Snacks"
    ],
    "imageUrl": "http://api.technopac.net/files/1788518804066.jpg",
    "images": [
      "http://api.technopac.net/files/1788518804066.jpg",
      "http://api.technopac.net/files/1788518804067.jpg",
      "http://api.technopac.net/files/1788518804068.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-303",
    "name": "Automation for Lid pressing and  Labelling",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Automation for Lid pressing and  Labelling",
    "model": "TP-303-AUTOMATI",
    "tagline": "The primary purpose of this automation system is to eliminate manual lid pressing and labeling operations while improving production speed, consistency, and packaging quality. It ensures that lids are properly seated and labels are applied at the correct position on every container.",
    "description": "An Automation for Lid Pressing and Labelling System is an integrated packaging automation solution designed to automatically press or secure lids onto containers and apply labels accurately. The system combines lid pressing, product conveying, container positioning, and labeling operations into a continuous process. It can be customized for bottles, jars, cups, tubs, containers, and other packaged products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Containers/hr",
    "speed": "Up to 30–100 Containers/min (Model Dependent)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pickle Jars",
      "Jam Jars",
      "Sauce Bottles",
      "Honey Containers",
      "Ghee Containers",
      "Oil Bottles",
      "Spice Containers",
      "Food Containers"
    ],
    "applications": [
      "Lid Pressing + Label Application"
    ],
    "imageUrl": "http://api.technopac.net/files/1788516520499.jpg",
    "images": [
      "http://api.technopac.net/files/1788516520499.jpg",
      "http://api.technopac.net/files/1788516520501.jpg",
      "http://api.technopac.net/files/1788516520502.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-302",
    "name": "Oil extractor",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Oil extractor",
    "model": "TP-302-OIL-EXTR",
    "tagline": "The primary purpose of an Oil Extractor is to efficiently recover oil from oilseeds and nuts with minimal manual effort. It improves extraction efficiency, reduces processing time, and provides a continuous method for producing filtered or unfiltered oil according to the processing setup.",
    "description": "An Oil Extractor Machine is a mechanical oil-processing machine designed to extract edible or industrial oils from oil-bearing seeds, nuts, and other raw materials. It uses controlled mechanical pressure to separate oil from the prepared material while producing an oil cake or press cake as a by-product. The machine can be used for small-scale, commercial, and industrial oil extraction applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "5 – 10 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Groundnut Oil",
      "Peanut Oil",
      "Sesame Oil",
      "Coconut Oil",
      "Sunflower Oil",
      "Mustard Oil",
      "Flaxseed Oil",
      "Safflower Oil"
    ],
    "applications": [
      "Groundnut",
      "Peanut",
      "Sunflower Seeds",
      "Sesame Seeds",
      "Mustard Seeds",
      "Soybean"
    ],
    "imageUrl": "http://api.technopac.net/files/1788167233725.png",
    "images": [
      "http://api.technopac.net/files/1788167233725.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-301",
    "name": "Inclined conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Inclined conveyor",
    "model": "TP-301-INCLINED",
    "tagline": "The primary purpose of an Inclined Conveyor is to efficiently move products vertically or at an inclined angle, reducing manual handling and connecting different machines or production levels. It improves material flow, saves floor space, and supports continuous production.",
    "description": "An Inclined Conveyor is a material handling system designed to transport products continuously from a lower level to a higher level or between different stages of a production and packaging line. It is commonly used for lifting and transferring food products, granules, powders, boxes, pouches, and other materials while maintaining a controlled product flow.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "VFD / PLC Integration",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice",
      "Pulses",
      "Sugar",
      "Grains",
      "Spices",
      "Flour",
      "Snacks",
      "Namkeen"
    ],
    "applications": [
      "Product Elevation",
      "Material Transfer"
    ],
    "imageUrl": "http://api.technopac.net/files/1788423695502.png",
    "images": [
      "http://api.technopac.net/files/1788423695502.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-300",
    "name": "Hydraulic press",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Hydraulic press",
    "model": "TP-300-HYDRAULI",
    "tagline": "The primary purpose of a Hydraulic Press is to apply controlled high pressure to materials for forming, compression, molding, and assembly operations. It provides uniform pressing force, high accuracy, and repeatable production while reducing manual effort.",
    "description": "A Hydraulic Press is an industrial machine that uses hydraulic pressure to generate high compressive force for pressing, forming, molding, compacting, bending, or shaping materials. It consists of a hydraulic power unit, cylinder, piston, press frame, and control system. The machine can be customized according to the required pressing force, stroke, working area, and application.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Hydraulic Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Brown Sugar Cubes",
      "Sugar Blocks",
      "Coconut Products",
      "Coir Products",
      "Briquettes",
      "Biomass Blocks"
    ],
    "imageUrl": "http://api.technopac.net/files/1788429695508.png",
    "images": [
      "http://api.technopac.net/files/1788429695508.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-299",
    "name": "Chapati packing machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Chapati packing machine",
    "model": "TP-299-CHAPATI-",
    "tagline": "The primary purpose of a Chapati Packing Machine is to automate the hygienic packing of chapatis and rotis. It helps maintain consistent pack quantities, improve production speed, reduce labor requirements, minimize product contamination, and provide attractive, sealed packaging suitable for retail and commercial distribution.",
    "description": "A Chapati Packing Machine is an automatic packaging machine designed to pack freshly prepared or pre-cooked chapatis, rotis, and similar flatbread products into hygienic pouches. The machine can automatically feed, count, stack, wrap, seal, and discharge chapatis, providing consistent pack sizes and reducing manual handling.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chapati",
      "Roti",
      "Wheat Chapati",
      "Multigrain Chapati",
      "Plain Roti",
      "Soft Chapati",
      "Whole Wheat Roti",
      "Frozen Chapati"
    ],
    "applications": [
      "Chapati",
      "Roti",
      "Phulka",
      "Paratha",
      "Multigrain Chapati",
      "Wheat Chapati"
    ],
    "imageUrl": "http://api.technopac.net/files/1788326405825.png",
    "images": [
      "http://api.technopac.net/files/1788326405825.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-298",
    "name": "Ball cutting machine   Pneumatic",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Ball cutting machine   Pneumatic",
    "model": "TP-298-BALL-CUT",
    "tagline": "The primary purpose of a Pneumatic Ball Cutting Machine is to automate the cutting and portioning of spherical or rounded products. It helps achieve uniform product sizes, improve production speed, reduce labor requirements, and maintain consistent product quality.",
    "description": "A Pneumatic Ball Cutting Machine is an automated cutting machine designed to accurately cut or portion ball-shaped or spherical food products using a pneumatic cutting mechanism. It provides consistent cutting size, shape, and portion control while reducing manual handling. The machine can be customized according to the product size, cutting pattern, and production requirements.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Pieces/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Coconut Balls",
      "Laddu Balls",
      "Besan Laddu",
      "Rava Laddu",
      "Peanut Balls",
      "Sesame Balls",
      "Energy Balls",
      "Protein Balls"
    ],
    "applications": [
      "Dough Balls",
      "Chocolate Balls",
      "Sweet Balls",
      "Laddu-Type Products",
      "Modak-Type Products",
      "Cheese Balls"
    ],
    "imageUrl": "http://api.technopac.net/files/1788519199317.jpg",
    "images": [
      "http://api.technopac.net/files/1788519199317.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-297",
    "name": "Rice washer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Rice washer",
    "model": "TP-297-RICE-WAS",
    "tagline": "The primary purpose of a Rice Washer is to clean rice before further processing, cooking, or packaging. It reduces manual washing, improves hygiene, provides consistent cleaning quality, and prepares rice for subsequent processing operations.",
    "description": "A Rice Washer Machine is a food-processing machine designed to automatically wash and clean rice by removing dust, dirt, bran residues, loose impurities, and other surface contaminants. It provides efficient and hygienic rice washing with controlled water usage and is suitable for rice processing plants, food industries, and commercial kitchens.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 kg – 1 Ton/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Washed Rice",
      "Cleaned Rice",
      "Basmati Rice",
      "White Rice",
      "Brown Rice",
      "Parboiled Rice",
      "Raw Rice",
      "Sona Masuri Rice"
    ],
    "applications": [
      "Raw Rice",
      "White Rice",
      "Brown Rice",
      "Parboiled Rice",
      "Basmati Rice",
      "Sona Masuri Rice"
    ],
    "imageUrl": "http://api.technopac.net/files/1788166892368.png",
    "images": [
      "http://api.technopac.net/files/1788166892368.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-296",
    "name": "COIR AND HUSK MIXING MACHINE",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "COIR AND HUSK MIXING MACHINE",
    "model": "TP-296-COIR-AND",
    "tagline": "The primary purpose of the Coir and Husk Mixing Machine is to achieve uniform blending of coir and coconut husk materials. It improves mixing consistency, reduces manual handling, increases production capacity, and prepares the material for applications such as coir products, growing media, briquettes, composting, and agricultural products.",
    "description": "A Coir and Husk Mixing Machine is an industrial mixing machine designed to uniformly blend coir fiber, coconut husk, coir pith, and other compatible materials to produce a consistent mixture for further processing. The machine provides controlled and homogeneous mixing while reducing manual labor and processing time.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 250 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Cocopeat Mixture",
      "Coir & Husk Mixture",
      "Cocopeat Blocks",
      "Coir Potting Mix",
      "Nursery Growing Media",
      "Horticulture Growing Media",
      "Soil Conditioner",
      "Organic Potting Mix"
    ],
    "applications": [
      "Coir",
      "Coconut Husk",
      "Coir Pith",
      "Related Materials"
    ],
    "imageUrl": "http://api.technopac.net/files/1788166745063.png",
    "images": [
      "http://api.technopac.net/files/1788166745063.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-295",
    "name": "Garlic peeler",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Garlic peeler",
    "model": "TP-295-GARLIC-P",
    "tagline": "The primary purpose of a Garlic Peeler is to automate garlic peeling, reduce manual labor, improve processing speed, and provide clean and uniformly peeled garlic cloves for further processing, packaging, or food production.",
    "description": "A Garlic Peeler Machine is a food processing machine designed to automatically remove the outer skin or peel from garlic cloves. It uses controlled airflow, mechanical separation, or a combination of peeling methods to separate the garlic skin from the cloves while minimizing damage. The machine is suitable for commercial garlic processing and food production operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 g – 50 g",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Mango Juice",
      "Mango Pulp Juice",
      "Guava Juice",
      "Guava Pulp Juice",
      "Orange Juice",
      "Orange Pulp Juice",
      "Pineapple Juice",
      "Pineapple Pulp Juice"
    ],
    "applications": [
      "Peeled Garlic Cloves",
      "Garlic Paste",
      "Garlic Powder",
      "Garlic Flakes",
      "Garlic Granules",
      "Garlic Slices"
    ],
    "imageUrl": "http://api.technopac.net/files/1788166476666.png",
    "images": [
      "http://api.technopac.net/files/1788166476666.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-294",
    "name": "Two head filling machine for pulpy  juice with capping machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Two head filling machine for pulpy  juice with capping machine",
    "model": "TP-294-TWO-HEAD",
    "tagline": "The primary purpose of this machine is to automate the filling and capping of pulpy juice bottles with consistent fill volume, hygienic product handling, and improved production efficiency. It reduces manual labor, minimizes product wastage, and provides secure bottle closure.",
    "description": "A Two Head Filling Machine for Pulpy Juice with Capping Machine is an automatic liquid filling and capping system designed for accurately filling pulpy and particulate-containing beverages into bottles. The two filling heads enable simultaneous filling of two bottles, while the integrated capping system automatically places and tightens caps. The machine is suitable for fruit juices and other beverages containing pulp or small suspended particles.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Bottles/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Mango Juice",
      "Mango Pulp Juice",
      "Guava Juice",
      "Guava Pulp Juice",
      "Orange Juice",
      "Orange Pulp Juice",
      "Pineapple Juice",
      "Pineapple Pulp Juice"
    ],
    "applications": [
      "Mango Juice",
      "Orange Juice",
      "Guava Juice",
      "Pineapple Juice",
      "Mixed Fruit Juice",
      "Litchi Juice"
    ],
    "imageUrl": "http://api.technopac.net/files/1788242784692.jpg",
    "images": [
      "http://api.technopac.net/files/1788242784692.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-293",
    "name": "Carrot powder filling machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Carrot powder filling machine",
    "model": "TP-293-CARROT-P",
    "tagline": "The primary purpose of a Carrot Powder Filling Machine is to automate the accurate filling of carrot powder into packages. It helps maintain consistent fill weight, reduce product wastage, minimize manual labor, and improve packaging hygiene and production efficiency.",
    "description": "A Carrot Powder Filling Machine is an automatic powder filling system designed to accurately dispense carrot powder into pouches, bottles, jars, containers, or other suitable packaging formats. The machine is designed to handle fine and lightweight food powders with controlled feeding, accurate dosing, and hygienic product contact surfaces.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Digital Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Carrot Powder",
      "Carrot Juice Powder",
      "Carrot Extract Powder",
      "Dehydrated Carrot Powder",
      "Organic Carrot Powder",
      "Carrot Supplement Powder",
      "Carrot Nutritional Powder",
      "Carrot Drink Mix"
    ],
    "applications": [
      "Carrot Powder",
      "Dehydrated Carrot Powder",
      "Carrot Vegetable Powder",
      "Carrot Juice Powder",
      "Carrot Extract Powder",
      "Carrot Nutraceutical Powder"
    ],
    "imageUrl": "http://api.technopac.net/files/1788242644285.jpg",
    "images": [
      "http://api.technopac.net/files/1788242644285.jpg",
      "http://api.technopac.net/files/1788242644288.jpg",
      "http://api.technopac.net/files/1788242644289.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-292",
    "name": "Multihead weigher with vertical  form fill sealing machine for sugar and Dhal items  (NF)",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Multihead weigher with vertical  form fill sealing machine for sugar and Dhal items  (NF)",
    "model": "TP-292-MULTIHEA",
    "tagline": "The primary purpose of this system is to provide accurate, high-speed, and hygienic weighing and packing of sugar, dal, pulses, and similar granular products. It reduces manual labor, minimizes product wastage, maintains consistent pack weights, and improves overall packaging productivity.",
    "description": "A Multihead Weigher with Vertical Form Fill Sealing (VFFS) Machine is an automatic weighing and packaging system designed for high-speed packing of sugar, dal, pulses, and other free-flowing granular products. The multihead weigher accurately measures the required quantity, while the VFFS machine forms the packaging film into a pouch, fills the product, seals the pouch, and cuts it automatically.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 40 Packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Sugar",
      "Brown Sugar",
      "Granulated Sugar",
      "Toor Dal",
      "Moong Dal",
      "Urad Dal",
      "Chana Dal",
      "Masoor Dal"
    ],
    "applications": [
      "Sugar",
      "Dal",
      "Pulses",
      "Granular Products"
    ],
    "imageUrl": "http://api.technopac.net/files/1788242251703.png",
    "images": [
      "http://api.technopac.net/files/1788242251703.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-291",
    "name": "Honey pouch packing machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Honey pouch packing machine",
    "model": "TP-291-HONEY-PO",
    "tagline": "The primary purpose of a Honey Pouch Packing Machine is to automate the filling and sealing of honey into hygienic, leak-proof pouches with consistent quantity and attractive packaging. It reduces manual labor, minimizes product wastage, and improves production efficiency.",
    "description": "A Honey Pouch Packing Machine is an automatic liquid and viscous-product packaging machine designed to accurately fill and seal honey into flexible pouches. The machine performs pouch forming, honey filling, heat sealing, cutting, and pouch discharge in a continuous operation. It is suitable for honey processors, food manufacturers, FMCG companies, and small to large-scale packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 60 Pouches/min",
    "speed": "Up to 30–80 Pouches/min (Pack Size Dependent)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pure Honey",
      "Natural Honey",
      "Organic Honey",
      "Raw Honey",
      "Wild Honey",
      "Forest Honey",
      "Floral Honey",
      "Multifloral Honey"
    ],
    "applications": [
      "Natural Honey",
      "Organic Honey",
      "Forest Honey",
      "Flavoured Honey",
      "Herbal Honey",
      "Manuka-Type Honey"
    ],
    "imageUrl": "http://api.technopac.net/files/1788326290566.png",
    "images": [
      "http://api.technopac.net/files/1788326290566.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-290",
    "name": "Stitching machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Stitching machine",
    "model": "TP-290-STITCHIN",
    "tagline": "The primary purpose of a Stitching Machine is to automatically or semi-automatically close filled bags using strong thread stitching. It helps prevent product leakage and contamination, improves packaging security, reduces manual labor, and increases bag-closing efficiency.",
    "description": "A Stitching Machine is an industrial bag-closing machine designed to securely stitch the open mouths of filled bags and sacks. It is commonly used for closing woven polypropylene (PP), jute, paper, and other industrial packaging bags containing powders, granules, grains, seeds, fertilizers, chemicals, and food products. The machine provides fast, consistent, and reliable bag sealing for industrial packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 500 Bags/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel / Foot Switch",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice Bags",
      "Wheat Flour Bags",
      "Maida Bags",
      "Atta Bags",
      "Sugar Bags",
      "Salt Bags",
      "Pulses Bags",
      "Grain Bags"
    ],
    "applications": [
      "Rice Bags",
      "Wheat Bags",
      "Flour Bags",
      "Sugar Bags",
      "Salt Bags",
      "Pulses Bags"
    ],
    "imageUrl": "http://api.technopac.net/files/1788326024818.png",
    "images": [
      "http://api.technopac.net/files/1788326024818.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-289",
    "name": "Dust collector",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Dust collector",
    "model": "TP-289-DUST-COL",
    "tagline": "The primary purpose of a Dust Collector is to collect dust and fine particles generated during processes such as powder handling, mixing, grinding, pulverizing, weighing, filling, and packaging. It improves workplace cleanliness, protects equipment, and supports effective dust-control practices.",
    "description": "A Dust Collector is an industrial air filtration and dust extraction system designed to capture and remove airborne dust, powder particles, and other suspended contaminants generated during manufacturing and processing operations. It helps maintain a cleaner working environment, protect machinery, improve product hygiene, and reduce worker exposure to airborne particles.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Up to 500 m³/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Electrical Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Spice Powder",
      "Flour",
      "Rice Powder",
      "Wheat Flour",
      "Sugar Powder",
      "Icing Sugar",
      "Coffee Powder",
      "Tea Powder"
    ],
    "applications": [
      "Spice Powder Processing",
      "Flour Processing",
      "Rice Flour Processing",
      "Wheat Flour Processing",
      "Sugar Powder Processing",
      "Icing Sugar Packing"
    ],
    "imageUrl": "http://api.technopac.net/files/1788166369284.png",
    "images": [
      "http://api.technopac.net/files/1788166369284.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-288",
    "name": "Linear capping machine with  conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Linear capping machine with  conveyor",
    "model": "TP-288-LINEAR-C",
    "tagline": "The primary purpose of a Linear Capping Machine is to automate bottle and container capping, ensuring consistent closure, reducing manual labor, improving production speed, and maintaining hygienic packaging.",
    "description": "A Linear Capping Machine with Conveyor is an automatic bottle capping system designed to continuously place and tighten caps on bottles and containers. The machine uses a conveyor for product movement and a controlled capping mechanism to ensure consistent cap placement and tightening. It is suitable for integration with filling, sealing, labeling, coding, and packaging lines.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Bottles/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Water Bottles",
      "Juice Bottles",
      "Milk Bottles",
      "Edible Oil Bottles",
      "Ghee Bottles",
      "Sauce Bottles",
      "Jam Bottles",
      "Pickle Bottles"
    ],
    "applications": [
      "Packaged Drinking Water Bottles",
      "Mineral Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Milk Bottles",
      "Flavoured Milk Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788423574130.png",
    "images": [
      "http://api.technopac.net/files/1788423574130.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-287",
    "name": "Bagging machine for   Icing Sugar",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Bagging machine for   Icing Sugar",
    "model": "TP-287-BAGGING-",
    "tagline": "The primary purpose of the Icing Sugar Bagging Machine is to automate the weighing and bagging of icing sugar with consistent pack weight, hygienic handling, reduced product wastage, and improved production efficiency. It minimizes manual labor and provides uniform and professional packaging.",
    "description": "A Bagging Machine for Icing Sugar is an automatic packaging machine designed to accurately weigh, fill, and seal icing sugar into pre-formed bags or suitable packaging bags. The machine is designed to handle fine, lightweight, and free-flowing powder products while minimizing dust generation and product wastage. It is suitable for bakery ingredient manufacturers, food processing units, confectionery industries, and FMCG packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 20 Bags/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Icing Sugar",
      "Powdered Sugar",
      "Confectionery Sugar",
      "Fine Sugar",
      "Bakery Sugar",
      "Sugar Dusting Powder",
      "Cake Decorating Sugar",
      "Donut Dusting Sugar"
    ],
    "applications": [
      "Icing Sugar",
      "Powdered Sugar",
      "Confectionery Sugar",
      "Bakery Sugar",
      "Fine Sugar",
      "Castor Sugar"
    ],
    "imageUrl": "http://api.technopac.net/files/1788429035566.png",
    "images": [
      "http://api.technopac.net/files/1788429035566.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-286",
    "name": "3 Axis control with PLC  & servo drive",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "3 Axis control with PLC  & servo drive",
    "model": "TP-286-3-AXIS-C",
    "tagline": "The primary purpose of a 3 Axis PLC & Servo Drive Control System is to achieve precise and synchronized machine movement across three axes. It improves positioning accuracy, production speed, repeatability, and automation efficiency while reducing manual intervention.",
    "description": "A 3 Axis Control System with PLC & Servo Drive is an industrial automation and motion-control system designed to precisely control the movement of machinery along three independent axes. It combines a PLC (Programmable Logic Controller) with servo drives and servo motors to provide accurate positioning, speed control, synchronized motion, and repeatable operation. It is suitable for automated machinery such as pick-and-place systems, packaging machines, material handling equipment, cutting systems, and custom automation applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Filling Systems",
      "Automatic Packing Machines",
      "Pick and Place Systems",
      "Bottle Handling Systems",
      "Labeling Automation",
      "Capping Automation",
      "Conveyor Automation",
      "Carton Handling Systems"
    ],
    "applications": [
      "Pick and Place Automation",
      "Robotic Handling",
      "Packaging Machines",
      "Cartoning Machines",
      "Pouch Packing Machines",
      "Labeling Machines"
    ],
    "imageUrl": "http://api.technopac.net/files/1788592031481.png",
    "images": [
      "http://api.technopac.net/files/1788592031481.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-285",
    "name": "Single head honey filling  machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Single head honey filling  machine",
    "model": "TP-285-SINGLE-H",
    "tagline": "The primary purpose of a Single Head Honey Filling Machine is to automate the filling of honey into containers with consistent volume and minimum product wastage. It reduces manual labor, improves filling accuracy, and maintains hygienic packaging conditions.",
    "description": "A Single Head Honey Filling Machine is a precision liquid filling machine designed for accurately dispensing honey into bottles, jars, pouches, or other containers. It is suitable for handling honey's high viscosity while maintaining consistent filling quantities and hygienic product handling. The machine is ideal for small and medium-scale honey processing and packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Bottles/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Control Panel / PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pure Honey",
      "Natural Honey",
      "Organic Honey",
      "Raw Honey",
      "Wild Honey",
      "Forest Honey",
      "Floral Honey",
      "Multifloral Honey"
    ],
    "applications": [
      "Honey",
      "Natural Honey",
      "Organic Honey",
      "Flavoured Honey",
      "Herbal Honey",
      "Honey Syrup"
    ],
    "imageUrl": "http://api.technopac.net/files/1788242120596.png",
    "images": [
      "http://api.technopac.net/files/1788242120596.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-284",
    "name": "THENKUZAL MURUKKU MAKING  MACHINE - SMALL",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "THENKUZAL MURUKKU MAKING  MACHINE - SMALL",
    "model": "TP-284-THENKUZA",
    "tagline": "The primary purpose of the Small Thenkuzhal Murukku Making Machine is to automate the shaping and production of Thenkuzhal Murukku. It helps achieve consistent thickness and shape, reduces labor requirements, improves production efficiency, and maintains hygienic food processing conditions.",
    "description": "A Small Thenkuzhal Murukku Making Machine is a compact food processing machine designed to automate the preparation and extrusion of Thenkuzhal Murukku, a traditional South Indian crispy snack. The machine mixes or receives prepared dough and uniformly presses it through a specially designed die to produce consistent murukku shapes and sizes. It reduces manual effort and helps maintain uniform product quality and production output.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 25 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Thenkuzhal Murukku",
      "Rice Murukku",
      "Butter Murukku",
      "Garlic Murukku",
      "Spicy Murukku",
      "Plain Murukku",
      "Masala Murukku",
      "Coconut Murukku"
    ],
    "applications": [
      "Thenkuzhal Murukku",
      "Plain Murukku",
      "Rice Murukku",
      "Butter Murukku",
      "Coconut Murukku",
      "Spicy Murukku"
    ],
    "imageUrl": "http://api.technopac.net/files/1788166257803.png",
    "images": [
      "http://api.technopac.net/files/1788166257803.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-283",
    "name": "FFS chute type for Popcorn and snacks",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "FFS chute type for  Popcorn and snacks",
    "model": "TP-283-FFS-CHUT",
    "tagline": "The primary purpose of an FFS Chute Type Machine is to automatically form, fill, and seal pouches of popcorn and snack products with consistent pack quality, reduced product wastage, hygienic handling, and improved production efficiency.",
    "description": "A FFS Chute Type Packing Machine for Popcorn and Snacks is an automatic Form-Fill-Seal (FFS) packaging system designed for high-speed packing of lightweight and free-flowing snack products. The chute-type filling system allows popcorn, chips, namkeen, fryums, and similar products to flow smoothly into formed pouches before automatic sealing and cutting. It is suitable for food processing, snack manufacturing, and FMCG packaging applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 g – 1000 g (Customizable",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Popcorn",
      "Caramel Popcorn",
      "Cheese Popcorn",
      "Masala Popcorn",
      "Potato Chips",
      "Banana Chips"
    ],
    "imageUrl": "http://api.technopac.net/files/1788325710221.png",
    "images": [
      "http://api.technopac.net/files/1788325710221.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-282",
    "name": "Additional L-Type Slat Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Additional L-Type slat  for Conveyor",
    "model": "TP-282-ADDITION",
    "tagline": "The primary purpose of an Additional L-Type Slat Conveyor is to extend or modify an existing conveyor line and provide smooth product transfer through a 90-degree or L-shaped path. It helps connect different machines, optimize production-floor space, reduce manual handling, and maintain continuous product movement.",
    "description": "An Additional L-Type Slat Conveyor is a customized material handling conveyor designed with an L-shaped configuration to transfer products around corners or between different sections of a production and packaging line. It uses a durable slat-chain conveyor to provide smooth, continuous movement of bottles, containers, cartons, trays, and other packaged products. The L-type design helps optimize available floor space and provides flexible integration with existing machinery.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Products/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "VFD / PLC Integration",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Water Bottles",
      "Juice Bottles",
      "Oil Bottles",
      "Milk Bottles",
      "Ghee Bottles",
      "Shampoo Bottles",
      "Hand Wash Bottles",
      "Sanitizer Bottles"
    ],
    "applications": [
      "Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Milk Bottles",
      "Edible Oil Bottles",
      "Ghee Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788423338387.png",
    "images": [
      "http://api.technopac.net/files/1788423338387.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-281",
    "name": "Printer with additional conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Printer with additional conveyor",
    "model": "TP-281-PRINTER-",
    "tagline": "The primary purpose of a Printer with Additional Conveyor is to automate product coding and marking while maintaining consistent print quality and positioning. It reduces manual coding errors, improves production efficiency, and enables continuous printing on products moving through the packaging line.",
    "description": "A Printer with Additional Conveyor is an integrated coding and printing system designed to automatically print variable information such as batch numbers, manufacturing dates, expiry dates, MRP, barcodes, QR codes, and product identification details onto products or packaging while they are transported on a conveyor. The additional conveyor provides controlled product movement and can be used to connect the printer with existing filling, packing, labeling, or inspection equipment.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Products/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC / 415V AC, 50 Hz",
    "controlSystem": "Digital Printer Controller / PLC Integration",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Food Pouches",
      "Spice Pouches",
      "Rice & Grain Pouches",
      "Flour Pouches",
      "Snack Packets",
      "Biscuit Packs",
      "Beverage Bottles",
      "Water Bottles"
    ],
    "applications": [
      "Carton Boxes",
      "Pouches",
      "Sachets",
      "Bottles",
      "Jars",
      "PET Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788423018253.png",
    "images": [
      "http://api.technopac.net/files/1788423018253.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-280",
    "name": "6 Head Petri dish  Capping automation service",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "6 Head Petri dish  Capping automation service",
    "model": "TP-280-6-HEAD-P",
    "tagline": "The primary purpose of the 6 Head Petri Dish Capping Automation System is to automate the lid placement and capping process after Petri dish filling. It reduces manual handling, improves production efficiency, maintains consistent lid positioning, and helps minimize contamination risks during handling.",
    "description": "A 6 Head Petri Dish Capping Automation System is an automated solution designed to accurately place and secure lids on filled Petri dishes. The system uses six capping heads to perform simultaneous or synchronized lid placement, improving production speed and consistency. It can be integrated with Petri dish filling, cooling, inspection, and packaging lines for continuous operation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "6 Head Capping System",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Nutrient Agar Plates",
      "Blood Agar Plates",
      "MacConkey Agar Plates",
      "Sabouraud Dextrose Agar Plates",
      "Potato Dextrose Agar Plates",
      "Tryptic Soy Agar Plates",
      "Mueller-Hinton Agar Plates",
      "Chocolate Agar Plates"
    ],
    "applications": [
      "Prepared Agar Plates",
      "Nutrient Agar Plates",
      "Blood Agar Plates",
      "MacConkey Agar Plates",
      "Sabouraud Dextrose Agar Plates",
      "Potato Dextrose Agar Plates"
    ],
    "imageUrl": "http://api.technopac.net/files/1788517561515.jpg",
    "images": [
      "http://api.technopac.net/files/1788517561515.jpg",
      "http://api.technopac.net/files/1788517561518.jpg",
      "http://api.technopac.net/files/1788517561519.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-279",
    "name": "10 lane Petri dish filling machine fully automatic",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "10 lane Petri dish filling machine fully  automatic",
    "model": "TP-279-10-LANE-",
    "tagline": "The primary purpose of a 10 Lane Petri Dish Filling Machine is to automate the dispensing of culture media into Petri dishes with consistent volume and high production efficiency. It reduces manual handling, improves filling accuracy, minimizes contamination risks, and provides uniform media preparation.",
    "description": "A 10 Lane Petri Dish Filling Machine is a fully automatic filling and dispensing system designed for accurately filling prepared culture media into Petri dishes across 10 production lanes simultaneously. The machine provides controlled media dispensing, consistent fill volume, and hygienic handling, making it suitable for microbiology laboratories, pharmaceutical industries, biotechnology facilities, research institutions, and diagnostic applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 Lane Filling",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Nutrient Agar Plates",
      "Blood Agar Plates",
      "MacConkey Agar Plates",
      "Sabouraud Dextrose Agar Plates",
      "Potato Dextrose Agar Plates",
      "Tryptic Soy Agar Plates",
      "Mueller-Hinton Agar Plates",
      "Chocolate Agar Plates"
    ],
    "applications": [
      "Nutrient Agar Plates",
      "Blood Agar Plates",
      "MacConkey Agar Plates",
      "Sabouraud Dextrose Agar Plates",
      "Potato Dextrose Agar Plates",
      "Mueller-Hinton Agar Plates"
    ],
    "imageUrl": "http://api.technopac.net/files/1788241991027.png",
    "images": [
      "http://api.technopac.net/files/1788241991027.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-278",
    "name": "Design development for stretch  pens packing automation",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Design development for stretch  pens packing automation",
    "model": "TP-278-DESIGN-D",
    "tagline": "The primary purpose of Stretch Pens Packing Automation is to reduce manual packing operations and create a consistent, high-speed, and reliable packing process. It improves productivity, product counting accuracy, packing consistency, and overall line efficiency while reducing labor requirements.",
    "description": "Stretch Pens Packing Automation – Design & Development is a customized automation solution developed to automate the handling, arranging, counting, and packing of stretch pens or similar elongated products. The system can integrate product feeding, orientation, grouping, counting, matrix formation, and packaging operations into a continuous automated line. It is designed according to the product dimensions, required pack configuration, and production capacity.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Stretch Pens",
      "Ball Pens",
      "Gel Pens",
      "Rollerball Pens",
      "Sketch Pens",
      "Marker Pens",
      "Permanent Markers",
      "Whiteboard Markers"
    ],
    "applications": [
      "Stretch Pens",
      "Ball Pens",
      "Gel Pens",
      "Marker Pens",
      "Sketch Pens",
      "Writing Instruments"
    ],
    "imageUrl": "http://api.technopac.net/files/1788325431952.png",
    "images": [
      "http://api.technopac.net/files/1788325431952.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-277",
    "name": "Loading/Bucker conveyor with hopper and vibro feeder",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Loading/Bucker conveyor with hopper and  vibro feeder",
    "model": "TP-277-LOADINGB",
    "tagline": "The primary purpose of this system is to automatically collect, control, elevate, and feed products into a processing or packaging machine. It ensures continuous material supply, reduces labor requirements, minimizes product damage and spillage, and maintains a consistent feeding rate.",
    "description": "A Loading / Bucket Conveyor with Hopper and Vibro Feeder is an automatic material handling and feeding system designed to continuously transfer and accurately feed bulk products to weighing, filling, or packaging machines. The system combines a loading hopper, vibratory feeder, and bucket conveyor to provide controlled and efficient product movement with minimal manual handling. It is especially suitable for granules, snacks, dry fruits, seeds, pulses, and other free-flowing products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 kg – 1 Ton/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC / Digital Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice",
      "Wheat",
      "Pulses",
      "Sugar",
      "Salt",
      "Spices",
      "Masala",
      "Dry Fruits"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788422879173.png",
    "images": [
      "http://api.technopac.net/files/1788422879173.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-276",
    "name": "Automatic matrix formation  machine and conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Automatic matrix formation  machine and conveyor",
    "model": "TP-276-AUTOMATI",
    "tagline": "The primary purpose of this machine is to automatically form products into a consistent matrix pattern, reducing manual arrangement, improving production speed, maintaining accurate product spacing, and enabling smooth integration with packing, cartoning, case packing, and palletizing systems.",
    "description": "An Automatic Matrix Formation Machine and Conveyor is an automated material handling and arrangement system designed to organize products into a predetermined matrix or row-and-column pattern. The machine uses sensors, guides, and controlled conveyors to collect, align, count, and arrange products into uniform groups before transferring them to the next packaging or processing stage.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Boxes/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Food Cartons",
      "Biscuit Boxes",
      "Cereal Boxes",
      "Tea Boxes",
      "Pharmaceutical Boxes",
      "Cosmetic Boxes",
      "Soap Boxes",
      "Detergent Boxes"
    ],
    "applications": [
      "Biscuits",
      "Cookies",
      "Chocolate Bars",
      "Candy",
      "Confectionery Products",
      "Soap Bars"
    ],
    "imageUrl": "http://api.technopac.net/files/1788422764670.png",
    "images": [
      "http://api.technopac.net/files/1788422764670.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-275",
    "name": "Idiyappam making machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Idiyappam making machine",
    "model": "TP-275-IDIYAPPA",
    "tagline": "Used for automatic and uniform preparation of Idiyappam from rice flour dough, reducing manual effort while maintaining consistent thickness, shape, hygiene, and production output.",
    "description": "An Idiyappam Making Machine is a food processing machine designed to automate the preparation of Idiyappam, also known as string hoppers. The machine processes rice flour dough and forms it into fine, uniform noodle-like strands through a specially designed extrusion or pressing system. It helps maintain consistent product shape, improves hygiene, reduces manual labor, and increases production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 300 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI (for automatic models)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Dough Extrusion System",
      "Rice Flour Dough Processing",
      "Adjustable Extrusion Thickness",
      "Multi-Nozzle/Die System",
      "Stainless Steel SS304 Food Grade Construction",
      "Continuous Operation",
      "Hygienic Design",
      "Easy Cleaning"
    ],
    "applications": [
      "Food Processing",
      "Hotels",
      "Restaurants",
      "Catering",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788166114098.png",
    "images": [
      "http://api.technopac.net/files/1788166114098.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-274",
    "name": "3rd layer packing machine for existing petri dish line",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "3rd layer packing machine  for existing petri dish line",
    "model": "TP-274-3RD-LAYE",
    "tagline": "Used to automatically group, stack, and pack Petri dishes at the third layer of packaging, reducing manual handling and ensuring consistent, hygienic, and efficient secondary packaging.",
    "description": "A 3rd Layer Packing Machine for an Existing Petri Dish Line is an automated secondary packaging system designed to pack the third layer of Petri dishes after the existing production and primary packaging stages. The machine collects and organizes Petri dish stacks or packs, groups them according to the required quantity, and packs them into secondary packaging such as cartons, trays, or outer bags. It is designed for seamless integration with an existing Petri dish production line to improve automation, production speed, and packaging consistency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 Stainless Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "17 Feet Length",
      "SS304 Slat Chain Conveyor",
      "Stainless Steel Frame",
      "Food Grade Construction",
      "Heavy-Duty Gear Motor",
      "Variable Speed Control",
      "VFD Compatible",
      "Adjustable Conveyor Height"
    ],
    "applications": [
      "Laboratory",
      "Pharmaceutical",
      "Medical",
      "Diagnostic Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1786103616741.png",
    "images": [
      "http://api.technopac.net/files/1786103616741.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-273",
    "name": "17 feet SS slatted conveyor made with an  SS frame.",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "17 feet SS slatted conveyor made with an  SS frame.",
    "model": "TP-273-17-FEET-",
    "tagline": "Used for continuously transporting bottles, containers, cans, cartons, and packaged products between different stages of filling, capping, labeling, inspection, and packaging lines while reducing manual material handling.",
    "description": "A 17 Feet SS Slatted Conveyor with Stainless Steel Frame is a durable material handling conveyor designed for continuous transportation of bottles, containers, cartons, jars, cans, and other packaged products. It features a stainless steel slat chain conveyor and robust SS frame construction, making it suitable for hygienic environments and production lines where corrosion resistance and easy cleaning are important.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "VFD / PLC Compatible",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "17 Feet Length",
      "SS304 Slat Chain Conveyor",
      "Stainless Steel Frame",
      "Food Grade Construction",
      "Heavy-Duty Gear Motor",
      "Variable Speed Control",
      "VFD Compatible",
      "Adjustable Conveyor Height"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "FMCG",
      "Packaging Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1786102748488.png",
    "images": [
      "http://api.technopac.net/files/1786102748488.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-272",
    "name": "Oil filling machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Oil filling machine",
    "model": "TP-272-OIL-FILL",
    "tagline": "Used for accurately filling edible oils and other liquid products into containers while maintaining consistent fill quantity, reducing product wastage, minimizing manual handling, and improving production efficiency.",
    "description": "An Oil Filling Machine is an automatic or semi-automatic liquid filling system designed to accurately fill edible oils and other low- to medium-viscosity liquids into bottles, jars, cans, and containers. The machine ensures precise filling, hygienic operation, minimal product wastage, and consistent fill volumes. It is widely used in edible oil, food processing, pharmaceutical, cosmetic, and chemical industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 180 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric/Piston Filling System",
      "Multi-Head Filling Option",
      "Servo Driven Filling",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5–1%)",
      "Adjustable Filling Volume",
      "Anti-Drip Filling Nozzles",
      "No Bottle–No Fill System"
    ],
    "applications": [
      "Edible Oil",
      "Food",
      "Cosmetic",
      "Pharmaceutical",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1786101698937.png",
    "images": [
      "http://api.technopac.net/files/1786101698937.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-271",
    "name": "Paint filling machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Paint filling machine",
    "model": "TP-271-PAINT-FI",
    "tagline": "Used to accurately fill paints and coating products into containers while reducing manual effort, minimizing product spillage, maintaining consistent filling quantities, and improving production efficiency.",
    "description": "A Paint Filling Machine is an automatic or semi-automatic filling system designed to accurately fill paints, coatings, emulsions, and other viscous liquid products into cans, buckets, bottles, and containers. The machine provides precise filling, reduced product wastage, clean operation, and consistent fill levels. It is suitable for water-based, solvent-based, and industrial paints, depending on the machine configuration.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric/Weight-Based Filling System",
      "Pneumatic Piston Filling",
      "High Filling Accuracy (±0.5–1%)",
      "Adjustable Filling Volume",
      "Anti-Drip Filling Nozzles",
      "No Container–No Fill System",
      "Automatic Container Positioning",
      "PLC & HMI Touch Screen Control"
    ],
    "applications": [
      "Paint",
      "Coating",
      "Chemical",
      "Construction Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1786096346094.png",
    "images": [
      "http://api.technopac.net/files/1786096346094.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-270",
    "name": "Inline Vibro Separator Machine",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "Inline Vibro Separator  Machine",
    "model": "TP-270-INLINE-V",
    "tagline": "Used for continuous screening, sieving, and separation of powders and granules to improve product quality, remove foreign particles and lumps, and ensure uniform particle size before further processing or packaging.",
    "description": "An Inline Vibro Separator Machine is a continuous screening and separation system designed to remove unwanted particles, lumps, foreign materials, and oversized or undersized particles from powders and granular products. The machine uses controlled vibration to move the material through a perforated or mesh screening surface, allowing the desired product to pass through while separating unwanted particles. Its inline design allows easy integration with processing, conveying, and packaging lines.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 2,000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / Mild Steel",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital / VFD Control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "nline Vibratory Separation System",
      "Vibratory Motor",
      "Multi-Screen/Single-Screen Configuration",
      "SS304/SS316 Contact Parts",
      "Food Grade Construction",
      "Adjustable Vibration Intensity",
      "Variable Speed Control",
      "Fine & Coarse Particle Separation"
    ],
    "applications": [
      "Food",
      "Pharmaceutical",
      "Chemical",
      "Agriculture",
      "Packaging Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788433268085.png",
    "images": [
      "http://api.technopac.net/files/1788433268085.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-269",
    "name": "8 Head Liquid filling machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "8 Head Liquid filling machine",
    "model": "TP-269-8-HEAD-L",
    "tagline": "Used for accurate and high-speed filling of liquid and semi-viscous products into containers, ensuring consistent fill volume, hygienic operation, reduced spillage, and improved production efficiency.",
    "description": "An 8 Head Liquid Filling Machine is an automatic high-speed filling system designed to accurately fill liquid and semi-viscous products into bottles, jars, cans, and other containers. Equipped with eight filling nozzles, the machine can fill eight containers simultaneously, providing high production output, consistent filling accuracy, and reduced product wastage. It is widely used in food, beverage, pharmaceutical, cosmetic, chemical, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 ml – 5000 ml (Customizable)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "8-Head Volumetric/Piston Filling System",
      "Servo Driven Filling",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5–1%)",
      "Adjustable Filling Volume",
      "Anti-Drip Filling Nozzles",
      "No Bottle–No Fill System",
      "Automatic Bottle Indexing"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Cosmetic",
      "Chemical",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1786094068582.png",
    "images": [
      "http://api.technopac.net/files/1786094068582.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-268",
    "name": "Conveyor with  flameproof motor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Conveyor with  flameproof motor",
    "model": "TP-268-CONVEYOR",
    "tagline": "Used for continuous and safe transportation of products, packages, raw materials, and bulk materials in hazardous or potentially explosive industrial environments while reducing manual material handling.",
    "description": "A Conveyor with Flameproof Motor is an industrial material handling system designed to transport products and bulk materials continuously while operating safely in areas where flammable gases, vapors, or combustible dust may be present. The conveyor is equipped with a flameproof (explosion-protected) motor, making it suitable for hazardous and industrial environments. It can be customized with belt, roller, or mesh conveyor configurations according to the application.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Flameproof/Explosion-Proof Motor",
      "Belt Conveyor System",
      "Heavy-Duty Gearbox",
      "VFD Speed Control",
      "Variable Conveyor Speed",
      "SS/MS/GI Frame",
      "Flameproof Electrical Components",
      "Continuous Material Handling"
    ],
    "applications": [
      "Chemical industries",
      "pharmaceutical industries",
      "paint industries",
      "solvent handling plants",
      "oil and petroleum industries",
      "fertilizer plants"
    ],
    "imageUrl": "http://api.technopac.net/files/1786093183717.png",
    "images": [
      "http://api.technopac.net/files/1786093183717.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-267",
    "name": "Flow wrap machine for rusk packing  2 Row flow wrap",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Flow wrap machine for rusk packing  2 Row flow wrap",
    "model": "TP-267-FLOW-WRA",
    "tagline": "The primary purpose of a 2 Row Flow Wrap Machine is to automate the packaging of rusks and bakery products with high speed, accurate sealing, and hygienic handling. It improves production efficiency, extends product shelf life, reduces manual labor, and minimizes product damage during packaging.",
    "description": "Flow wrap machine for rusk packing \r\n2 Row flow wrap",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 60 Packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rusk",
      "Milk Rusk",
      "Toast Rusk",
      "Elaichi Rusk",
      "Butter Rusk",
      "Whole Wheat Rusk",
      "Garlic Rusk",
      "Multigrain Rusk"
    ],
    "applications": [
      "Rusk",
      "Milk Rusk",
      "Elaichi Rusk",
      "Toast Biscuits",
      "Bread Toast",
      "Cookies"
    ],
    "imageUrl": "http://api.technopac.net/files/1788262893010.png",
    "images": [
      "http://api.technopac.net/files/1788262893010.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-266",
    "name": "Mysorepak making machine with speed controller",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Mysorepak making machine with speed controller",
    "model": "TP-266-MYSOREPA",
    "tagline": "The primary purpose of a Mysorepak Making Machine with Speed Controller is to automate the preparation of Mysorepak and similar traditional sweets by providing controlled mixing, uniform heating, consistent product quality, and increased production efficiency while minimizing labor and product wastage.",
    "description": "A Mysorepak Making Machine with Speed Controller is a specialized food processing machine designed for the efficient preparation and continuous mixing of Mysorepak ingredients. The machine is equipped with a variable speed controller that allows operators to adjust the mixing speed according to the product consistency and recipe requirements. It ensures uniform heating, thorough mixing, consistent texture, and high-quality production while reducing manual effort. The machine is widely used in sweet manufacturing units, confectionery industries, commercial kitchens, and food processing plants.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 – 50 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Mysore Pak",
      "Milk Mysore Pak",
      "Soft Mysore Pak",
      "Ghee Mysore Pak",
      "Besan Burfi",
      "Milk Burfi",
      "Kaju Burfi",
      "Coconut Burfi"
    ],
    "applications": [
      "Mysorepak",
      "Besan Burfi",
      "Milk Burfi",
      "Kaju Katli",
      "Halwa",
      "Soan Papdi Base"
    ],
    "imageUrl": "http://api.technopac.net/files/1788519046555.jpg",
    "images": [
      "http://api.technopac.net/files/1788519046555.jpg",
      "http://api.technopac.net/files/1788519046557.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-265",
    "name": "4 Sides Labelling Machine for Square Bottles (1 Litre)",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "4 sides labelling machine for  square bottle (1lit bottle) with suitable dye",
    "model": "TP-265-4-SIDES-",
    "tagline": "The primary purpose of a 4 Sides Labelling Machine is to automate the application of labels on all four sides of square bottles, ensuring precise label alignment, improved product presentation, brand visibility, regulatory compliance, and increased production efficiency.",
    "description": "A 4 Sides Labelling Machine for Square Bottles (1 Litre) is a fully automatic labeling system designed to apply self-adhesive labels on all four sides of square or rectangular bottles and containers. The machine ensures accurate label positioning on the front, back, left, and right sides, providing a premium product appearance and complete branding coverage. It is widely used in food, beverage, edible oil, pharmaceutical, chemical, cosmetic, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Bottles/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Edible Oil Bottles",
      "Juice Bottles",
      "Syrup Bottles",
      "Vinegar Bottles",
      "Sauce Bottles",
      "Liquid Detergent Bottles",
      "Floor Cleaner Bottles",
      "Toilet Cleaner Bottles"
    ],
    "applications": [
      "Edible Oil Bottles",
      "Cooking Oil Bottles",
      "Sunflower Oil Bottles",
      "Groundnut Oil Bottles",
      "Mustard Oil Bottles",
      "Soybean Oil Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788517345121.jpg",
    "images": [
      "http://api.technopac.net/files/1788517345121.jpg",
      "http://api.technopac.net/files/1788517345123.jpg",
      "http://api.technopac.net/files/1788517345124.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-264",
    "name": "Semi-automatic tube filling  machine for cream",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Semi-automatic tube filling  machine for cream",
    "model": "TP-264-SEMI-AUT",
    "tagline": "Used for accurately filling creams and semi-viscous products into tubes, followed by secure sealing, ensuring hygienic packaging, consistent filling volumes, and professional product presentation.",
    "description": "A Semi-Automatic Tube Filling Machine for Cream is a precision filling machine designed to accurately fill creams, gels, ointments, lotions, and other semi-viscous products into plastic, laminated, or aluminum tubes. The machine offers hygienic operation, consistent filling accuracy, and easy operation with manual tube loading. It is widely used in cosmetic, pharmaceutical, personal care, and food industries for small to medium-scale production",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 30 Tubes/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "Pneumatic Controls / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Semi-Automatic Tube Filling & Sealing Machine",
      "Pneumatic Piston Filling System",
      "High Filling Accuracy (±0.5–1%)",
      "Mechanical Tube Loading",
      "Adjustable Filling Volume",
      "Hot Air Sealing (Plastic/Laminated Tubes)",
      "Tube Crimping (Aluminium Tubes)",
      "Batch Coding Integration"
    ],
    "applications": [
      "Cosmetic",
      "Pharmaceutical",
      "Food",
      "Personal Care Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788241673702.png",
    "images": [
      "http://api.technopac.net/files/1788241673702.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-263",
    "name": "Lemon juice processing machines",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Lemon juice processing machines",
    "model": "TP-263-LEMON-JU",
    "tagline": "The primary purpose of a Lemon Juice Processing Machine is to automate the extraction and processing of lemon juice with high efficiency, improved hygiene, minimal wastage, and consistent product quality. It enables large-scale production of fresh and processed lemon-based beverages.",
    "description": "A Lemon Juice Processing Machine is a complete processing system designed to extract, filter, mix, pasteurize, and prepare fresh lemon juice for packaging. The machine efficiently processes lemons into high-quality juice while maintaining natural flavor, aroma, and nutritional value. It is widely used in beverage industries, fruit processing plants, food manufacturing units, and commercial juice production facilities.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 LPH",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Lemon Juice",
      "Fresh Lemon Juice",
      "Lemon Concentrate",
      "Lemon Squash",
      "Lemon Syrup",
      "Lemon Cordial",
      "Lemon Beverage",
      "Lemon Drink"
    ],
    "applications": [
      "Lemon Juice",
      "Lime Juice",
      "Sweet Lime Juice (Mosambi Juice)",
      "Lemon Concentrate",
      "Lemon Squash",
      "Lemon Syrup"
    ],
    "imageUrl": "http://api.technopac.net/files/1788161658229.png",
    "images": [
      "http://api.technopac.net/files/1788161658229.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-261",
    "name": "Lemon grading machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Lemon grading machine",
    "model": "TP-261-LEMON-GR",
    "tagline": "The primary purpose of a Lemon Grading Machine is to automatically grade lemons into different size and quality categories, ensuring uniform packaging, better market value, faster processing, and compliance with export standards.",
    "description": "A Lemon Grading Machine is an automatic fruit grading system designed to sort lemons based on size, weight, and quality. The machine ensures uniform grading, improves product quality, and reduces manual labor. It is widely used in fruit processing units, packing houses, agricultural farms, export facilities, and food processing industries to prepare lemons for domestic markets and export.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 kg – 1 Ton/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Graded Lemons",
      "Export Quality Lemons",
      "Fresh Market Lemons",
      "Retail Packed Lemons",
      "Juice Grade Lemons",
      "Processing Grade Lemons",
      "Lemon for Pickle Production",
      "Lemon for Juice Manufacturing"
    ],
    "applications": [
      "Lemons",
      "Sweet Lime (Mosambi)",
      "Oranges",
      "Limes",
      "Apples",
      "Pomegranates"
    ],
    "imageUrl": "http://api.technopac.net/files/1788161300653.png",
    "images": [
      "http://api.technopac.net/files/1788161300653.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-260",
    "name": "Automation for Lid pressing and Labelling",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Automation for Lid pressing and Labelling",
    "model": "TP-260-AUTOMATI",
    "tagline": "The primary purpose of an Automation for Lid Pressing and Labelling system is to automate the lid closing and labeling process, reducing manual labor while ensuring secure lid placement, accurate labeling, improved product appearance, and increased production speed.",
    "description": "An Automation for Lid Pressing and Labelling system is an integrated packaging solution designed to automatically press lids onto containers and apply self-adhesive labels in a continuous production line. The system combines lid pressing, container handling, and labeling operations into a single automated process, ensuring consistent sealing, accurate label placement, and high production efficiency. It is widely used in food, dairy, beverage, pharmaceutical, cosmetic, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Containers/hr",
    "speed": "Up to 30–100 Containers/min (Depending on Product & Model)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Milk Bottles",
      "Ghee Bottles",
      "Honey Jars",
      "Jam Jars",
      "Pickle Jars"
    ],
    "applications": [
      "Curd Cups",
      "Yogurt Cups",
      "Ice Cream Cups",
      "Butter Containers",
      "Ghee Containers",
      "Honey Containers"
    ],
    "imageUrl": "http://api.technopac.net/files/1786002057939.png",
    "images": [
      "http://api.technopac.net/files/1786002057939.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-259",
    "name": "Parallel Grib belt Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Parallel Grib belt Conveyor",
    "model": "TP-259-PARALLEL",
    "tagline": "The primary purpose of a Parallel Grip Belt Conveyor is to provide smooth, stable, and controlled transportation of products while maintaining proper alignment. It improves production efficiency, minimizes product damage, and enables seamless integration between different packaging machines.",
    "description": "A Parallel Grip Belt Conveyor is an automated material handling system designed to securely grip, hold, and transport bottles, containers, cartons, pouches, and other products between different stages of a production or packaging line. It uses two parallel side belts that gently grip the product from both sides, ensuring stable movement without damaging the product. It is widely used in food, beverage, pharmaceutical, cosmetic, chemical, and FMCG industries for conveying products during filling, capping, labeling, coding, sealing, and inspection operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Containers/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC / Push Button Control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Edible Oil Bottles",
      "Milk Bottles",
      "Ghee Bottles",
      "Shampoo Bottles",
      "Hand Wash Bottles"
    ],
    "applications": [
      "Packaged Drinking Water Bottles",
      "Mineral Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Milk Bottles",
      "Flavoured Milk Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788422571157.png",
    "images": [
      "http://api.technopac.net/files/1788422571157.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-258",
    "name": "Multihead weigher with vertical  form fill sealing machine pneumatic based (speed  50-60 PPM)",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Multihead weigher with vertical  form fill sealing machine pneumatic based (speed  50-60 PPM)",
    "model": "TP-258-MULTIHEA",
    "tagline": "The primary purpose of the Multihead Weigher with Pneumatic VFFS Machine is to automate the weighing and packaging process with high precision, fast production speed, minimal product giveaway, and superior pouch sealing quality. It increases productivity while maintaining hygienic packaging standards.",
    "description": "A Multihead Weigher with Vertical Form Fill Seal (VFFS) Machine – Pneumatic Based is a fully automatic packaging system designed for high-speed and accurate weighing and pouch packing of granules, snacks, and free-flowing products. The machine combines a 10/14-head multihead weigher with a pneumatically operated VFFS machine, which forms pouches from roll film, fills the weighed product, and seals them automatically. With an output of 50–60 packs per minute (PPM), it is ideal for medium and high-volume packaging applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 40 Pouches/Min (PPM)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chips",
      "Namkeen",
      "Snacks",
      "Kurkure",
      "Popcorn",
      "Dry Fruits",
      "Cashews",
      "Almonds"
    ],
    "applications": [
      "Potato Chips",
      "Banana Chips",
      "Tapioca Chips",
      "Namkeen",
      "Fryums",
      "Popcorn"
    ],
    "imageUrl": "http://api.technopac.net/files/1788241519525.png",
    "images": [
      "http://api.technopac.net/files/1788241519525.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-257",
    "name": "Head Multihead weigher with  VFSS (30-40 PPM)",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Head Multihead weigher with  VFSS (30-40 PPM)",
    "model": "TP-257-HEAD-MUL",
    "tagline": "The primary purpose of a Multihead Weigher with VFFS is to automate the weighing and pouch packaging process with high accuracy, reduced product giveaway, increased productivity, and consistent packaging quality. It improves production efficiency while maintaining hygienic packaging standards.",
    "description": "A Multihead Weigher with VFFS (Vertical Form Fill Seal) Machine is a fully automatic weighing and packaging system designed for high-accuracy weighing and pouch packing of granules, snacks, dry foods, and other free-flowing products. The multihead weigher uses multiple weighing hoppers to achieve precise target weights, while the VFFS machine forms, fills, and seals pouches automatically. This model offers a packaging speed of 30–40 packs per minute (PPM), making it ideal for medium to high-volume production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 40 Pouches/Min (PPM)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Chips",
      "Namkeen",
      "Snacks",
      "Kurkure",
      "Popcorn",
      "Dry Fruits",
      "Cashews",
      "Almonds"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788240580796.png",
    "images": [
      "http://api.technopac.net/files/1788240580796.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-256",
    "name": "Honey stick pouch packing  machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Honey stick pouch packing  machine",
    "model": "TP-256-HONEY-ST",
    "tagline": "The primary purpose of a Honey Stick Pouch Packing Machine is to automate the filling and packaging of honey into convenient single-use stick pouches. It ensures accurate filling, leak-proof sealing, hygienic packaging, minimal product wastage, and improved production efficiency.",
    "description": "A Honey Stick Pouch Packing Machine is a fully automatic Vertical Form Fill Seal (VFFS) packaging machine designed to accurately fill and seal honey into slim stick-shaped pouches. The machine is suitable for packing honey and other free-flowing or semi-viscous liquids in single-serve sachets with high speed, precision, and hygienic operation. It is widely used in the food, nutraceutical, pharmaceutical, and beverage industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pure Honey",
      "Organic Honey",
      "Wild Honey",
      "Forest Honey",
      "Herbal Honey",
      "Flavoured Honey",
      "Ginger Honey",
      "Lemon Honey"
    ],
    "applications": [
      "Honey",
      "Organic Honey",
      "Natural Honey",
      "Flavoured Honey",
      "Herbal Honey",
      "Bee Honey"
    ],
    "imageUrl": "http://api.technopac.net/files/1788262089900.png",
    "images": [
      "http://api.technopac.net/files/1788262089900.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-255",
    "name": "Hopper with loading conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Hopper with loading conveyor",
    "model": "TP-255-HOPPER-W",
    "tagline": "The primary purpose of a Hopper with Loading Conveyor is to automate the loading and feeding of raw materials into processing or packaging machines. It improves production efficiency, reduces labor requirements, minimizes material spillage, and provides a continuous, controlled product supply.",
    "description": "A Hopper with Loading Conveyor is a material handling system designed to efficiently receive, store, and transfer bulk materials to processing or packaging machines. The system consists of a storage hopper integrated with a belt, screw, or cleated loading conveyor that continuously feeds products at a controlled rate. It is widely used in food processing, packaging, agriculture, pharmaceutical, chemical, and FMCG industries to reduce manual handling and ensure uninterrupted production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 kg – 1 Ton/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC / Push Button Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice",
      "Wheat",
      "Sugar",
      "Salt",
      "Pulses",
      "Flour",
      "Atta",
      "Maida"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788422437852.png",
    "images": [
      "http://api.technopac.net/files/1788422437852.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-254",
    "name": "6 Head rotary vinegar  filling machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "6 Head rotary vinegar  filling machine",
    "model": "TP-254-6-HEAD-R",
    "tagline": "The primary purpose of a 6 Head Rotary Vinegar Filling Machine is to automate the filling of vinegar and similar liquid products with high accuracy and speed while minimizing product wastage, reducing labor costs, and ensuring hygienic packaging.",
    "description": "A 6 Head Rotary Vinegar Filling Machine is a fully automatic liquid filling system designed for high-speed and accurate filling of vinegar and other free-flowing liquids into bottles and containers. Equipped with six rotary filling heads, the machine ensures continuous operation, consistent fill levels, and hygienic processing. It is widely used in food processing, beverage, FMCG, pharmaceutical, and chemical industries for medium to high-volume production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Bottles/hr",
    "speed": "Up to 60 Bottles/min (Depending on Bottle Size & Product)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "White Vinegar",
      "Apple Cider Vinegar",
      "Balsamic Vinegar",
      "Rice Vinegar",
      "Malt Vinegar",
      "Wine Vinegar",
      "Synthetic Vinegar",
      "Distilled Vinegar"
    ],
    "applications": [
      "White Vinegar",
      "Apple Cider Vinegar",
      "Synthetic Vinegar",
      "Malt Vinegar",
      "Balsamic Vinegar",
      "Fruit Vinegar"
    ],
    "imageUrl": "http://api.technopac.net/files/1788240198517.png",
    "images": [
      "http://api.technopac.net/files/1788240198517.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-253",
    "name": "Labelling machine for round  bottles",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Labelling machine for round  bottles",
    "model": "TP-253-LABELLIN",
    "tagline": "The primary purpose of a Round Bottle Labelling Machine is to automate the labeling process, ensuring accurate product identification, attractive product presentation, brand visibility, batch traceability, and regulatory compliance. It improves production efficiency while reducing manual labor and labeling errors.",
    "description": "A Labelling Machine for Round Bottles is an automatic or semi-automatic labeling system designed to accurately apply self-adhesive labels onto round bottles and cylindrical containers. The machine ensures wrinkle-free, precise, and high-speed label application, making it ideal for food, beverage, pharmaceutical, cosmetic, chemical, dairy, and FMCG industries. It can apply wrap-around, front-and-back, or full-body labels depending on the application.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Bottles/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Water Bottles",
      "Mineral Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Milk Bottles",
      "Edible Oil Bottles",
      "Ghee Bottles",
      "Honey Bottles"
    ],
    "applications": [
      "Packaged Drinking Water Bottles",
      "Mineral Water Bottles",
      "Juice Bottles",
      "Soft Drink Bottles",
      "Milk Bottles",
      "Flavoured Milk Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788515721513.png",
    "images": [
      "http://api.technopac.net/files/1788515721513.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-252",
    "name": "Labelling machine for carton  box",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Labelling machine for carton  box",
    "model": "TP-252-LABELLIN",
    "tagline": "The primary purpose of a Carton Box Labelling Machine is to automate the labeling process, ensuring accurate product identification, barcode tracking, branding, batch traceability, and shipping information. It improves packaging efficiency, reduces manual errors, and enhances warehouse and supply chain management.",
    "description": "A Labelling Machine for Carton Box is an automatic or semi-automatic labeling system designed to accurately apply self-adhesive labels, barcode labels, shipping labels, and product identification labels onto carton boxes and corrugated packages. The machine ensures precise label placement, high-speed operation, and consistent labeling quality, making it ideal for packaging lines in food, pharmaceutical, FMCG, logistics, e-commerce, and manufacturing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Boxes/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Carton Labeling",
      "High-Speed Label Application",
      "PLC & Touch Screen Control",
      "Servo Driven Labeling System",
      "Accurate Label Placement",
      "Top/Side Labeling",
      "Adjustable Label Position",
      "Barcode & QR Code Label Compatible"
    ],
    "applications": [
      "Food Carton Boxes",
      "Beverage Cartons",
      "Pharmaceutical Cartons",
      "Medicine Boxes",
      "Cosmetic Cartons",
      "Personal Care Product Boxes"
    ],
    "imageUrl": "http://api.technopac.net/files/1788515483054.png",
    "images": [
      "http://api.technopac.net/files/1788515483054.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-251",
    "name": "GHEE PLANT TURNKEY PROJECT",
    "categorySlug": "turnkey",
    "categoryName": "Turnkey",
    "subCategoryName": "GHEE PLANT TURNKEY PROJECT",
    "model": "TP-251-GHEE-PLA",
    "tagline": "To provide a complete, ready-to-operate ghee manufacturing and packaging plant that delivers high production efficiency, consistent product quality, food safety, and optimized operational performance.",
    "description": "A Ghee Plant Turnkey Project is a complete end-to-end solution for establishing a fully integrated ghee manufacturing and packaging facility. The project includes plant design, equipment selection, manufacturing, installation, piping, electrical integration, automation, testing, commissioning, and operator training. The turnkey solution is customized according to the client's production capacity and ensures efficient, hygienic, and cost-effective ghee production in compliance with food industry standards.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI + SCADA (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Pure Ghee",
      "Cow Ghee",
      "Buffalo Ghee",
      "Desi Ghee",
      "Organic Ghee",
      "Clarified Butter",
      "Butter Oil",
      "Flavoured Ghee"
    ],
    "applications": [
      "Dairy and Food Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785909971755.png",
    "images": [
      "http://api.technopac.net/files/1785909971755.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-250",
    "name": "Sauce in HDPE Bottle Packing Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Sauce in HDPE Bottle packing machine",
    "model": "TP-250-SAUCE-IN",
    "tagline": "Used for automatic filling and packaging of sauces into HDPE bottles, ensuring accurate filling, hygienic operation, leak-proof sealing, reduced product wastage, and high production efficiency.",
    "description": "A Sauce in HDPE Bottle Packing Machine is a fully automatic packaging system designed for filling, capping, and packaging sauces into HDPE (High-Density Polyethylene) bottles with high accuracy and efficiency. The machine is equipped with a precision servo piston filling system, anti-drip nozzles, and PLC-based controls to ensure hygienic, leak-proof, and consistent filling. It is widely used in food processing industries for packaging various types of sauces and viscous liquid products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 100 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic HDPE Bottle Filling Line",
      "Servo/Piston Filling System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5%)",
      "Anti-Drip Filling Nozzles",
      "No Bottle–No Fill System",
      "Automatic Bottle Feeding",
      "Automatic Capping Machine Compatible"
    ],
    "applications": [
      "Food Processing",
      "FMCG",
      "Beverage Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788239884206.png",
    "images": [
      "http://api.technopac.net/files/1788239884206.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-249",
    "name": "Horizontal Flow wrap machine  for wax stick packing",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Horizontal Flow wrap machine  for wax stick packing",
    "model": "TP-249-HORIZONT",
    "tagline": "Used for automatic wrapping and sealing of wax sticks in pillow-style packs, ensuring product protection, attractive appearance, and high-speed packaging with minimal material wastage.",
    "description": "A Horizontal Flow Wrap Machine for Wax Stick Packing is a fully automatic packaging machine designed to wrap wax sticks individually in heat-sealable film using horizontal flow wrapping technology. The machine provides high-speed, hygienic, and attractive packaging while ensuring product protection from dust, moisture, and contamination. It is widely used for packaging wax sticks, crayons, candles, glue sticks, and other long-shaped products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "40 – 250 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Horizontal Flow Wrap (HFFS) Technology",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "Automatic Product Feeding",
      "Pillow Pack Sealing",
      "Three-Side Sealing System",
      "Adjustable Pack Length",
      "High-Speed Packaging"
    ],
    "applications": [
      "Wax Products",
      "FMCG",
      "Cosmetic",
      "Stationery",
      "Industrial Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785840528542.png",
    "images": [
      "http://api.technopac.net/files/1785840528542.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-248",
    "name": "SS rotary turntable",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "SS rotary turntable",
    "model": "TP-248-SS-ROTAR",
    "tagline": "Used to collect, accumulate, and transfer finished products from filling, capping, labeling, or packaging machines, improving production efficiency and reducing manual handling.",
    "description": "An SS Rotary Turntable (Stainless Steel Rotary Turntable) is a material handling and product collection system designed to accumulate, sort, and transfer bottles, jars, containers, cartons, or pouches at the end of a production or packaging line. Manufactured from food-grade stainless steel, it provides smooth product movement, minimizes manual handling, and improves workflow efficiency. It is widely used in food, beverage, pharmaceutical, cosmetic, dairy, and packaging industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "VFD / PLC Compatible",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Stainless Steel (SS304) Rotary Turntable",
      "Product Accumulation Table",
      "Variable Speed Drive (VFD)",
      "Heavy-Duty Gear Motor",
      "Adjustable Rotation Speed",
      "Smooth Product Transfer",
      "Circular Accumulation Design",
      "Food Grade Construction"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Cosmetic",
      "Dairy",
      "FMCG"
    ],
    "imageUrl": "http://api.technopac.net/files/1785839762698.png",
    "images": [
      "http://api.technopac.net/files/1785839762698.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-247",
    "name": "Sugar sachets automatic packing  machine for stick packets",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Sugar sachets automatic packing  machine for stick packets",
    "model": "TP-247-SUGAR-SA",
    "tagline": "Used for accurate weighing and automatic center-seal pouch packaging of granular products, ensuring consistent pack weight, high production efficiency, hygienic packaging, and reduced product wastage.",
    "description": "A Four Head Linear Weigher with FFS (Form Fill Seal) Collar Type – Centre Seal Machine is a fully automatic packaging solution that combines a four-head linear weighing system with a collar-type Form Fill Seal (FFS) machine for accurate weighing, filling, and center-seal pouch packaging. It is specifically designed for free-flowing granular products and ensures precise weighing, high-speed packaging, excellent sealing quality, and minimal product wastage. The machine is widely used in the food, agriculture, FMCG, and chemical industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 600 Stick Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi-Track Stick Pack Machine (2–12 Tracks)",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "Automatic Film Unwinding",
      "Volumetric Cup Filler/Linear Weigher System",
      "High Filling Accuracy (±0.2–0.5 g)",
      "Automatic Stick Pack Forming",
      "Filling & Sealing"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "FMCG",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785838370481.png",
    "images": [
      "http://api.technopac.net/files/1785838370481.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-246",
    "name": "Four head with FFS collar type – Centre seal",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Four head with FFS collar type – Centre seal",
    "model": "TP-246-FOUR-HEA",
    "tagline": "Used for accurate weighing and automatic center-seal pouch packaging of granular products, ensuring consistent pack weight, excellent sealing quality, reduced product wastage, and high production efficiency.",
    "description": "A Four Head Linear Weigher with FFS (Form Fill Seal) Collar Type – Centre Seal Machine is a fully automatic packaging system designed for accurate weighing, filling, and center-seal pouch packaging of free-flowing granular products. The four-head linear weigher ensures precise weight measurement, while the collar-type FFS machine automatically forms the pouch from roll film, fills the product, creates a strong center seal, and discharges the finished package. It is ideal for medium to high-speed packaging operations in the food, agriculture, FMCG, and chemical industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "25 – 100 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Four Head Linear Weigher",
      "Form Fill Seal (FFS) Collar Type",
      "Centre Seal Pouch Formation",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5–1 g)",
      "Automatic Pouch Forming",
      "Filling & Centre Sealing"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "FMCG",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785836302345.png",
    "images": [
      "http://api.technopac.net/files/1785836302345.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-245",
    "name": "Cup filler with FFS collar type –  Side seal",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Cup filler with FFS collar type –  Side seal",
    "model": "TP-245-CUP-FILL",
    "tagline": "Used to automatically measure, fill, and side-seal pouches with granular or powdered products, ensuring accurate filling, leak-proof sealing, reduced product wastage, and high production efficiency.",
    "description": "A Cup Filler with FFS Collar Type – Side Seal Machine is a fully automatic packaging system designed for accurately filling free-flowing granules and powders into side-sealed pouches. The cup filler measures a preset volume of product and transfers it to the Form Fill Seal (FFS) machine, where the packaging film is formed into a pouch, filled, side-sealed, and cut automatically. This machine is ideal for high-speed packaging with consistent filling accuracy and attractive pouch presentation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Cup Filler System",
      "Form Fill Seal (FFS) Collar Type",
      "Side Seal Pouch Formation",
      "Volumetric Cup Filling",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±1%)",
      "Automatic Pouch Forming"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "FMCG",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785834980654.png",
    "images": [
      "http://api.technopac.net/files/1785834980654.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-244",
    "name": "FFS chute type for dry fruits  packing",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "FFS chute type for dry fruits  packing",
    "model": "TP-244-FFS-CHUT",
    "tagline": "Used to automatically form, fill, and seal pouches for dry fruits with minimal product damage, ensuring accurate filling, hygienic packaging, attractive presentation, and high production efficiency.",
    "description": "An FFS (Form Fill Seal) Chute Type Machine for Dry Fruits Packing is a fully automatic packaging machine specially designed for packaging dry fruits and delicate food products. The chute-type feeding system ensures gentle product handling, preventing breakage and maintaining product quality. The machine automatically forms pouches, fills the required quantity of dry fruits, seals the pouch, and discharges the finished pack, making it ideal for high-speed and hygienic packaging operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Form Fill Seal (FFS) Chute Type Machine",
      "Gentle Product Chute for Fragile Products",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "Vertical Form Fill Seal (VFFS) Technology",
      "High Filling Accuracy (±0.5–1 g)",
      "Automatic Pouch Forming",
      "Filling & Sealing"
    ],
    "applications": [
      "Food Processing",
      "Dry Fruit Processing",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785834232299.png",
    "images": [
      "http://api.technopac.net/files/1785834232299.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-243",
    "name": "Airlock with gear box & motor ½ Hp * 5",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Airlock with gear box & motor ½ Hp * 5",
    "model": "TP-243-AIRLOCK-",
    "tagline": "Used to regulate the continuous discharge of powders and granules while maintaining an airtight seal, preventing pressure loss, reducing dust emissions, and ensuring efficient material transfer between processing equipment.",
    "description": "An Airlock with Gear Box & Motor (½ HP × 5) is a rotary valve system designed to provide controlled and continuous discharge of powders, granules, and bulk materials from hoppers, silos, cyclones, dust collectors, and pneumatic conveying systems while maintaining an effective air seal. Equipped with a ½ HP geared motor, the airlock ensures smooth material flow, prevents air leakage, and improves process efficiency. It is widely used in food processing, chemical, pharmaceutical, cement, and packaging industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Direct Drive / PLC Compatible",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rotary Airlock Valve",
      "½ HP Geared Motor",
      "Heavy-Duty Gearbox",
      "Rotary Feeder",
      "Controlled Material Discharge",
      "Leak-Proof Design",
      "Dust-Tight Operation",
      "Stainless Steel (SS304) / Mild Steel Construction"
    ],
    "applications": [
      "Food",
      "Chemical",
      "Pharmaceutical",
      "Cement",
      "Packaging",
      "Agriculture Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785828740191.png",
    "images": [
      "http://api.technopac.net/files/1785828740191.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-242",
    "name": "Four head linear weigher with  FFS collar type",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Four head linear weigher with  FFS collar type",
    "model": "TP-242-FOUR-HEA",
    "tagline": "The primary purpose of a Four Head Linear Weigher with FFS Collar Type is to automate the weighing and pouch packaging process with high accuracy, increased production speed, minimal product wastage, and consistent package quality. It ensures hygienic operation and improves packaging efficiency.",
    "description": "A Four Head Linear Weigher with FFS (Form Fill Seal) Collar Type is a fully automatic weighing and packaging machine designed for accurate weighing and high-speed packing of free-flowing granules into pouches. The machine combines a four-head linear weigher with a collar-type Vertical Form Fill Seal (VFFS) machine, which forms pouches from roll film, fills the weighed product, and seals them automatically. It is widely used in food processing, FMCG, agriculture, and packaging industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice",
      "Sugar",
      "Salt",
      "Wheat",
      "Pulses",
      "Lentils",
      "Green Gram",
      "Black Gram"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788520463702.jpg",
    "images": [
      "http://api.technopac.net/files/1788520463702.jpg",
      "http://api.technopac.net/files/1788520463703.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-241",
    "name": "Jam bottle filling machine Hopper with jacketed heater",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Jam bottle filling machine   Hopper with jacketed heater",
    "model": "TP-241-JAM-BOTT",
    "tagline": "The primary purpose of a Jam Bottle Filling Machine with a Jacketed Hopper is to automate the filling of hot and viscous food products while maintaining product temperature, filling accuracy, hygienic processing, and high production efficiency. It reduces product wastage and ensures uniform filling in every container.",
    "description": "A Jam Bottle Filling Machine with Hopper & Jacketed Heater is an automatic or semi-automatic filling system specially designed for accurately filling hot, viscous, and semi-solid products such as jams, jellies, fruit preserves, honey, and sauces into bottles and jars. The machine features a stainless steel jacketed hopper with a heating system that maintains the product at the required temperature, ensuring smooth flow and consistent filling. It is widely used in food processing, beverage, dairy, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Bottles/hr",
    "speed": "Up to 60 Bottles/min (Depending on Product & Container Size)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Strawberry Jam",
      "Mango Jam",
      "Mixed Fruit Jam",
      "Pineapple Jam",
      "Apple Jam",
      "Grape Jam",
      "Orange Marmalade",
      "Fruit Preserve"
    ],
    "applications": [
      "Fruit Jam",
      "Strawberry Jam",
      "Mango Jam",
      "Mixed Fruit Jam",
      "Pineapple Jam",
      "Orange Marmalade"
    ],
    "imageUrl": "http://api.technopac.net/files/1788239059668.png",
    "images": [
      "http://api.technopac.net/files/1788239059668.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-240",
    "name": "Two head weigher with collar  type",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Two head weigher with collar  type",
    "model": "TP-240-TWO-HEAD",
    "tagline": "The primary purpose of a Two Head Weigher with Collar Type is to automate the weighing and packaging process, ensuring accurate product weight, high packaging speed, minimal product wastage, hygienic handling, and attractive pouch packaging.",
    "description": "A Two Head Weigher with Collar Type is an automatic weighing and packaging system designed for accurately weighing and packing free-flowing granules into pouches. The machine combines a two-head linear weigher with a collar-type Vertical Form Fill Seal (VFFS) machine, which forms pouches from roll film, fills the product, and seals them automatically. It is widely used in food processing, FMCG, agriculture, and packaging industries for medium-speed production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice",
      "Sugar",
      "Salt",
      "Pulses",
      "Lentils",
      "Green Gram",
      "Black Gram",
      "Chickpeas"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788238903044.png",
    "images": [
      "http://api.technopac.net/files/1788238903044.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-239",
    "name": "Semi-automatic/Manual Induction sealer 100mm",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Semi-automatic/Manual Induction sealer 100mm",
    "model": "TP-239-SEMI-AUT",
    "tagline": "The primary purpose of a Semi-Automatic / Manual Induction Sealer is to securely seal containers with aluminum foil liners, preventing leakage, contamination, moisture ingress, and product tampering. It helps extend product shelf life, improve packaging quality, and enhance consumer confidence.",
    "description": "A Semi-Automatic / Manual Induction Sealer (100 mm) is a compact induction sealing machine designed to create a tamper-evident, leak-proof, and airtight seal on bottles and containers using electromagnetic induction heating. It is suitable for sealing containers with cap diameters up to 100 mm and is widely used in the food, beverage, pharmaceutical, cosmetic, chemical, and FMCG industries. The machine is ideal for small and medium-scale production units.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Containers/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "Digital Timer with Adjustable Power",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Edible Oil Bottles",
      "Ghee Jars",
      "Honey Bottles",
      "Juice Bottles",
      "Syrup Bottles",
      "Sauce Bottles",
      "Jam Jars",
      "Pickle Jars"
    ],
    "applications": [
      "Packaged Drinking Water Bottles",
      "Mineral Water Bottles",
      "Juice Bottles",
      "Milk Bottles",
      "Edible Oil Bottles",
      "Ghee Containers"
    ],
    "imageUrl": "http://api.technopac.net/files/1788238756821.png",
    "images": [
      "http://api.technopac.net/files/1788238756821.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-238",
    "name": "Colour sorter LM32  model",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "Colour sorter LM32  model",
    "model": "TP-238-COLOUR-S",
    "tagline": "The primary purpose of the Colour Sorter LM32 Model is to improve product quality by separating defective or contaminated materials based on color differences. It enhances product purity, reduces manual sorting, minimizes wastage, and helps manufacturers meet export and food safety standards.",
    "description": "A Colour Sorter LM32 Model is an advanced optical sorting machine designed to automatically detect and remove discolored, defective, broken, immature, moldy, or foreign materials from food grains, pulses, seeds, spices, nuts, and other agricultural products. Equipped with high-resolution CCD/CMOS cameras, LED lighting, and intelligent image processing technology, the machine ensures high sorting accuracy, improved product quality, and increased production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 kg – 1 Ton/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen with AI Image Processing",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rice",
      "Basmati Rice",
      "Raw Rice",
      "Boiled Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Green Gram"
    ],
    "applications": [
      "Rice",
      "Basmati Rice",
      "Wheat",
      "Paddy",
      "Maize (Corn)",
      "Pulses"
    ],
    "imageUrl": "http://api.technopac.net/files/1788433160034.png",
    "images": [
      "http://api.technopac.net/files/1788433160034.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-237",
    "name": "Automatic Rotary seaming  machine with Liquid nitrogen dosing machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Automatic Rotary seaming  machine with Liquid nitrogen dosing machine",
    "model": "TP-237-AUTOMATI",
    "tagline": "The primary purpose of an Automatic Rotary Seaming Machine with Liquid Nitrogen Dosing Machine is to provide airtight, leak-proof can sealing while enhancing product preservation through nitrogen dosing. It minimizes oxidation, maintains product quality, increases container strength, extends shelf life, and supports high-speed production.",
    "description": "An Automatic Rotary Seaming Machine with Liquid Nitrogen Dosing Machine is a high-speed can sealing system designed to hermetically seal metal cans after dispensing a precise dose of liquid nitrogen. The liquid nitrogen creates internal pressure inside the container, improves package rigidity, extends shelf life, reduces oxygen levels, and preserves product freshness. The machine is widely used in the food, beverage, dairy, pharmaceutical, and chemical industries for packaging products in tin cans and composite containers.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Cans/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Carbonated Soft Drinks",
      "Energy Drinks",
      "Fruit Juices",
      "Coffee Drinks",
      "Tea Drinks",
      "Flavoured Milk",
      "Milk Powder",
      "Protein Powder"
    ],
    "applications": [
      "Milk Powder",
      "Protein Powder",
      "Coffee Powder",
      "Tea Powder",
      "Infant Formula",
      "Nutritional Supplements"
    ],
    "imageUrl": "http://api.technopac.net/files/1788261810729.png",
    "images": [
      "http://api.technopac.net/files/1788261810729.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-236",
    "name": "Single head linear weigher for  granule packing",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Single head linear weigher for  granule packing",
    "model": "TP-236-SINGLE-H",
    "tagline": "The primary purpose of a Single Head Linear Weigher is to provide precise and consistent weighing of granular products before packaging. It reduces product giveaway, improves packaging accuracy, minimizes manual labor, and increases overall production efficiency.",
    "description": "A Single Head Linear Weigher for Granule Packing is an automatic weighing system designed to accurately weigh and dispense free-flowing granular products before packaging. It uses a single weighing hopper with a high-precision load cell to deliver consistent product weight into pouches, bottles, jars, or containers. The machine is ideal for low to medium production capacities and is widely used in food, agriculture, FMCG, pharmaceutical, and chemical industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC / 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Single Head Linear Weighing",
      "High Weighing Accuracy",
      "PLC & Touch Screen Control",
      "Digital Load Cell Technology",
      "Adjustable Weighing Range",
      "High-Speed Operation",
      "SS304 Food Grade Construction",
      "Automatic Feeding"
    ],
    "applications": [
      "Granular products are fed into the storage hopper manually or through an automatic feeding system. The product flows into the weighing hopper",
      "where a high-precision load cell continuously measures the weight. Once the preset weight is achieved",
      "the discharge gate opens automatically",
      "releasing the product into a pouch packing machine",
      "bottle",
      "jar"
    ],
    "imageUrl": "http://api.technopac.net/files/1788261662873.png",
    "images": [
      "http://api.technopac.net/files/1788261662873.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-235",
    "name": "Nozzle and syringe set with NRV",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Nozzle and syringe set with NRV",
    "model": "TP-235-NOZZLE-A",
    "tagline": "The primary purpose of a Nozzle and Syringe Set with NRV is to provide precise and hygienic dispensing of products while preventing reverse flow, product leakage, air entry, and contamination. It improves filling accuracy, minimizes product wastage, and ensures clean operation.",
    "description": "A Nozzle and Syringe Set with NRV (Non-Return Valve) is a precision dispensing assembly used in filling and dosing machines for accurate delivery of liquids, pastes, gels, creams, adhesives, and other viscous products. The integrated Non-Return Valve (NRV) prevents backflow, ensures consistent product flow, eliminates dripping, and maintains high filling accuracy. It is widely used in food, pharmaceutical, cosmetic, chemical, and industrial packaging applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304/SS316 Stainless Steel Construction",
      "Non-Return Valve (NRV) Design",
      "Leak-Proof Operation",
      "High Filling Accuracy",
      "Anti-Drip Nozzle",
      "Hygienic Food Grade Construction",
      "Easy Cleaning",
      "Corrosion Resistant"
    ],
    "applications": [
      "Pharmaceutical Syrups",
      "Oral Liquid Medicines",
      "Injectables",
      "Herbal Syrups",
      "Cosmetic Creams",
      "Lotions"
    ],
    "imageUrl": "http://api.technopac.net/files/1788238630175.png",
    "images": [
      "http://api.technopac.net/files/1788238630175.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-234",
    "name": "Wet glue labelling machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Wet glue labelling machine",
    "model": "TP-234-WET-GLUE",
    "tagline": "The primary purpose of a Wet Glue Labelling Machine is to automate the labeling process by accurately applying paper labels using adhesive glue. It enhances product appearance, improves brand visibility, ensures product identification, reduces manual labor, and increases packaging efficiency.",
    "description": "A Wet Glue Labelling Machine is an automatic or semi-automatic labeling system designed to apply paper labels onto bottles, jars, cans, and containers using cold adhesive (wet glue). It provides precise, uniform, and cost-effective labeling for round, square, or rectangular containers. The machine is widely used in food, beverage, pharmaceutical, cosmetic, chemical, and FMCG industries where paper labels are preferred.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Containers/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen (Automatic Models)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Water Bottles",
      "Soft Drink Bottles",
      "Juice Bottles",
      "Beer Bottles",
      "Wine Bottles",
      "Liquor Bottles",
      "Milk Bottles",
      "Edible Oil Bottles"
    ],
    "applications": [
      "Packaged Drinking Water Bottles",
      "Mineral Water Bottles",
      "Soft Drink Bottles",
      "Juice Bottles",
      "Milk Bottles",
      "Flavoured Milk Bottles"
    ],
    "imageUrl": "http://api.technopac.net/files/1788514754650.png",
    "images": [
      "http://api.technopac.net/files/1788514754650.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-233",
    "name": "Single chamber Vacuum  machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Single chamber Vacuum  machine",
    "model": "TP-233-SINGLE-C",
    "tagline": "The primary purpose of a Single Chamber Vacuum Machine is to remove air from the package before sealing, thereby preventing oxidation, bacterial growth, moisture absorption, and spoilage. It helps preserve product freshness, improves storage life, reduces product volume for transportation, and enhances packaging quality.",
    "description": "A Single Chamber Vacuum Machine is a vacuum packaging system designed to remove air from pouches before sealing, significantly extending the shelf life of food and non-food products. The machine is ideal for small to medium-scale production and provides airtight, leak-proof, and hygienic packaging. It is widely used in the food processing, pharmaceutical, electronics, chemical, and FMCG industries to preserve product freshness and protect against moisture, oxidation, and contamination.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Controller / PLC + HMI (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Fresh Meat",
      "Chicken",
      "Mutton",
      "Fish",
      "Seafood",
      "Paneer",
      "Cheese",
      "Butter"
    ],
    "applications": [
      "The product is placed inside a vacuum pouch and positioned in the vacuum chamber. After the chamber lid is closed",
      "a vacuum pump removes the air from the chamber and the pouch. Once the desired vacuum level is reached",
      "the machine heat-seals the pouch. The chamber is then returned to atmospheric pressure",
      "allowing the tightly sealed package to be removed. The process is automatically controlled through a digital control panel."
    ],
    "imageUrl": "http://api.technopac.net/files/1788261556630.png",
    "images": [
      "http://api.technopac.net/files/1788261556630.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-232",
    "name": "Linear weigher for sugar packing",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Linear weigher for sugar packing",
    "model": "TP-232-LINEAR-W",
    "tagline": "Used for accurate weighing and dispensing of sugar before packaging, ensuring consistent pack weight, reduced product wastage, and increased packaging efficiency.",
    "description": "A Linear Weigher for Sugar Packing is an automatic weighing machine specially designed for accurate weighing and dispensing of sugar into pouches, bags, or containers before packaging. It uses precision load cells to ensure consistent weight, minimal product giveaway, and high production efficiency. The machine is ideal for integration with Vertical Form Fill Seal (VFFS) machines or semi-automatic bagging systems for packaging crystalline and free-flowing sugar.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 50 Weighments/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "Stainless Steel",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Single/Two/Four Head Linear Weigher",
      "High Accuracy Weighing (±0.5–1 g)",
      "Servo Controlled Operation",
      "PLC & HMI Touch Screen Control",
      "Vibratory Feeding System",
      "Stainless Steel SS304 Contact Parts",
      "Food Grade Construction",
      "Recipe Memory Function"
    ],
    "applications": [
      "Food Processing",
      "FMCG",
      "Agriculture",
      "Packaging Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788175803699.png",
    "images": [
      "http://api.technopac.net/files/1788175803699.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-231",
    "name": "Boiler",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "Boiler",
    "model": "TP-231-BOILER",
    "tagline": "Used to generate steam or hot water for industrial processes such as cooking, sterilization, drying, heating, cleaning, and process automation, ensuring efficient and continuous production.",
    "description": "A Boiler is an industrial heating system designed to generate steam or hot water by heating water using fuels such as diesel, LPG, natural gas, biomass, or electricity. Steam produced by the boiler is used for heating, cooking, sterilization, drying, and various manufacturing processes. Industrial boilers are widely used in food processing, dairy, pharmaceutical, textile, chemical, and packaging industries to provide a reliable and efficient source of thermal energy.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 2,000 kg Steam/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC / Digital Control Panel",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Steam Boiler",
      "Oil/Gas/Fired Boiler",
      "Electric Boiler (Optional)",
      "High Thermal Efficiency",
      "Automatic Pressure Control",
      "PLC Based Control Panel (Optional)",
      "Stainless Steel/Mild Steel Construction",
      "Energy Efficient Design"
    ],
    "applications": [
      "Food",
      "Dairy",
      "Pharmaceutical",
      "Chemical",
      "Textile",
      "Packaging Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788433060122.png",
    "images": [
      "http://api.technopac.net/files/1788433060122.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-230",
    "name": "10 Head Multihead weigher",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "10 Head Multihead weigher",
    "model": "TP-230-10-HEAD-",
    "tagline": "Used for accurate and high-speed weighing of granular and free-flowing products before packaging, ensuring consistent pack weight, improved efficiency, and reduced product giveaway.",
    "description": "A 10 Head Multihead Weigher is an advanced automatic weighing machine designed for high-speed and highly accurate weighing of granules, snacks, and free-flowing products before packaging. The machine uses ten independent weighing hoppers to calculate the optimum weight combination, ensuring excellent accuracy, minimal product wastage, and increased productivity. It is widely used in food, pharmaceutical, agricultural, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Weighments/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "Stainless Steel",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "10 Head Multihead Weigher",
      "High-Speed Combination Weighing",
      "High Accuracy (±0.2–0.5 g)",
      "PLC & HMI Touch Screen Control",
      "Servo Driven System",
      "Independent Weigh Hoppers",
      "Vibratory Feed System",
      "Recipe Memory Function"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "FMCG",
      "Chemical",
      "Pharmaceutical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788175680164.png",
    "images": [
      "http://api.technopac.net/files/1788175680164.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-229",
    "name": "14 Head Multihead weigher with  vertical form fill sealing machine for granule  packing",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "14 Head Multihead weigher with  vertical form fill sealing machine for granule  packing",
    "model": "TP-229-14-HEAD-",
    "tagline": "Used for high-speed, accurate weighing and automatic pouch packaging of granular products, ensuring consistent pack weight, superior sealing quality, reduced product wastage, and maximum production efficiency.",
    "description": "A 14 Head Multihead Weigher with Vertical Form Fill Seal (VFFS) Machine is a fully automatic, high-speed packaging system designed for precise weighing and packaging of granular and free-flowing products. The 14-head multihead weigher accurately measures the target weight by selecting the optimal combination of weighing hoppers, while the VFFS machine automatically forms, fills, and seals pouches. This integrated system delivers exceptional accuracy, high productivity, minimal product wastage, and attractive packaging for food, agricultural, chemical, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "14 Head Multihead Weigher",
      "Vertical Form Fill Seal (VFFS) Machine",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "High-Speed & High-Accuracy Weighing (±0.2–0.5 g)",
      "Automatic Pouch Forming",
      "Filling & Sealing",
      "Photoelectric Film Tracking"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "FMCG",
      "Chemical",
      "Pharmaceutical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788261437206.png",
    "images": [
      "http://api.technopac.net/files/1788261437206.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-227",
    "name": "Air removal conveyor   for VFFS machine attachment",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Air removal conveyor   for VFFS machine attachment",
    "model": "TP-227-AIR-REMO",
    "tagline": "Used to remove trapped air from filled pouches before sealing, reducing package volume, improving sealing quality, enhancing product appearance, and optimizing storage and transportation.",
    "description": "An Air Removal Conveyor for VFFS (Vertical Form Fill Seal) Machine Attachment is a specialized conveyor system designed to remove excess air from filled pouches before the final sealing process. Installed as an attachment to a VFFS packing machine, it gently compresses the pouch to expel trapped air, resulting in compact, tightly packed products with improved appearance, reduced storage space, and extended product shelf life. It is ideal for packaging food, agricultural, pharmaceutical, and FMCG products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Variable Speed Drive (VFD) / PLC Compatible",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Air Removal Conveyor for VFFS Machines",
      "Pouch Flattening System",
      "Air Compression & De-Aeration Rollers",
      "Adjustable Roller Pressure",
      "Variable Speed Conveyor",
      "Stainless Steel SS304 Construction",
      "VFD Speed Control",
      "PLC Compatible"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "Chemical",
      "Pharmaceutical",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788420892241.png",
    "images": [
      "http://api.technopac.net/files/1788420892241.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-225",
    "name": "Shrink tunnel with L sealer",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Shrink Tunnel with L Sealer",
    "model": "TP-225-SHRINK-T",
    "tagline": "Used to wrap products in shrink film, provide tamper-evident packaging, improve product protection during storage and transportation, enhance product presentation, and increase packaging efficiency.",
    "description": "A Shrink Tunnel with L Sealer is a complete shrink wrapping system that combines an L-Sealer for cutting and sealing shrink film with a Heat Shrink Tunnel for tightly shrinking the film around the product. This combination provides secure, tamper-evident, and attractive packaging, making it ideal for retail, industrial, and FMCG products. It ensures high-quality packaging with excellent sealing strength, improved product protection, and enhanced shelf appeal.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 2,000 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "L-Bar Sealing System",
      "Heat Shrink Tunnel",
      "Hot Air Circulation Technology",
      "Servo/Pneumatic Sealing System",
      "Digital Temperature Controller",
      "Adjustable Conveyor Speed",
      "Variable Tunnel Temperature",
      "Stainless Steel Mesh Conveyor"
    ],
    "applications": [
      "Bottles",
      "cans",
      "cartons",
      "boxes",
      "food trays",
      "bakery products"
    ],
    "imageUrl": "http://api.technopac.net/files/1788514010004.png",
    "images": [
      "http://api.technopac.net/files/1788514010004.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-224",
    "name": "Semi-automatic sealing  machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Semi-automatic sealing  machine",
    "model": "TP-224-SEMI-AUT",
    "tagline": "Used to securely seal pouches and bags, ensuring product freshness, preventing leakage and contamination, extending shelf life, and providing attractive packaging.",
    "description": "A Semi-Automatic Sealing Machine is a versatile packaging machine designed to create strong, airtight, and leak-proof seals on pouches, bags, and other flexible packaging materials. It requires manual placement of the package while the sealing process is performed automatically using controlled heat and pressure. The machine is widely used in food, pharmaceutical, cosmetic, chemical, and FMCG industries for reliable and professional packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 1,000 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "Digital Temperature Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Heat Sealing Technology",
      "Impulse/Continuous Band Sealing (Model Dependent)",
      "Adjustable Temperature Control",
      "Digital Temperature Display",
      "Adjustable Conveyor Height (Optional)",
      "Stainless Steel Body",
      "Pneumatic Operation (Optional)",
      "Foot Pedal Operation"
    ],
    "applications": [
      "Food",
      "Pharmaceutical",
      "Cosmetic",
      "Chemical",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788261259167.png",
    "images": [
      "http://api.technopac.net/files/1788261259167.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-223",
    "name": "Four head linear weigher with FFS collar type",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Four head linear weigher with FFS collar type",
    "model": "TP-223-FOUR-HEA",
    "tagline": "Used for accurate weighing and automatic pouch packaging of granular and free-flowing products, ensuring consistent pack weight, excellent sealing quality, reduced product wastage, and high production efficiency.",
    "description": "A Four Head Linear Weigher with FFS (Form Fill Seal) Collar Type Machine is a fully automatic packaging system that combines a four-head linear weighing unit with a collar-type Form Fill Seal (FFS) machine. It accurately weighs granular and free-flowing products before automatically forming, filling, and sealing pouches. The system delivers high-speed, precise, and hygienic packaging, making it ideal for food, agricultural, chemical, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 1,200 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Web Sealer with Heat Shrink Tunnel",
      "L-Sealing Technology",
      "Hot Air Circulation System",
      "Digital Temperature Controller",
      "Adjustable Conveyor Speed",
      "Heavy-Duty Heating Elements",
      "Stainless Steel Mesh Conveyor",
      "Variable Tunnel Temperature"
    ],
    "applications": [
      "Food",
      "Agriculture",
      "FMCG",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1789195563134.png",
    "images": [
      "http://api.technopac.net/files/1789195563134.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-222",
    "name": "Semi-Automatic Shrink tunnel  with web sealer",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Semi-Automatic Shrink tunnel  with web sealer",
    "model": "TP-222-SEMI-AUT",
    "tagline": "Used to wrap products with shrink film, provide tamper-evident packaging, improve product protection, enhance shelf appearance, and reduce packaging costs while increasing productivity.",
    "description": "A Semi-Automatic Shrink Tunnel with Web Sealer is a packaging system that combines a web sealer and a heat shrink tunnel to wrap products with shrink film and create a secure, tamper-evident package. The operator manually places the product into the shrink film, while the web sealer seals the film around the product. The sealed package then passes through the heat shrink tunnel, where the film shrinks tightly around the product, providing attractive, durable, and professional packaging. It is widely used in food, beverage, pharmaceutical, cosmetic, FMCG, and industrial packaging applications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 1,500 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Temperature Controller / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Semi-Automatic Web Sealer with Heat Shrink Tunnel",
      "L-Bar/Web Sealing System",
      "Hot Air Circulation Technology",
      "Digital Temperature Controller",
      "Adjustable Conveyor Speed",
      "Variable Tunnel Temperature",
      "POF/PVC/PE Film Compatible",
      "Stainless Steel Mesh/Roller Conveyor"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Cosmetic",
      "FMCG",
      "Industrial Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1788332660605.png",
    "images": [
      "http://api.technopac.net/files/1788332660605.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-221",
    "name": "GI Round wire mesh conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "GI Round wire mesh conveyor",
    "model": "TP-221-GI-ROUND",
    "tagline": "Used to transport products continuously and efficiently while allowing proper airflow, drainage, cooling, heating, or drying during various manufacturing and packaging processes.",
    "description": "A GI Round Wire Mesh Conveyor is a durable material handling system designed with a galvanized iron (GI) round wire mesh belt for smooth and efficient transportation of products through various processing, cooling, drying, washing, inspection, and packaging stages. The conveyor provides excellent ventilation, high strength, and corrosion resistance, making it suitable for continuous industrial operations in food processing, packaging, pharmaceuticals, and manufacturing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC Compatible / VFD Optiona",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "GI (Galvanized Iron) Round Wire Mesh Belt",
      "Heavy-Duty Construction",
      "Continuous Material Handling",
      "Variable Speed Drive (VFD)",
      "Heat & Corrosion Resistant Mesh",
      "Straight/Inclined Conveyor Design",
      "Mild Steel Frame with GI Mesh",
      "Food Grade Option Available"
    ],
    "applications": [
      "Cooling",
      "Drying",
      "Washing",
      "Inspection",
      "Material Handling",
      "Packaging Lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1788420081717.png",
    "images": [
      "http://api.technopac.net/files/1788420081717.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-220",
    "name": "Seed Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Seed Packing Machine",
    "model": "TP-220-SEED-PAC",
    "tagline": "Used to accurately weigh, fill, and seal seeds into pouches or bags, ensuring consistent pack weight, excellent sealing quality, and increased packaging efficiency.",
    "description": "A Seed Packing Machine is an automatic packaging machine designed to accurately weigh, fill, and seal seeds into pouches or bags of various sizes. It ensures precise filling, high-speed operation, and hygienic packaging while minimizing product wastage. The machine is widely used in agriculture, seed processing, horticulture, and FMCG industries for packaging different types of seeds.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Linear Weigher / Multihead Weigher Integration",
      "VFFS Technology",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5–1%)",
      "Automatic Bag Forming",
      "Filling & Sealing",
      "Photoelectric Film Tracking"
    ],
    "applications": [
      "Agriculture",
      "Horticulture",
      "Seed Processing",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788260912029.png",
    "images": [
      "http://api.technopac.net/files/1788260912029.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-219",
    "name": "Oil Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Oil Packing Machine",
    "model": "TP-219-OIL-PACK",
    "tagline": "Used to accurately fill and seal edible oils and other liquid products into pouches, ensuring high production efficiency, consistent filling accuracy, and leak-proof packaging.",
    "description": "An Oil Packing Machine is an automatic packaging machine designed for accurately filling and sealing edible oils and other liquid products into pouches. It ensures precise filling, leak-proof sealing, hygienic operation, and high-speed production, making it ideal for the food, beverage, pharmaceutical, and chemical industries. The machine minimizes product wastage while delivering consistent pouch quality and attractive packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vertical Form Fill Seal (VFFS) Technology",
      "Servo Driven Liquid Filling System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5%)",
      "Pneumatic/Piston Pump Filling System",
      "Anti-Drip Nozzles",
      "Automatic Pouch Forming",
      "Filling & Sealing"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788260797854.png",
    "images": [
      "http://api.technopac.net/files/1788260797854.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-218",
    "name": "Ghee Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Ghee Packing Machine",
    "model": "TP-218-GHEE-PAC",
    "tagline": "The primary purpose of a Ghee Packing Machine is to automate the filling and packaging of ghee with high accuracy, maintaining product quality, hygiene, and consistency. It improves production efficiency, minimizes product wastage, reduces labor costs, and enhances shelf life through secure packaging.",
    "description": "A Ghee Packing Machine is an automatic or semi-automatic packaging system designed to accurately fill and seal ghee into pouches, bottles, jars, tins, and containers. It is specially engineered to handle liquid and semi-solid ghee at controlled temperatures, ensuring hygienic packaging, precise filling, and leak-proof sealing. The machine is widely used in dairy, food processing, FMCG, and edible oil industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC & Touch Screen Control",
      "Servo Driven Filling",
      "High Filling Accuracy",
      "No Drip Filling Nozzle",
      "Automatic Pouch/Bottle Feeding",
      "Adjustable Filling Volume",
      "SS304/SS316 Food Grade Construction",
      "Batch Coding Compatible"
    ],
    "applications": [
      "Ghee",
      "Cow Ghee",
      "Buffalo Ghee",
      "Desi Ghee",
      "Clarified Butter",
      "Dairy Fat"
    ],
    "imageUrl": "http://api.technopac.net/files/1788260597579.jpg",
    "images": [
      "http://api.technopac.net/files/1788260597579.jpg",
      "http://api.technopac.net/files/1788260597581.jpg",
      "http://api.technopac.net/files/1788260597588.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-217",
    "name": "Rotary Liquid Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Rotary Liquid Filling Machine",
    "model": "TP-217-ROTARY-L",
    "tagline": "The primary purpose of a Rotary Liquid Filling Machine is to automate the filling of liquid products with high accuracy and speed while ensuring hygienic operation, minimizing product wastage, reducing labor costs, and maintaining consistent fill levels.",
    "description": "A Rotary Liquid Filling Machine is a fully automatic high-speed filling system designed for accurately filling free-flowing and low-viscosity liquids into bottles, jars, and containers. The rotary indexing mechanism enables continuous filling with high production output, making it ideal for beverage, pharmaceutical, food, cosmetic, and chemical industries. The machine can be integrated with bottle rinsing, capping, labeling, and packaging systems for a complete production line.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Bottles/hr",
    "speed": "Up to 200 Bottles/min (Depending on Model & Bottle Size)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rotary Indexing System",
      "PLC & Touch Screen Control",
      "Servo Driven Filling",
      "High Filling Accuracy",
      "No Drip Filling Nozzle",
      "Automatic Bottle Feeding",
      "Multiple Filling Heads",
      "Adjustable Filling Volume"
    ],
    "applications": [
      "Packaged Drinking Water",
      "Mineral Water",
      "Fruit Juice",
      "Soft Drinks",
      "Milk",
      "Flavoured Milk"
    ],
    "imageUrl": "http://api.technopac.net/files/1788175441385.png",
    "images": [
      "http://api.technopac.net/files/1788175441385.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-216",
    "name": "Juice Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Juice Filling Machine",
    "model": "TP-216-JUICE-FI",
    "tagline": "The primary purpose of a Juice Filling Machine is to automate the filling of juice and beverage products while maintaining high filling accuracy, hygiene, and production efficiency. It minimizes product wastage, reduces labor costs, ensures consistent fill levels, and enhances product shelf life through secure packaging.",
    "description": "A Juice Filling Machine is an automatic or semi-automatic liquid filling system designed to accurately fill fruit juices, beverages, and other non-carbonated liquids into bottles, jars, PET containers, glass bottles, and pouches. The machine ensures hygienic filling, precise volume control, and high-speed operation, making it ideal for beverage manufacturing and food processing industries. It can be integrated with bottle rinsing, capping, labeling, and packaging systems to create a complete filling line.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Bottles/hr",
    "speed": "Up to 120 Bottles/min (Depending on Bottle Size & Model)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC & Touch Screen Control",
      "Servo Driven Filling",
      "High Filling Accuracy",
      "No Drip Filling Nozzle",
      "Automatic Bottle Feeding",
      "Adjustable Filling Volume",
      "Multiple Bottle Size Compatibility",
      "SS304/SS316 Food Grade Construction"
    ],
    "applications": [
      "Orange Juice",
      "Mango Juice",
      "Apple Juice",
      "Grape Juice",
      "Pineapple Juice",
      "Guava Juice"
    ],
    "imageUrl": "http://api.technopac.net/files/1788175331992.png",
    "images": [
      "http://api.technopac.net/files/1788175331992.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-215",
    "name": "Masala Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Masala Packing Machine",
    "model": "TP-215-MASALA-P",
    "tagline": "The primary purpose of a Masala Packing Machine is to automate the packaging of spice powders and seasoning products with high accuracy, ensuring consistent pack weight, hygienic handling, minimal product wastage, and extended shelf life. It improves production efficiency while delivering attractive retail-ready packaging.",
    "description": "A Masala Packing Machine is an automatic or semi-automatic packaging system designed to accurately weigh, fill, and seal various spice powders and seasoning blends into pouches, sachets, or bags. It is equipped with an auger filling system for precise handling of fine powders and ensures hygienic, dust-free, and high-speed packaging. The machine is widely used in spice manufacturing, food processing, FMCG, and grocery packaging industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic weighing",
      "High-speed packing",
      "PLC & Touch Screen Control",
      "Servo Driven System",
      "Accurate Filling",
      "Nitrogen Flushing (Optional)",
      "Batch Coding Compatible",
      "SS304 Food Grade Construction"
    ],
    "applications": [
      "Turmeric Powder",
      "Chilli Powder",
      "Coriander Powder",
      "Cumin Powder",
      "Black Pepper Powder",
      "Garam Masala"
    ],
    "imageUrl": "http://api.technopac.net/files/1788260460927.jpg",
    "images": [
      "http://api.technopac.net/files/1788260460927.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-214",
    "name": "Sauce / JAM Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Sauce / JAM Packing Machine",
    "model": "TP-214-SAUCE-JA",
    "tagline": "The primary purpose of a Sauce / JAM Packing Machine is to automate the filling and packaging of sauces, jams, and other viscous food products with high accuracy and hygiene. It helps improve production efficiency, reduce product wastage, maintain consistent fill volumes, and enhance product shelf life through secure packaging.",
    "description": "A Sauce / JAM Packing Machine is an automatic or semi-automatic packaging system designed to accurately fill and seal viscous and semi-viscous products such as sauces, jams, ketchup, honey, and fruit preserves into pouches, sachets, bottles, jars, or containers. The machine uses a piston filling or servo-driven filling system to ensure precise filling, hygienic operation, and leak-proof sealing. It is widely used in food processing, beverage, FMCG, and condiment manufacturing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC & Touch Screen Control",
      "Servo Driven System",
      "High Filling Accuracy",
      "Pneumatic Filling System",
      "No Drip Filling Nozzle",
      "SS304 Food Grade Construction",
      "Adjustable Filling Volume",
      "Automatic Pouch Feeding"
    ],
    "applications": [
      "Tomato Sauce",
      "Tomato Ketchup",
      "Chilli Sauce",
      "Pizza Sauce",
      "Pasta Sauce",
      "Soy Sauce"
    ],
    "imageUrl": "http://api.technopac.net/files/1788260328838.jpg",
    "images": [
      "http://api.technopac.net/files/1788260328838.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-213",
    "name": "Sugar Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Sugar Packing Machine",
    "model": "TP-213-SUGAR-PA",
    "tagline": "The primary purpose of a Sugar Packing Machine is to automate the weighing, filling, and sealing of sugar into various packaging formats. It improves packaging efficiency, ensures accurate weight, reduces labor costs, minimizes product loss, and extends product shelf life through secure and hygienic packaging.",
    "description": "A Sugar Packing Machine is an automatic or semi-automatic packaging system designed to accurately weigh, fill, and seal sugar into pouches, bags, or containers. It is suitable for packing granulated sugar, brown sugar, icing sugar, and other free-flowing granular products with high precision and speed. The machine ensures hygienic handling, minimal product wastage, and attractive retail packaging, making it ideal for food processing, FMCG, and sugar manufacturing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic weighing",
      "High-speed packing",
      "PLC & Touch Screen Control",
      "Servo Driven System",
      "Accurate Filling",
      "Nitrogen Flushing (Optional)",
      "Batch Coding Compatible",
      "SS304 Food Grade Construction"
    ],
    "applications": [
      "Granulated Sugar",
      "Refined Sugar",
      "Brown Sugar",
      "Raw Sugar",
      "White Sugar",
      "Icing Sugar"
    ],
    "imageUrl": "http://api.technopac.net/files/1788259951625.jpg",
    "images": [
      "http://api.technopac.net/files/1788259951625.jpg",
      "http://api.technopac.net/files/1788259951626.jpg",
      "http://api.technopac.net/files/1788259951628.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-212",
    "name": "Soap Oil Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Soap Oil Filling Machine",
    "model": "TP-212-SOAP-OIL",
    "tagline": "The primary purpose of a Soap Oil Filling Machine is to automate the filling process for soap oil and similar liquid products, ensuring precise filling, minimizing product wastage, increasing production efficiency, and maintaining consistent packaging quality.",
    "description": "A Soap Oil Filling Machine is an automatic or semi-automatic liquid filling system designed to accurately fill soap oil, liquid soaps, detergents, shampoos, and other viscous or free-flowing liquids into bottles, cans, jars, and containers. The machine uses piston, gear pump, or servo filling technology to ensure high filling accuracy, hygienic operation, and consistent output. It is widely used in cosmetic, FMCG, chemical, and personal care industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Containers/hr",
    "speed": "Up to 80 Containers/min (Depending on Product & Container Size)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC & Touch Screen Control",
      "Servo Driven Filling",
      "High Filling Accuracy",
      "No Drip Filling Nozzle",
      "SS304/SS316 Contact Parts",
      "Automatic Bottle Indexing",
      "Adjustable Filling Volume",
      "Multiple Container Compatibility"
    ],
    "applications": [
      "Soap Oil",
      "Liquid Soap",
      "Hand Wash",
      "Hand Sanitizer",
      "Shampoo",
      "Hair Oil"
    ],
    "imageUrl": "http://api.technopac.net/files/1788175173131.png",
    "images": [
      "http://api.technopac.net/files/1788175173131.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-211",
    "name": "TIN Labeling Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "TIN Labeling Machine",
    "model": "TP-211-TIN-LABE",
    "tagline": "The primary purpose of a TIN Labeling Machine is to automate the labeling process by accurately applying labels onto tin containers. It improves packaging appearance, enhances brand visibility, ensures product traceability, reduces manual labor, and increases production efficiency.",
    "description": "A TIN Labeling Machine is an automatic or semi-automatic labeling system designed to accurately apply self-adhesive labels onto tin containers, metal cans, paint tins, edible oil tins, and other cylindrical or rectangular metal containers. The machine ensures precise label placement, wrinkle-free application, and high-speed operation, making it ideal for food, beverage, chemical, pharmaceutical, paint, and FMCG industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Containers/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Edible Oil Tins",
      "Ghee Tins",
      "Vanaspati Tins",
      "Paint Tins",
      "Lubricant Oil Tins",
      "Grease Tins",
      "Chemical Tins",
      "Adhesive Tins"
    ],
    "applications": [
      "Edible Oil Tins",
      "Ghee Tins",
      "Vanaspati Tins",
      "Paint Tins",
      "Lubricant Tins",
      "Grease Tins"
    ],
    "imageUrl": "http://api.technopac.net/files/1788332503136.png",
    "images": [
      "http://api.technopac.net/files/1788332503136.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-208",
    "name": "Rice Powder Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Rice Powder Packing Machine",
    "model": "TP-208-RICE-POW",
    "tagline": "The primary purpose of a Rice Powder Packing Machine is to automate the packaging of rice powder and similar fine powders with high accuracy, consistent weight, hygienic handling, and secure sealing. It improves productivity, minimizes product wastage, reduces labor costs, and extends product shelf life.",
    "description": "A Rice Powder Packing Machine is an automatic packaging system designed to accurately weigh, fill, and seal rice flour and other fine powder products into pouches or bags. The machine uses an auger filling system to ensure dust-free, precise, and hygienic packaging. It is widely used in food processing, flour mills, FMCG, and food ingredient manufacturing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "2,000 – 5,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic weighing",
      "High-speed packing",
      "PLC & Touch Screen Control",
      "Servo Driven System",
      "Accurate Filling",
      "Nitrogen Flushing (Optional)",
      "Batch Coding Compatible",
      "SS304 Food Grade Construction"
    ],
    "applications": [
      "Rice Powder",
      "Rice Flour",
      "Wheat Flour (Atta)",
      "Maida",
      "Ragi Flour",
      "Millet Flour"
    ],
    "imageUrl": "http://api.technopac.net/files/1788259810196.jpg",
    "images": [
      "http://api.technopac.net/files/1788259810196.jpg",
      "http://api.technopac.net/files/1788259810200.jpg",
      "http://api.technopac.net/files/1788259810201.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-207",
    "name": "Sambhar / Rasam / Kesari Packaging Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Sambhar / Rasam / Kesari Packaging Machine",
    "model": "TP-207-SAMBHAR-",
    "tagline": "The primary purpose of a Sambhar / Rasam / Kesari Packaging Machine is to automate the weighing, filling, and sealing of ready-to-cook food products into pouches, ensuring consistent pack weight, extended shelf life, reduced product wastage, and attractive retail packaging.",
    "description": "A Sambhar / Rasam / Kesari Packaging Machine is an automatic packaging system designed to accurately fill and seal powdered, granular, or semi-liquid food products into pouches. It is ideal for packaging instant food mixes such as sambhar powder, rasam powder, kesari mix, and similar ready-to-cook products. The machine ensures hygienic packaging, accurate filling, excellent sealing quality, and high production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1,000 – 2,000 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic weighing",
      "High-speed packing",
      "PLC & Touch Screen Control",
      "Servo Driven System",
      "Accurate Filling",
      "Nitrogen Flushing (Optional)",
      "Batch Coding Compatible",
      "SS304 Food Grade Construction"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788852759839.png",
    "images": [
      "http://api.technopac.net/files/1788852759839.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-206",
    "name": "Grocery Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Grocery Packing Machine",
    "model": "TP-206-GROCERY-",
    "tagline": "The primary purpose of a Grocery Packing Machine is to automate the packaging process for grocery products by accurately weighing, filling, and sealing them into various packaging formats. It helps improve productivity, reduce labor costs, minimize product wastage, ensure hygienic packaging, and enhance product shelf life and presentation.",
    "description": "A Grocery Packing Machine is an automatic or semi-automatic packaging system designed to accurately weigh, fill, and seal a wide range of grocery products into pouches, bags, or containers. It is suitable for packing free-flowing granules, powders, pulses, grains, dry fruits, spices, and other grocery items with high speed and precision. The machine improves packaging efficiency, maintains hygiene, and ensures consistent product weight and attractive packaging for retail and wholesale markets.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 Packs/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic weighing",
      "High-speed packing",
      "PLC & Touch Screen Control",
      "Servo Driven System",
      "Accurate Filling",
      "Nitrogen Flushing (Optional)",
      "Batch Coding Compatible",
      "SS304 Food Grade Construction"
    ],
    "applications": [
      "Rice",
      "Wheat",
      "Pulses",
      "Lentils",
      "Sugar",
      "Salt"
    ],
    "imageUrl": "http://api.technopac.net/files/1788259478196.jpg",
    "images": [
      "http://api.technopac.net/files/1788259478196.jpg",
      "http://api.technopac.net/files/1788259478198.jpg",
      "http://api.technopac.net/files/1788259478199.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-205",
    "name": "Semi Automatic Ghee Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Semi Automatic Ghee Filling Machine",
    "model": "TP-205-SEMI-AUT",
    "tagline": "Used to accurately fill ghee and other viscous liquid products into containers while improving productivity, reducing manual effort, and maintaining consistent fill volumes with hygienic operation.",
    "description": "A Semi Automatic Ghee Filling Machine is a precision filling solution designed for accurately filling ghee, butter oil, and other viscous liquid products into bottles, jars, tins, and containers with operator assistance. It is ideal for small- and medium-scale dairy and food processing industries, offering hygienic operation, consistent filling accuracy, and minimal product wastage.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 90 Containers/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "Pneumatic Control / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "3-Head Servo/Piston Filling System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5%)",
      "Anti-Drip Filling Nozzles",
      "No Bottle–No Fill System",
      "Automatic Bottle Indexing",
      "Heated Product Hopper & Jacketed Tank (Optional)",
      "Suitable for Hot Filling"
    ],
    "applications": [
      "Dairy",
      "Food Processing",
      "Edible Oil",
      "Cosmetic Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788172566108.jpeg",
    "images": [
      "http://api.technopac.net/files/1788172566108.jpeg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-204",
    "name": "Automatic Ghee Filling Machine (3 Head)",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Automatic Ghee Filling Machine (3 Head)",
    "model": "TP-204-AUTOMATI",
    "tagline": "Used to automatically fill ghee and other viscous liquid products into containers with high accuracy, increased output, and consistent fill levels while maintaining food-grade hygiene standards.",
    "description": "An Automatic Ghee Filling Machine (3 Head) is a high-speed filling system designed to accurately fill ghee, butter oil, and other viscous liquid products into bottles, jars, tins, and containers using three filling heads simultaneously. The machine ensures precise filling, hygienic operation, minimal product wastage, and increased production efficiency. It is widely used in dairy, food processing, and edible oil industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 90 Containers/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "3-Head Servo/Piston Filling System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5%)",
      "Anti-Drip Filling Nozzles",
      "No Bottle–No Fill System",
      "Automatic Bottle Indexing",
      "Heated Product Hopper & Jacketed Tank (Optional)",
      "Suitable for Hot Filling"
    ],
    "applications": [
      "Dairy",
      "Food Processing",
      "Edible Oil",
      "Cosmetic Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788172368828.jpeg",
    "images": [
      "http://api.technopac.net/files/1788172368828.jpeg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-203",
    "name": "Heat Shrink Tunnel",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Heat Shrink Tunnel",
    "model": "TP-203-HEAT-SHR",
    "tagline": "Used to shrink heat-shrinkable films tightly around products, providing secure packaging, product protection, tamper evidence, improved appearance, and easier transportation.",
    "description": "A Heat Shrink Tunnel is an industrial packaging machine designed to apply uniform heat to shrink film tightly around products, creating secure, tamper-evident, and attractive packaging. It is commonly used with L-Sealers, Sleeve Wrapping Machines, and Automatic Shrink Wrapping Machines to provide professional packaging for a wide range of products. The machine ensures excellent shrink quality, improved product protection, and enhanced shelf appeal.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 3,000 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Temperature Controller / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Hot Air Circulation System",
      "Adjustable Tunnel Temperature",
      "Variable Speed Conveyor",
      "Stainless Steel Conveyor Rollers/Mesh Belt",
      "Digital Temperature Controller",
      "Heavy-Duty Insulated Tunnel",
      "Energy Efficient Heating Elements",
      "Uniform Shrink Wrapping"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Cosmetic",
      "FMCG",
      "Industrial Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785491398452.png",
    "images": [
      "http://api.technopac.net/files/1785491398452.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-202",
    "name": "Rasamalai Packing Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Rasamalai Packing Machine",
    "model": "TP-202-RASAMALA",
    "tagline": "Used to accurately fill Rasamalai pieces along with sweetened milk into containers, ensuring hygienic packaging, consistent product quantity, leak-proof sealing, and high production efficiency.",
    "description": "A Rasamalai Packing Machine is an automatic filling and sealing machine specially designed for hygienically filling Rasamalai and similar dairy desserts into cups, tubs, trays, or containers. The machine accurately dispenses both the Rasamalai pieces and sweetened milk (Rabri) while maintaining product integrity, ensuring consistent filling, leak-proof sealing, and extended shelf life. It is widely used in dairy processing and sweet manufacturing industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Cup/Tray Filling & Sealing",
      "Rotary Indexing System",
      "Servo Driven Filling System",
      "PLC & HMI Touch Screen Control",
      "High Filling Accuracy (±0.5–1%)",
      "Automatic Cup Feeding",
      "Rasamalai Piece & Syrup Filling",
      "No Cup–No Fill System"
    ],
    "applications": [
      "Dairy Processing",
      "Sweet Manufacturing",
      "Food Processing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785489907691.png",
    "images": [
      "http://api.technopac.net/files/1785489907691.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-201",
    "name": "Camphor Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Camphor Packing Machine",
    "model": "TP-201-CAMPHOR-",
    "tagline": "Used to automatically weigh, fill, and seal camphor products into pouches with high accuracy, ensuring product freshness, reduced wastage, attractive packaging, and increased production efficiency.",
    "description": "A Camphor Packing Machine is an automatic packaging machine designed to accurately weigh, fill, and seal camphor tablets, camphor cubes, camphor balls, or camphor powder into pouches. The machine ensures high-speed packaging, precise weighing, airtight sealing, and hygienic operation, making it ideal for manufacturers of pooja products, incense products, and FMCG goods.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 150 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Servo Driven System",
      "Vertical Form Fill Seal (VFFS) Technology",
      "PLC & HMI Touch Screen Control",
      "Automatic Feeding & Counting (Optional)",
      "High-Speed Packing",
      "Photoelectric Film Tracking",
      "High Sealing Accuracy",
      "Date Coding Integration"
    ],
    "applications": [
      "Pooja Products",
      "FMCG",
      "Religious Products",
      "Aromatic Products"
    ],
    "imageUrl": "http://api.technopac.net/files/1785486876100.png",
    "images": [
      "http://api.technopac.net/files/1785486876100.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-200",
    "name": "Automatic Rotary Type Cup Filling & Sealing Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Automatic Rotary Type Cup Filling & Sealing Machine",
    "model": "TP-200-AUTOMATI",
    "tagline": "Used to automatically fill and seal pre-formed cups with high accuracy, ensuring hygienic packaging, consistent product quantity, attractive presentation, and improved production efficiency.",
    "description": "An Automatic Rotary Type Cup Filling & Sealing Machine is a fully automated packaging system designed to fill and seal pre-formed cups with liquids, semi-liquids, powders, granules, or paste products. The rotary indexing mechanism ensures continuous, high-speed production with precise filling, hygienic operation, and leak-proof sealing. It is widely used in the dairy, food, beverage, pharmaceutical, and cosmetic industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Cups/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rotary Indexing System",
      "Automatic Cup Feeding",
      "Automatic Filling",
      "Foil Placement & Heat Sealing",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "Nitrogen Flushing (Optional)",
      "High Filling Accuracy (±0.5–1%)"
    ],
    "applications": [
      "Dairy",
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Cosmetic Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785486227492.png",
    "images": [
      "http://api.technopac.net/files/1785486227492.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-199",
    "name": "Multi Head Weighing with Form Filling Sealing Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Multi Head Weighing with Form Filling Sealing Machine",
    "model": "TP-199-MULTI-HE",
    "tagline": "Used for high-speed, accurate weighing and automatic pouch packaging of granules and solid products, ensuring consistent pack weight, superior sealing quality, and increased production efficiency.",
    "description": "A Multi Head Weighing with Form Fill Seal (FFS) Machine is a fully automatic packaging system that combines a multihead weigher with a Form Fill Seal (FFS) machine to accurately weigh, fill, and seal products into pouches. It is ideal for high-speed packaging of granules, snacks, dry fruits, frozen foods, and other free-flowing products. The system delivers exceptional weighing accuracy, high productivity, and attractive packaging with minimal product wastage.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi Head Weigher Integration (10/14 Head)",
      "Vertical Form Fill Seal (VFFS) Machine",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "High-Speed & High-Accuracy Weighing (±0.2–0.5 g)",
      "Automatic Bag Forming",
      "Filling & Sealing",
      "Photoelectric Film Tracking"
    ],
    "applications": [
      "Food",
      "FMCG",
      "Pharmaceutical",
      "Chemical",
      "Agriculture Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785485246761.png",
    "images": [
      "http://api.technopac.net/files/1785485246761.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-198",
    "name": "Salt Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Salt Packing Machine",
    "model": "TP-198-SALT-PAC",
    "tagline": "Used to accurately weigh, fill, and seal salt into pouches of various sizes while ensuring high production efficiency, consistent pack weight, and superior sealing quality.",
    "description": "A Salt Packing Machine is an automatic packaging machine designed for accurate weighing, filling, and sealing of edible salt and industrial salt into pouches. It ensures high-speed packaging with precise weight control, minimal product wastage, and hygienic operation. The machine is widely used in food processing, FMCG, and chemical industries for packaging free-flowing salt products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "Volumetric Cup Filler / Linear Weigher Compatible",
      "High Filling Accuracy (±0.5–1%)",
      "Automatic Pouch Forming",
      "Filling & Sealing",
      "Photoelectric Film Tracking",
      "Nitrogen Flushing (Optional)"
    ],
    "applications": [
      "Food",
      "FMCG",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785484753252.png",
    "images": [
      "http://api.technopac.net/files/1785484753252.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-197",
    "name": "Semi Automatic Liquid Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Semi Automatic Liquid Filling Machine",
    "model": "TP-197-SEMI-AUT",
    "tagline": "Used to accurately fill liquid products into containers while improving productivity, reducing manual effort, and ensuring consistent fill volumes with hygienic operation.",
    "description": "A Semi Automatic Liquid Filling Machine is a versatile filling solution designed to accurately dispense liquids into bottles, jars, cans, and containers with operator assistance. It is suitable for filling low, medium, and high-viscosity liquids with high precision and minimal product wastage. The machine is widely used in food, pharmaceutical, cosmetic, chemical, and beverage industries for small to medium-scale production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 1,200 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V AC, 50 Hz",
    "controlSystem": "Pneumatic Control / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "neumatic Piston Filling System",
      "Volumetric Filling Technology",
      "High Filling Accuracy (±0.5–1%)",
      "Adjustable Filling Volume",
      "Anti-Drip Nozzle",
      "Foot Pedal & Auto Mode Operation",
      "Stainless Steel SS304/SS316 Contact Parts",
      "Food Grade Construction"
    ],
    "applications": [
      "Food",
      "Beverage",
      "Pharmaceutical",
      "Cosmetic",
      "Chemical Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1785483812776.png",
    "images": [
      "http://api.technopac.net/files/1785483812776.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-196",
    "name": "CSM Machine-Liquid Sealing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "CSM Machine-Liquid Sealing Machine",
    "model": "TP-196-CSM-MACH",
    "tagline": "Used to create strong, leak-proof, and airtight seals for liquid-filled pouches, ensuring product safety, extended shelf life, and attractive packaging with high production efficiency.",
    "description": "A CSM (Continuous Sealing Machine) – Liquid Sealing Machine is a high-performance packaging machine designed to securely seal liquid-filled pouches with leak-proof, airtight seals. It is ideal for packaging products such as milk, juices, edible oils, sauces, shampoos, detergents, and other liquid or semi-liquid products. The machine ensures strong sealing, high production speed, and consistent packaging quality while maintaining hygiene standards.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "15 – 40 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "Digital Temperature Controller / PLC (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous Band Sealing Technology",
      "Horizontal/Vertical Sealing",
      "Temperature Controlled Sealing System",
      "Digital Temperature Controller",
      "Conveyor with Adjustable Speed",
      "Stainless Steel SS304 Construction",
      "Leak-Proof Heat Sealing",
      "Heavy-Duty Gear Motor"
    ],
    "applications": [
      "Sealing Liquid",
      "Semi-Liquid",
      "and Paste Products"
    ],
    "imageUrl": "http://api.technopac.net/files/1785483033428.png",
    "images": [
      "http://api.technopac.net/files/1785483033428.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-195",
    "name": "Pickle Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Pickle Filling Machine",
    "model": "TP-195-PICKLE-F",
    "tagline": "Used to accurately fill pickle products with solid chunks and liquid into containers, ensuring uniform quantity, hygienic packaging, and increased production efficiency.",
    "description": "A Pickle Filling Machine is a specialized filling system designed to accurately fill pickle products containing solids and liquids into bottles, jars, cans, or containers. It is capable of handling pickle pieces along with oil, brine, or vinegar while maintaining hygiene, consistent filling, and minimal product wastage. The machine is widely used in food processing industries for high-speed and reliable pickle packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "15 – 100 Containers/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Servo Driven Filling System",
      "PLC & HMI Touch Screen Control",
      "SS304/SS316 Contact Parts",
      "High Filling Accuracy (±0.5–1%)",
      "Anti-Drip Filling Nozzle",
      "Chunk & Liquid Filling Capability",
      "No Container–No Fill System",
      "Automatic Bottle/Jar Indexing"
    ],
    "applications": [
      "Food Processing and Pickle Manufacturing Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788172029730.jpeg",
    "images": [
      "http://api.technopac.net/files/1788172029730.jpeg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-194",
    "name": "Granule Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Granule Packing Machine",
    "model": "TP-194-GRANULE-",
    "tagline": "Used for accurately weighing and packaging granular products into pouches with high speed, consistent weight, excellent sealing quality, and minimal product wastage.",
    "description": "A Granule Packing Machine is an automatic packaging machine designed to accurately weigh, fill, and seal free-flowing granular products into pouches. It is widely used in food, pharmaceutical, agricultural, chemical, and FMCG industries for high-speed, hygienic, and consistent packaging. The machine ensures precise filling, minimizes product wastage, and enhances production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric Cup Filler / Linear Weigher / Multihead Weigher Integration",
      "PLC & HMI Touch Screen Control",
      "Servo Driven System",
      "High Filling Accuracy (±0.5–1%)",
      "Automatic Pouch Forming",
      "Filling & Sealing",
      "Photoelectric Film Tracking",
      "Nitrogen Flushing (Optional)"
    ],
    "applications": [
      "Food",
      "Pharmaceutical",
      "Chemical",
      "Agriculture",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788259246758.jpg",
    "images": [
      "http://api.technopac.net/files/1788259246758.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-193",
    "name": "3 Axis Machine",
    "categorySlug": "industrial-machine",
    "categoryName": "Industrial Machine",
    "subCategoryName": "3 Axis Machine",
    "model": "TP-193-3-AXIS-M",
    "tagline": "Used for precision machining of components by performing milling, drilling, tapping, slotting, engraving, contouring, and cutting operations with high accuracy, productivity, and repeatability.",
    "description": "A 3 Axis Machine is a CNC (Computer Numerical Control) machining center designed to perform precision cutting, drilling, milling, engraving, and shaping operations on a workpiece by moving along three linear axes—X (left/right), Y (front/back), and Z (up/down). It is widely used in manufacturing industries for producing high-precision components with excellent repeatability and surface finish. The machine is suitable for machining metals, plastics, wood, composites, and engineering materials.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 500 Components",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "415V AC, 50 Hz",
    "controlSystem": "Siemens / FANUC / Mitsubishi / Syntec",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "3-Axis CNC Machining Center",
      "High Precision Linear Motion",
      "Servo Motor Driven",
      "PLC/CNC Controller",
      "Automatic Tool Changer (ATC) (Optional)",
      "Rigid Machine Structure",
      "High-Speed Spindle",
      "Ball Screw Drive"
    ],
    "applications": [
      "Milling",
      "Drilling",
      "Tapping",
      "Engraving",
      "Slotting",
      "Contouring"
    ],
    "imageUrl": "http://api.technopac.net/files/1788432910079.png",
    "images": [
      "http://api.technopac.net/files/1788432910079.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-192",
    "name": "HFFS Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "HFFS machine",
    "model": "TP-192-HFFS-MAC",
    "tagline": "Used to automatically form, fill, and seal pouches in a single operation, ensuring high-speed production, accurate filling, reduced material wastage, and superior packaging quality.",
    "description": "A Horizontal Form Fill Seal (HFFS) Machine is a fully automatic packaging machine designed to form pouches from roll stock film, fill them with products, and seal them in a continuous horizontal process. It is ideal for packaging solid, liquid, paste, powder, and granule products with high speed, accuracy, and attractive pack presentation. HFFS machines are widely used in food, pharmaceutical, cosmetic, and consumer goods industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 250 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Horizontal Form Fill Seal (HFFS) Technology",
      "Servo Driven System",
      "PLC & HMI Touch Screen Control",
      "High-Speed Packaging",
      "Premade Pouch & Horizontal Pouch Formation",
      "Three-Side/Four-Side Seal",
      "Center Seal",
      "Zipper Pouch Compatible (Optional)"
    ],
    "applications": [
      "Food",
      "Pharmaceutical",
      "Cosmetic",
      "Chemical",
      "FMCG Industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1788243634114.jpg",
    "images": [
      "http://api.technopac.net/files/1788243634114.jpg",
      "http://api.technopac.net/files/1788243634115.jpg",
      "http://api.technopac.net/files/1788243634116.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-191",
    "name": "Grinder",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Grinder",
    "model": "TP-191-GRINDER",
    "tagline": "Used to grind raw materials into fine powder or uniform particles for further processing, mixing, packaging, or direct use while ensuring consistent quality and high production efficiency.  Applications",
    "description": "A Grinder is an industrial processing machine designed to reduce the size of raw materials into fine powder or uniform granules. It is widely used in food processing, pharmaceutical, chemical, and agricultural industries for grinding spices, grains, herbs, pulses, and various other materials. The machine delivers consistent particle size, high productivity, and hygienic operation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 2,000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC Optional / Manual Control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Stainless Steel SS304/SS316 Construction",
      "High-Speed Grinding",
      "Hammer Mill/Pulverizer Technology",
      "Low Heat Generation",
      "Adjustable Mesh Size",
      "Dust-Free Operation (Optional)",
      "Cyclone Separator (Optional)",
      "PLC Control (Optional)"
    ],
    "applications": [
      "Grinding spices",
      "grains",
      "herbs",
      "pulses",
      "chemicals",
      "pharmaceutical powders"
    ],
    "imageUrl": "http://api.technopac.net/files/1788519432632.jpg",
    "images": [
      "http://api.technopac.net/files/1788519432632.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-190",
    "name": "Blender",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Blender",
    "model": "TP-190-BLENDER-",
    "tagline": "The primary purpose of a Blender is to ensure uniform mixing of multiple ingredients into a homogeneous blend. It improves product consistency, reduces mixing time, minimizes material segregation, and enhances production efficiency while maintaining product quality.",
    "description": "A Blender is an industrial mixing machine designed to uniformly blend dry powders, granules, and free-flowing materials to achieve a consistent and homogeneous mixture. It is widely used in the food, pharmaceutical, nutraceutical, chemical, cosmetic, and feed industries for mixing ingredients without affecting their physical properties. Depending on the application, blenders are available in Ribbon Blender, Paddle Blender, V-Blender, Double Cone Blender, and Bin Blender configurations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 5000 kg/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen (Optional)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Ribbon/Paddle Blender",
      "SS304/SS316 Construction",
      "Uniform Mixing",
      "Batch Mixing Operation",
      "Variable Speed Drive",
      "PLC Control (Optional)",
      "Food Grade Design",
      "Low Maintenance"
    ],
    "applications": [
      "Turmeric Powder",
      "Chilli Powder",
      "Coriander Powder",
      "Garam Masala",
      "Curry Powder",
      "Spice Mixes"
    ],
    "imageUrl": "http://api.technopac.net/files/1785233717968.jpg",
    "images": [
      "http://api.technopac.net/files/1785233717968.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-189",
    "name": "Pouch Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Pouch Packing Machine",
    "model": "TP-189-POUCH-PA",
    "tagline": "The primary purpose of a Pouch Packing Machine is to automate the packaging process by accurately filling products into pouches and sealing them securely. It improves production efficiency, minimizes product wastage, ensures consistent package quality, extends product shelf life, reduces labor costs, and provides attractive, tamper-proof packaging for retail and industrial applications.",
    "description": "A Pouch Packing Machine is an automatic packaging system designed to accurately fill and seal products into flexible pouches. It can handle powders, granules, liquids, pastes, and solid products using various pouch styles such as pillow pouches, center-seal pouches, three-side seal, four-side seal, stand-up pouches, and zipper pouches. These machines are widely used in food, beverage, pharmaceutical, chemical, cosmetic, and FMCG industries for high-speed, hygienic, and reliable packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "Stainless Steel SS304",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vertical/Horizontal Form Fill Seal (VFFS/HFFS)",
      "Servo Driven System",
      "PLC & HMI Control",
      "High Accuracy Filling",
      "Multi-Head/Linear Weigher Compatible",
      "Auger Filling Compatible",
      "Liquid Filling Compatible",
      "Center Seal/Three Side Seal/Four Side Seal"
    ],
    "applications": [
      "Spices (Turmeric Powder",
      "Chilli Powder",
      "Coriander Powder",
      "Garam Masala) Rice",
      "Wheat",
      "Pulses"
    ],
    "imageUrl": "http://api.technopac.net/files/1788518259874.jpg",
    "images": [
      "http://api.technopac.net/files/1788518259874.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-188",
    "name": "Manual Bagging",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Manual bagging",
    "model": "TP-188-MANUAL-B",
    "tagline": "Used to accurately fill powders, granules, and free-flowing materials into bags while reducing product wastage, minimizing operator effort, and improving packaging consistency.",
    "description": "A Manual Bagging Machine is a semi-automatic packaging solution designed to assist operators in filling bulk materials into bags with improved accuracy and efficiency. The machine typically consists of a bag holding mechanism, filling chute, and weighing system, allowing operators to manually position the bag while the machine dispenses the required quantity of product. It is ideal for low- to medium-volume production where flexibility and cost-effectiveness are important.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 300 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Manual Weighing",
      "Heavy Duty Structure",
      "Easy Operation",
      "Cost-Effective Solution",
      "Suitable for Open Mouth Bags"
    ],
    "applications": [
      "Rice and grains",
      "Pulses and cereals",
      "Flour and sugar",
      "Seeds and fertilizers",
      "Animal feed",
      "Cement and construction materials"
    ],
    "imageUrl": "http://api.technopac.net/files/1785126676200.jpg",
    "images": [
      "http://api.technopac.net/files/1785126676200.jpg",
      "http://api.technopac.net/files/1785126676265.jpg",
      "http://api.technopac.net/files/1785126676448.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-187",
    "name": "Roller Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Roller conveyor",
    "model": "TP-187-ROLLER-C",
    "tagline": "Used to transport packaged or semi-finished products smoothly and efficiently between different stages of production, packaging, inspection, and storage while reducing manual labor and improving operational productivity.",
    "description": "A Roller Conveyor is a material handling system designed to transport cartons, boxes, cans, drums, pallets, and other flat-bottomed products efficiently from one processing or packaging station to another. It consists of a series of rollers mounted within a frame, allowing products to move either manually (gravity-driven) or automatically (motorized). Roller conveyors improve workflow, reduce manual handling, and increase production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 3000 Units/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC Compatible / VFD Optional",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Gravity Roller Conveyor",
      "Motorized Conveyor",
      "Mild Steel/Stainless Steel Construction",
      "Adjustable Height",
      "Heavy Duty Rollers"
    ],
    "applications": [
      "Conveying cartons",
      "boxes",
      "cans",
      "drums",
      "pallets",
      "and packaged products"
    ],
    "imageUrl": "http://api.technopac.net/files/1785126590952.jpg",
    "images": [
      "http://api.technopac.net/files/1785126590952.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-186",
    "name": "Bucket elevator",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Bucket elevator",
    "model": "TP-186-BUCKET-E",
    "tagline": "Used to efficiently and hygienically elevate bulk materials vertically while minimizing product damage, reducing manual handling, and ensuring a continuous supply of material to downstream equipment.",
    "description": "A Bucket Elevator is a vertical conveying system used to transport bulk materials such as powders, granules, flakes, and small lumps from a lower level to a higher level. It consists of a series of buckets attached to a belt or chain that continuously lifts the material and discharges it at the desired height. Bucket elevators are commonly integrated with packaging, processing, and weighing systems to ensure a continuous and automated material flow.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 3000 Units/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC Compatible / VFD Optional",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Gravity Roller Conveyor",
      "Motorized Conveyor",
      "Mild Steel/Stainless Steel Construction",
      "Adjustable Height",
      "Heavy Duty Rollers"
    ],
    "applications": [
      "Vertical conveying of powders",
      "granules",
      "snacks",
      "grains",
      "seeds",
      "and other bulk materials"
    ],
    "imageUrl": "http://api.technopac.net/files/1784980019527.jpg",
    "images": [
      "http://api.technopac.net/files/1784980019527.jpg",
      "http://api.technopac.net/files/1784980021981.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-185",
    "name": "Pouch Inserting Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Pouch Inserting Machine",
    "model": "TP-185-POUCH-IN",
    "tagline": "Used to automatically insert filled pouches into cartons or other packaging containers, ensuring accurate product placement, increased packaging speed, reduced labor costs, and consistent package quality.",
    "description": "A Pouch Inserting Machine is an automatic packaging machine designed to accurately insert flexible pouches into cartons, boxes, trays, or other secondary packaging containers. It automates the loading process, ensuring high-speed, precise placement while reducing manual handling and improving packaging efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Up to 120 Pouches/min (depending on pouch size and configuration)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "500 – 5000 kg/Hour"
    ],
    "applications": [
      "Food pouches",
      "spice pouches",
      "snack pouches",
      "milk powder pouches",
      "coffee pouches",
      "tea pouches"
    ],
    "imageUrl": "http://api.technopac.net/files/1784979446176.jpg",
    "images": [
      "http://api.technopac.net/files/1784979446176.jpg",
      "http://api.technopac.net/files/1784979446195.jpg",
      "http://api.technopac.net/files/1784979446201.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-184",
    "name": "Carton Sealer",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Carton sealer",
    "model": "TP-184-CARTON-S",
    "tagline": "Used to automatically seal filled cartons for safe storage, handling, and transportation, ensuring uniform sealing quality and increased packaging productivity.",
    "description": "A Carton Sealer is an automatic or semi-automatic packaging machine designed to seal corrugated cartons using adhesive tape or hot melt glue. It provides fast, consistent, and secure carton sealing, improving packaging efficiency while reducing manual labor and ensuring safe transportation of packaged products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "600 – 1800 Cartons/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI (Automatic Models)",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Top & Bottom Tape Sealing",
      "Adjustable Carton Width & Height",
      "Side Belt Drive",
      "Continuous Operation",
      "Heavy Duty Frame"
    ],
    "applications": [
      "Food products",
      "beverages",
      "pharmaceuticals",
      "cosmetics",
      "FMCG products",
      "edible oils"
    ],
    "imageUrl": "http://api.technopac.net/files/1788328431504.png",
    "images": [
      "http://api.technopac.net/files/1788328431504.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-183",
    "name": "Semi-auto Bagging",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Semi-auto bagging",
    "model": "TP-183-SEMI-AUT",
    "tagline": "Used to fill bags with controlled weight while maintaining accuracy and reducing material wastage, suitable for businesses requiring flexibility and moderate production output.",
    "description": "A Semi-Automatic Bagging Machine is a cost-effective packaging solution designed for accurate filling of powders and granules into bags with partial manual assistance. It combines precision weighing with operator-controlled bag placement, making it ideal for medium-scale production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "200 – 600 Bags/Hour",
    "speed": "4–10 bags/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC Based Weighing",
      "High Accuracy Load Cell",
      "Conveyor Compatible",
      "Low Maintenance",
      "Easy Operation",
      "Open Mouth Bag Filling"
    ],
    "applications": [
      "Food",
      "Agro",
      "Chemical",
      "Construction"
    ],
    "imageUrl": "http://api.technopac.net/files/1784973185460.jpg",
    "images": [
      "http://api.technopac.net/files/1784973185460.jpg",
      "http://api.technopac.net/files/1784973185479.jpg",
      "http://api.technopac.net/files/1784973185492.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-182",
    "name": "Induction Sealer",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Induction sealer",
    "model": "TP-182-INDUCTIO",
    "tagline": "Sealing Machine, Cap Sealing Machine, Induction Foil Sealing Machine, Packaging Machine",
    "description": "An Induction Sealer is an automatic or semi-automatic sealing machine that uses electromagnetic induction to hermetically seal containers with aluminum foil liners. It creates a tamper-evident, leak-proof, and airtight seal without direct contact or heat, helping to preserve product freshness and prevent contamination.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "600 – 3000 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI / Digital Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Non-Contact Foil Sealing",
      "Leak Proof Seal",
      "Tamper Evident Sealing",
      "Adjustable Conveyor Speed",
      "Stainless Steel Body"
    ],
    "applications": [
      "Used to create a secure",
      "leak-proof",
      "tamper-evident seal on bottles and containers",
      "extending product shelf life while preventing leakage",
      "contamination",
      "and product tampering."
    ],
    "imageUrl": "http://api.technopac.net/files/1788327685929.png",
    "images": [
      "http://api.technopac.net/files/1788327685929.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-180",
    "name": "Jumbo Bag Filling",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Jumbo bag filling",
    "model": "TP-180-JUMBO-BA",
    "tagline": "Used for filling large-capacity bags (500 kg – 2000 kg) efficiently while ensuring precise weight control, minimal material loss, and improved handling of bulk products.",
    "description": "A Jumbo Bag Filling Machine is a heavy-duty industrial system designed for filling bulk materials into large bags (FIBC/Jumbo bags) with high accuracy and efficiency. It is built to handle large volumes of powders, granules, and bulk solids in a safe and controlled manner.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "10–30 bags/hour",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230/415V AC",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Bulk Bag Filling",
      "Load Cell Weighing",
      "Dust-Free Filling",
      "Heavy Duty Frame",
      "Forklift Compatible",
      "FIBC/Jumbo Bag Support"
    ],
    "applications": [
      "Cement",
      "Chemical",
      "Agro",
      "Food Industry"
    ],
    "imageUrl": "http://api.technopac.net/files/1784973547404.jpg",
    "images": [
      "http://api.technopac.net/files/1784973547404.jpg",
      "http://api.technopac.net/files/1784973547418.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-179",
    "name": "Drum / Barrel Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Drum/barrel Filling Machine",
    "model": "TP-179-DRUM-BAR",
    "tagline": "Used for accurate, safe, and efficient filling of large-capacity drums and barrels while maintaining product consistency, reducing spillage, and increasing production productivity.",
    "description": "A Drum / Barrel Filling Machine is an automatic or semi-automatic liquid filling system designed to accurately fill large containers such as drums, barrels, and IBCs (Intermediate Bulk Containers) with liquid, semi-liquid, or viscous products. It ensures precise filling, minimizes product wastage, and improves operational efficiency through automated weighing or flow meter-based control.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "40 – 200 Drums/Hour",
    "speed": "Up to 40 Drums/Hour (depending on product and capacity)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz",
    "controlSystem": "PLC + HMI Touch Screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "High Accuracy Filling",
      "Load Cell Based Weighing",
      "Bottom-Up Filling",
      "Anti-Drip Nozzle",
      "Flameproof Model Available",
      "PLC Controlled"
    ],
    "applications": [
      "Edible oils",
      "lubricants",
      "chemicals",
      "paints",
      "solvents",
      "adhesives"
    ],
    "imageUrl": "http://api.technopac.net/files/1784975095751.jpg",
    "images": [
      "http://api.technopac.net/files/1784975095751.jpg",
      "http://api.technopac.net/files/1784975095760.jpg",
      "http://api.technopac.net/files/1784975095772.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-178",
    "name": "Can Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Can Filling Machine",
    "model": "TP-178-CAN-FILL",
    "tagline": "Used for efficient and accurate filling of cans to maintain uniform quantity, reduce wastage, and improve production speed in manufacturing lines.",
    "description": "A Can Filling Machine is an automated system designed to accurately fill liquids, semi-liquids, or granular products into cans with high precision and speed. It ensures hygienic and consistent filling suitable for industrial production",
    "priceEstimate": "Contact for Quotation",
    "capacity": "4 to 10 bags/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230/415V AC",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Load cell weighing system"
    ],
    "applications": [
      "Beverage",
      "FMCG",
      "Pharma",
      "Chemical"
    ],
    "imageUrl": "http://api.technopac.net/files/1784974344226.jpg",
    "images": [
      "http://api.technopac.net/files/1784974344226.jpg",
      "http://api.technopac.net/files/1784974344235.jpg",
      "http://api.technopac.net/files/1784974344241.jpg",
      "http://api.technopac.net/files/1784974393537.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-177",
    "name": "Automatic Cartoning Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Automatic Cartoning Machine",
    "model": "TP-177-AUTOMATI",
    "tagline": "To automate secondary packaging operations.",
    "description": "A fully automatic machine that inserts products into cartons and closes them.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 120 Cartons/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + Servo",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC Controlled",
      "Servo Driven",
      "Automatic Leaflet Insertion",
      "Barcode Printing Compatible",
      "Continuous Motion",
      "High-Speed Cartoning"
    ],
    "applications": [
      "Secondary Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785127715625.jpg",
    "images": [
      "http://api.technopac.net/files/1785127715625.jpg",
      "http://api.technopac.net/files/1785127715637.jpg",
      "http://api.technopac.net/files/1785127715647.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-176",
    "name": "Automatic Bottle Unscrambler Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Automatic Bottle Unscrambler Machine",
    "model": "TP-176-AUTOMATI",
    "tagline": "To eliminate manual bottle loading and improve automation.",
    "description": "A machine used to automatically orient and feed bottles to filling lines.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "40 – 250 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Bottle Feeding",
      "High-Speed Orientation",
      "PLC Control",
      "Stainless Steel Construction",
      "Low Bottle Changeover Time"
    ],
    "applications": [
      "Bottle Feeding"
    ],
    "imageUrl": "http://api.technopac.net/files/1785127837170.jpg",
    "images": [
      "http://api.technopac.net/files/1785127837170.jpg",
      "http://api.technopac.net/files/1785127837182.jpg",
      "http://api.technopac.net/files/1785127837191.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-175",
    "name": "Thermoforming Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Thermoforming Machine",
    "model": "TP-175-THERMOFO",
    "tagline": "To create attractive, tamper-proof, and hygienic packaging.",
    "description": "A packaging machine that forms containers from plastic film, fills products, and seals them in a continuous operation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 40 Cycles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vacuum Forming",
      "Servo Controlled",
      "Inline Cutting",
      "Custom Mold Design",
      "High-Speed Production"
    ],
    "applications": [
      "Thermoform Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785128015024.jpg",
    "images": [
      "http://api.technopac.net/files/1785128015024.jpg",
      "http://api.technopac.net/files/1785128015035.jpg",
      "http://api.technopac.net/files/1785128015050.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-174",
    "name": "Water Pack Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Water Pack Packing Machine",
    "model": "TP-174-WATER-PA",
    "tagline": "To produce economical and hygienic drinking water packs.",
    "description": "A high-speed packaging machine used for packing drinking water into plastic pouches.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 – 6000 Pouches/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Form-Fill-Seal Technology",
      "Leak-Proof Sealing",
      "SS304 Construction",
      "PLC Control",
      "Continuous Operation"
    ],
    "applications": [
      "Water Pouch Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785128122196.jpg",
    "images": [
      "http://api.technopac.net/files/1785128122196.jpg",
      "http://api.technopac.net/files/1785128122213.jpg",
      "http://api.technopac.net/files/1785128122298.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-173",
    "name": "Rotary Oil Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Rotary Oil Filling Machine",
    "model": "TP-173-ROTARY-O",
    "tagline": "To provide continuous high-speed filling with excellent accuracy.",
    "description": "A high-speed rotary filling machine designed for edible oils and viscous liquids.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 200 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rotary Filling System",
      "Servo Driven",
      "Anti-Drip Nozzles",
      "PLC Controlled",
      "High Filling Accuracy",
      "CIP Compatible"
    ],
    "applications": [
      "High-Speed Oil Filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1785128227912.jpg",
    "images": [
      "http://api.technopac.net/files/1785128227912.jpg",
      "http://api.technopac.net/files/1785128227979.jpg",
      "http://api.technopac.net/files/1785128228032.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-172",
    "name": "Petri Dish Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Petri Dish Filling Machine",
    "model": "TP-172-PETRI-DI",
    "tagline": "To automate the production of culture media plates with high accuracy and sterility.",
    "description": "A fully automatic machine designed for sterile filling of microbiological media into Petri dishes.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 – 6000 Dishes/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Sterile Filling",
      "Laminar Air Flow Compatible",
      "PLC Controlled",
      "High Accuracy Dosing",
      "Stainless Steel Construction",
      "GMP Compliant"
    ],
    "applications": [
      "Petri Dish Production"
    ],
    "imageUrl": "http://api.technopac.net/files/1785129229719.jpg",
    "images": [
      "http://api.technopac.net/files/1785129229719.jpg",
      "http://api.technopac.net/files/1785129229727.jpg",
      "http://api.technopac.net/files/1785129229734.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-171",
    "name": "Orientation Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Orientation Machine",
    "model": "TP-171-ORIENTAT",
    "tagline": "To eliminate manual feeding and improve production efficiency.",
    "description": "An automatic machine designed to orient and feed bottles, caps, containers, or components in the correct position for downstream operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "40 – 250 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Bottle Orientation",
      "Servo Controlled",
      "PLC Based System",
      "High-Speed Operation",
      "Low Changeover Time",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Product Orientation"
    ],
    "imageUrl": "http://api.technopac.net/files/1785129348402.jpg",
    "images": [
      "http://api.technopac.net/files/1785129348402.jpg",
      "http://api.technopac.net/files/1785129348404.jpg",
      "http://api.technopac.net/files/1785129348405.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-169",
    "name": "Oil Storage Tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Oil Storage Tank",
    "model": "TP-169-OIL-STOR",
    "tagline": "To safely store oils while maintaining product quality and hygiene.",
    "description": "A hygienic storage vessel used for storing edible oils and liquid food products before processing or packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 20,000 L",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304/SS316 Construction",
      "Food Grade Design",
      "Level Indicator",
      "Bottom Outlet Valve",
      "CIP Compatible",
      "Custom Capacity Available"
    ],
    "applications": [
      "Oil Storage"
    ],
    "imageUrl": "http://api.technopac.net/files/1785129510069.jpg",
    "images": [
      "http://api.technopac.net/files/1785129510069.jpg",
      "http://api.technopac.net/files/1785129510070.jpg",
      "http://api.technopac.net/files/1785129510071.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-168",
    "name": "Oil Pouch Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Oil Pouch Packing Machine",
    "model": "TP-168-OIL-POUC",
    "tagline": "and minimizing product wastage.",
    "description": "An automatic Form-Fill-Seal (FFS) machine designed for packaging edible oils and liquid products into flexible pouches.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 – 6000 Pouches/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Form-Fill-Seal Technology",
      "Servo Driven",
      "Leak-Proof Sealing",
      "PLC Controlled",
      "High Filling Accuracy",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Liquid Pouch Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785129592604.jpg",
    "images": [
      "http://api.technopac.net/files/1785129592604.jpg",
      "http://api.technopac.net/files/1785129592606.jpg",
      "http://api.technopac.net/files/1785129592607.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-167",
    "name": "Fully Automatic Bagging Machine",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Fully Automatic Bagging Machine",
    "model": "TP-167-FULLY-AU",
    "tagline": "To improve efficiency in bulk packaging operations.",
    "description": "Automated system for filling and sealing bags.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "600 – 1200 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Bag Feeding",
      "Automatic Weighing",
      "Bag Clamping",
      "Automatic Bag Stitching/Sealing",
      "PLC & HMI Control",
      "Load Cell Based Weighing",
      "Conveyor Integrated",
      "High Accuracy Filling"
    ],
    "applications": [
      "Bulk Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1788428881053.png",
    "images": [
      "http://api.technopac.net/files/1788428881053.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-166",
    "name": "Flow Wrap Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Flow wrap machine",
    "model": "TP-166-FLOW-WRA",
    "tagline": "To provide attractive and protective packaging.",
    "description": "Horizontal packaging machine for wrapping individual products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 to 200 packs/min",
    "speed": "30 – 600 Packs/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + Servo",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Horizontal wrapping system"
    ],
    "applications": [
      "Horizontal Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1785129956210.jpg",
    "images": [
      "http://api.technopac.net/files/1785129956210.jpg",
      "http://api.technopac.net/files/1785129956211.jpg",
      "http://api.technopac.net/files/1785302297937.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-165",
    "name": "Wet Wipes Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Wet Wipes Packing Machine",
    "model": "TP-165-WET-WIPE",
    "tagline": "To ensure hygienic packaging.",
    "description": "Automatic machine for packing wet wipes individually or in bulk.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 150 Packs/Minute",
    "speed": "50 – 300 Packs/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Folding & Packing",
      "Servo Controlled",
      "PLC & HMI",
      "Multi-Lane Available",
      "Easy Size Changeover",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Wet Wipes Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1789195826159.png",
    "images": [
      "http://api.technopac.net/files/1789195826159.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-164",
    "name": "Vacuum Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Vacuum Conveyor",
    "model": "TP-164-VACUUM-C",
    "tagline": "To provide dust-free material transfer.",
    "description": "A pneumatic conveying system that transfers powders and granules using vacuum.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 5000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Dust-Free Conveying",
      "Pneumatic Vacuum System",
      "Stainless Steel Construction",
      "Low Maintenance",
      "Food Grade Design",
      "Hopper Compatible"
    ],
    "applications": [
      "Powder Transfer"
    ],
    "imageUrl": "http://api.technopac.net/files/1785130116850.jpg",
    "images": [
      "http://api.technopac.net/files/1785130116850.jpg",
      "http://api.technopac.net/files/1785130116851.jpg",
      "http://api.technopac.net/files/1785130116852.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-163",
    "name": "Tissue Paper Machine",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Process Engineering Design",
    "model": "TP-163-TISSUE-P",
    "tagline": "To convert paper pulp into tissue products.",
    "description": "Machine for manufacturing tissue paper rolls and sheets.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "Up to 1200 m/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "High-Speed Production",
      "Automatic Rewinding",
      "Embossing Option",
      "Perforation System",
      "Low Power Consumption"
    ],
    "applications": [
      "Tissue Production"
    ],
    "imageUrl": "http://api.technopac.net/files/1785130742475.jpg",
    "images": [
      "http://api.technopac.net/files/1785130742475.jpg",
      "http://api.technopac.net/files/1785130742479.jpg",
      "http://api.technopac.net/files/1785130742486.jpg",
      "http://api.technopac.net/files/1785130742487.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-162",
    "name": "Tamarind Cake Hydraulic Press Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Tamarind Cake Hydraulic Press Machine",
    "model": "TP-162-TAMARIND",
    "tagline": "To achieve uniform shape and density.",
    "description": "Hydraulic machine used to compress tamarind into blocks or cakes.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 500 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Hydraulic Compression System",
      "Heavy Duty Frame",
      "High Pressure Pressing",
      "Adjustable Pressure",
      "Stainless Steel Contact Parts"
    ],
    "applications": [
      "Tamarind Block Making"
    ],
    "imageUrl": "http://api.technopac.net/files/1788519889367.jpg",
    "images": [
      "http://api.technopac.net/files/1788519889367.jpg",
      "http://api.technopac.net/files/1788519889369.jpg",
      "http://api.technopac.net/files/1788519889370.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-161",
    "name": "Tin Seaming Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Tin Seaming Machine",
    "model": "TP-161-TIN-SEAM",
    "tagline": "To preserve product freshness and shelf life.",
    "description": "Machine used for airtight sealing of metal cans.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "10 – 120 Cans/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Double Seam Technology",
      "Leak-Proof Seaming",
      "Adjustable Can Sizes",
      "Stainless Steel Construction",
      "High-Speed Operation"
    ],
    "applications": [
      "Can Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1789193197933.jpg",
    "images": [
      "http://api.technopac.net/files/1789193197933.jpg",
      "http://api.technopac.net/files/1789193197935.jpg",
      "http://api.technopac.net/files/1789193197936.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-160",
    "name": "PP Tray Making Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "PP Tray Making Machine",
    "model": "TP-160-PP-TRAY-",
    "tagline": "To produce trays for food and industrial packaging.",
    "description": "Thermoforming machine used for manufacturing plastic trays.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 3000 Trays/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PP Thermoforming Technology",
      "Servo Driven",
      "High-Speed Production",
      "Custom Tray Moulds",
      "PLC Controlled",
      "Food Grade Manufacturing"
    ],
    "applications": [
      "Tray Manufacturing"
    ],
    "imageUrl": "http://api.technopac.net/files/1788519606523.jpg",
    "images": [
      "http://api.technopac.net/files/1788519606523.jpg",
      "http://api.technopac.net/files/1788519606525.jpg",
      "http://api.technopac.net/files/1788519606526.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-159",
    "name": "Pasta Extruder",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Pasta Extruder",
    "model": "TP-159-PASTA-EX",
    "tagline": "To manufacture pasta of different shapes and sizes.",
    "description": "Machine designed for continuous pasta production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 1000 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Stainless Steel Construction",
      "Multiple Die Options",
      "Variable Speed Control",
      "Continuous Extrusion",
      "Food Grade Design",
      "Easy Cleaning"
    ],
    "applications": [
      "Pasta Production"
    ],
    "imageUrl": "http://api.technopac.net/files/1789195949106.png",
    "images": [
      "http://api.technopac.net/files/1789195949106.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-158",
    "name": "Namkeen Extruder",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Process Engineering Design",
    "model": "TP-158-NAMKEEN-",
    "tagline": "To create uniform snack shapes.",
    "description": "Machine used to produce various namkeen and snack products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 1000 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Manual / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multiple Namkeen Dies",
      "Continuous Extrusion",
      "Variable Speed Control",
      "Food Grade SS304 Construction",
      "Low Maintenance",
      "Easy Die Change"
    ],
    "applications": [
      "Snack Manufacturing"
    ],
    "imageUrl": "http://api.technopac.net/files/1788432122023.png",
    "images": [
      "http://api.technopac.net/files/1788432122023.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-156",
    "name": "Multi Track Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Multi Track Packing Machine",
    "model": "TP-156-MULTI-TR",
    "tagline": "To maximize production output.",
    "description": "High-speed packaging machine with multiple tracks for simultaneous pouch production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 600 Packs/Minute",
    "speed": "Up to 600 Pouches/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + Servo",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi-Lane Packing",
      "PLC & HMI Control",
      "Servo Driven",
      "Automatic Film Tracking",
      "High-Speed Operation",
      "Accurate Filling",
      "Date Coding Compatible"
    ],
    "applications": [
      "High-Speed Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1788258623112.jpg",
    "images": [
      "http://api.technopac.net/files/1788258623112.jpg",
      "http://api.technopac.net/files/1788258623114.jpg",
      "http://api.technopac.net/files/1788258623115.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-151",
    "name": "Steam Jacketed Kettle",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Steam Jacketed Kettle",
    "model": "TP-151-STEAM-JA",
    "tagline": "To provide uniform heating without product burning.",
    "description": "A steam-heated kettle used for cooking, mixing, and processing food products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 1000 L",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Manual / PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Steam Jacket Heating",
      "Tilting Mechanism",
      "Agitator Optional",
      "SS304/SS316 Construction",
      "Uniform Heating",
      "Energy Efficient"
    ],
    "applications": [
      "Cooking",
      "Mixing"
    ],
    "imageUrl": "http://api.technopac.net/files/1788160654026.png",
    "images": [
      "http://api.technopac.net/files/1788160654026.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-150",
    "name": "Fluid Bed Dryer (FBD)",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Fluid Bed Dryer (FBD)",
    "model": "TP-150-FLUID-BE",
    "tagline": "To achieve uniform and rapid drying of products.",
    "description": "A Fluid Bed Dryer is used to dry powders and granules by suspending them in a stream of heated air.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 500 kg/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Uniform Fluidized Drying",
      "PLC Controlled",
      "HEPA Filter System",
      "SS316 Contact Parts",
      "Fast Drying",
      "GMP Compliant",
      "Temperature Control"
    ],
    "applications": [
      "Pharmaceuticals",
      "food processing",
      "chemicals",
      "nutraceuticals."
    ],
    "imageUrl": "http://api.technopac.net/files/1788160313938.png",
    "images": [
      "http://api.technopac.net/files/1788160313938.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-149",
    "name": "Flavour Mixing Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Flavour Mixing Machine",
    "model": "TP-149-FLAVOUR-",
    "tagline": "Uniform flavour distribution.",
    "description": "High-efficiency mixer for blending flavours and additives.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 1000 kg/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Uniform Seasoning Mixing",
      "Ribbon/Paddle Mixing System",
      "SS304 Construction",
      "PLC Control (Optional)",
      "Variable Speed Drive",
      "Food Grade Design"
    ],
    "applications": [
      "Food",
      "beverage",
      "pharmaceutical industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1788159321683.png",
    "images": [
      "http://api.technopac.net/files/1788159321683.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-148",
    "name": "Flameproof Liquid Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Flameproof Liquid Filling Machine",
    "model": "TP-148-FLAMEPRO",
    "tagline": "Safe filling in hazardous environments.",
    "description": "Specialized filling machine designed for flammable liquids.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 120 Containers/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "ATEX/Flameproof Electrical Components",
      "Anti-Drip Nozzles",
      "Load Cell/Volumetric Filling",
      "PLC & HMI Control",
      "High Filling Accuracy",
      "Explosion-Proof Design"
    ],
    "applications": [
      "Solvents",
      "paints",
      "thinners",
      "chemicals."
    ],
    "imageUrl": "http://api.technopac.net/files/1789196114222.png",
    "images": [
      "http://api.technopac.net/files/1789196114222.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-147",
    "name": "Curd Cup Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Curd Cup Filling Machine",
    "model": "TP-147-CURD-CUP",
    "tagline": "To provide hygienic dairy packaging.",
    "description": "Automatic filling and sealing machine for curd and yogurt cups.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Cups/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Cup Feeding",
      "Volumetric Filling",
      "Foil Sealing",
      "Nitrogen Flushing (Optional)",
      "PLC Controlled",
      "Hygienic SS304 Construction"
    ],
    "applications": [
      "Curd",
      "yogurt",
      "flavored dairy products."
    ],
    "imageUrl": "http://api.technopac.net/files/1788258255771.jpg",
    "images": [
      "http://api.technopac.net/files/1788258255771.jpg",
      "http://api.technopac.net/files/1788258255773.jpg",
      "http://api.technopac.net/files/1788258255774.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-146",
    "name": "Brown Sugar Cube Hydraulic Pressing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Brown Sugar Cube Hydraulic Pressing Machine",
    "model": "TP-146-BROWN-SU",
    "tagline": "To compress brown sugar into uniform cubes.",
    "description": "Hydraulic press used for manufacturing sugar cubes.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 1000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Hydraulic Compression System",
      "High Density Cube Formation",
      "Stainless Steel Contact Parts",
      "Adjustable Pressure",
      "PLC Control (Optional)",
      "Heavy Duty Frame"
    ],
    "applications": [
      "Sugar processing industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1788258069336.jpg",
    "images": [
      "http://api.technopac.net/files/1788258069336.jpg",
      "http://api.technopac.net/files/1788258069338.jpg",
      "http://api.technopac.net/files/1788258069338.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-145",
    "name": "Rotary Soda Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Rotary Soda Filling Machine",
    "model": "TP-145-ROTARY-S",
    "tagline": "To fill carbonated soft drinks while maintaining carbonation.",
    "description": "Carbonated beverage filling machine.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 300 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rotary Rinser-Filler-Capper",
      "Carbonated Beverage Filling",
      "PLC & HMI Control",
      "No Bottle-No Fill System",
      "High-Speed Operation",
      "SS304 Construction"
    ],
    "applications": [
      "Soft drinks",
      "sparkling water",
      "soda beverages."
    ],
    "imageUrl": "http://api.technopac.net/files/1788257957546.jpg",
    "images": [
      "http://api.technopac.net/files/1788257957546.jpg",
      "http://api.technopac.net/files/1788257957548.jpg",
      "http://api.technopac.net/files/1788257957549.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-144",
    "name": "Rotary Water Bottle Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Rotary Water Bottle Filling Machine",
    "model": "TP-144-ROTARY-W",
    "tagline": "To perform rinsing, filling, and capping continuously.",
    "description": "High-speed rotary monoblock filling machine for bottled water.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 300 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Monoblock Rinser-Filler-Capper",
      "Gravity Filling System",
      "PLC Controlled",
      "No Bottle-No Fill",
      "High-Speed Production",
      "Stainless Steel SS304 Construction",
      "CIP Compatible"
    ],
    "applications": [
      "Packaged drinking water plants."
    ],
    "imageUrl": "http://api.technopac.net/files/1788257807169.jpg",
    "images": [
      "http://api.technopac.net/files/1788257807169.jpg",
      "http://api.technopac.net/files/1788257807171.jpg",
      "http://api.technopac.net/files/1788257807172.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-143",
    "name": "Cotton Balls Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Cotton Balls Packing Machine",
    "model": "TP-143-COTTON-B",
    "tagline": "To improve packaging efficiency and hygiene.",
    "description": "Automatic machine for packing cotton balls and medical cotton products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Counting & Packing",
      "Servo Driven System",
      "PLC & HMI Control",
      "Touch Screen Operation",
      "Photoelectric Sensor",
      "High-Speed Packaging",
      "High Accuracy Counting",
      "Date Coding Integration"
    ],
    "applications": [
      "Medical",
      "pharmaceutical",
      "cosmetic industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1788257639686.jpg",
    "images": [
      "http://api.technopac.net/files/1788257639686.jpg",
      "http://api.technopac.net/files/1788257639688.jpg",
      "http://api.technopac.net/files/1788257639689.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-142",
    "name": "100 Liter Drum Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "100/200 Liter Drum Filling Machine",
    "model": "TP-142-100-LITE",
    "tagline": "To automate filling of large containers.",
    "description": "Heavy-duty filling system for drums and barrels.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 200 Drums/Hour",
    "speed": "1 – 8 Drums/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Load Cell Based Filling System",
      "Volumetric Filling",
      "Bottom-Up Filling (Optional)",
      "Servo Controlled Nozzle",
      "Anti-Drip Filling Nozzle",
      "PLC & HMI Control",
      "Automatic Drum Positioning",
      "No Drum-No Fill System"
    ],
    "applications": [
      "Chemicals",
      "oils",
      "solvents",
      "industrial liquids."
    ],
    "imageUrl": "http://api.technopac.net/files/1788257471205.jpg",
    "images": [
      "http://api.technopac.net/files/1788257471205.jpg",
      "http://api.technopac.net/files/1788257471207.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-141",
    "name": "20–25 Liter Can Filling Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "20–25 Liter Can Filling Machine",
    "model": "TP-141-2025-LIT",
    "tagline": "Accurate filling of large-volume containers.",
    "description": "Automatic filling machine for edible oils, chemicals, lubricants, and liquids.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 600 Cans/Hour",
    "speed": "2 – 15 Containers/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric Filling System",
      "Load Cell Based Filling (Optional)",
      "Servo Controlled Filling",
      "Anti-Drip Nozzles",
      "High Filling Accuracy (±0.2–0.5%)",
      "PLC & HMI Control",
      "No Container-No Fill System",
      "Stainless Steel SS304/SS316 Contact Parts"
    ],
    "applications": [
      "Oil",
      "paint",
      "chemicals",
      "lubricants."
    ],
    "imageUrl": "http://api.technopac.net/files/1788248166443.jpg",
    "images": [
      "http://api.technopac.net/files/1788248166443.jpg",
      "http://api.technopac.net/files/1788248166448.jpg",
      "http://api.technopac.net/files/1788248166450.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-140",
    "name": "Metal Detector",
    "categorySlug": "inspection-qc",
    "categoryName": "Inspection & quality control equipments",
    "subCategoryName": "Metal Detector",
    "model": "TP-140-METAL-DE",
    "tagline": "To ensure product safety and compliance.",
    "description": "Inspection equipment used for detecting metallic contamination.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 300 Units/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Ferrous",
      "Non-Ferrous & Stainless Steel Detection",
      "High Sensitivity Detection",
      "Automatic Reject System",
      "Conveyor Type Metal Detector",
      "PLC & HMI Control",
      "Touch Screen Interface",
      "Stainless Steel SS304 Construction"
    ],
    "applications": [
      "Contamination Detection"
    ],
    "imageUrl": "http://api.technopac.net/files/1788522497055.jpg",
    "images": [
      "http://api.technopac.net/files/1788522497055.jpg",
      "http://api.technopac.net/files/1788522497056.jpg",
      "http://api.technopac.net/files/1788522497057.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-139",
    "name": "Check Weigher",
    "categorySlug": "inspection-qc",
    "categoryName": "Inspection & quality control equipments",
    "subCategoryName": "Check weigher",
    "model": "TP-139-CHECK-WE",
    "tagline": "To verify product weight accuracy and reject underweight or overweight products.",
    "description": "An automatic weight inspection machine.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 300 Units/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Dynamic In-Motion Weighing",
      "High-Speed Weight Inspection",
      "Automatic Reject System",
      "Load Cell Technology",
      "PLC & HMI Control",
      "Touch Screen Interface",
      "Product Memory Storage",
      "Statistical Data Logging"
    ],
    "applications": [
      "Weight Inspection"
    ],
    "imageUrl": "http://api.technopac.net/files/1788522194927.jpg",
    "images": [
      "http://api.technopac.net/files/1788522194927.jpg",
      "http://api.technopac.net/files/1788522194928.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-138",
    "name": "Cap Sterilizer Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Cap sterilizer machine",
    "model": "TP-138-CAP-STER",
    "tagline": "To eliminate microbial contamination.",
    "description": "A machine designed to sterilize caps before capping operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "3,000 – 20,000 Caps/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "UV Sterilization System",
      "Ozone Sterilization (Optional)",
      "Stainless Steel SS304 Construction",
      "Conveyor Integrated Design",
      "PLC & HMI Control",
      "Adjustable Conveyor Speed",
      "High Sterilization Efficiency",
      "Low Power Consumption"
    ],
    "applications": [
      "Cap Sterilization"
    ],
    "imageUrl": "http://api.technopac.net/files/1788258842817.jpg",
    "images": [
      "http://api.technopac.net/files/1788258842817.jpg",
      "http://api.technopac.net/files/1788258842821.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-134",
    "name": "Slat Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Slat Conveyor",
    "model": "TP-134-SLAT-CON",
    "tagline": "To transport rigid containers and heavy products efficiently.",
    "description": "A conveyor utilizing interconnected slats for carrying heavy containers and products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 8,000 Units/Hour",
    "speed": "5 – 30 m/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Slat Chain Conveyor",
      "Stainless Steel (SS304) / Plastic Slat Chain",
      "Variable Speed Drive (VFD)",
      "Straight & Curved Conveyor Design",
      "Heavy-Duty Construction",
      "PLC Integration",
      "Low Maintenance",
      "Continuous Product Handling"
    ],
    "applications": [
      "Bottles",
      "Cans",
      "Containers"
    ],
    "imageUrl": "http://api.technopac.net/files/1788419956347.png",
    "images": [
      "http://api.technopac.net/files/1788419956347.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-133",
    "name": "Loading Conveyor (Belt Type)",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Loading Conveyor (Belt Type)",
    "model": "TP-133-LOADING-",
    "tagline": "To ensure smooth and continuous product movement within the production line.",
    "description": "A belt conveyor is used for horizontal transportation of products between processing and packaging stages.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 Units/Hour",
    "speed": "Variable through VFD",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Belt Type Loading Conveyor",
      "Inclined Belt Conveyor",
      "Food Grade PVC/PU Belt",
      "Stainless Steel (SS304) / Mild Steel Construction",
      "Variable Speed Drive (VFD)",
      "Adjustable Conveyor Height",
      "Heavy-Duty Frame",
      "Mobile Conveyor Design (Optional)"
    ],
    "applications": [
      "Product Transfer"
    ],
    "imageUrl": "http://api.technopac.net/files/1788419784382.png",
    "images": [
      "http://api.technopac.net/files/1788419784382.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-132",
    "name": "Z-Type Bucket Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Z-Type Bucket Conveyor",
    "model": "TP-132-Z-TYPE-B",
    "tagline": "To elevate products to packaging or processing machines.",
    "description": "A bucket conveyor designed for vertical transportation of products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 10,000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "VFD Optional",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Z-Type Bucket Elevator",
      "Food Grade Buckets",
      "Stainless Steel SS304 Construction",
      "Gentle Product Handling",
      "Variable Speed Drive (VFD)",
      "PLC Compatible",
      "Continuous Material Feeding",
      "Low Product Breakage"
    ],
    "applications": [
      "Product conveying"
    ],
    "imageUrl": "http://api.technopac.net/files/1788419580701.png",
    "images": [
      "http://api.technopac.net/files/1788419580701.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-131",
    "name": "Strapping Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Strapping Machine",
    "model": "TP-131-STRAPPIN",
    "tagline": "To improve package stability during storage and transportation.",
    "description": "Automatic machine for securing cartons and packages using plastic straps.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 40 Straps/Minute",
    "speed": "Up to 30 Straps/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Digital",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PP/PET Strap Compatible",
      "Automatic Strap Feeding",
      "Adjustable Strap Tension",
      "Heat Sealing Technology",
      "Table Top/Floor Model",
      "PLC & HMI Control (Automatic Models)",
      "High-Speed Strapping",
      "Stainless Steel/MS Construction"
    ],
    "applications": [
      "Carton strapping"
    ],
    "imageUrl": "http://api.technopac.net/files/1788332131857.png",
    "images": [
      "http://api.technopac.net/files/1788332131857.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-130",
    "name": "Handheld induction printer - manual type",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Manual Induction Sealing Machine/Handheld printer",
    "model": "TP-130-HANDHELD",
    "tagline": "To provide tamper-proof and leak-proof sealing.",
    "description": "Portable induction sealing equipment used for sealing foil-lined caps.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5,000 Prints/Hour ",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Handheld Inkjet Printer",
      "Portable Design",
      "Manual Operation",
      "High-Resolution Printing (Up to 600 DPI)",
      "Prints Batch Number",
      "MRP",
      "Manufacturing Date",
      "Expiry Date"
    ],
    "applications": [
      "Bottle sealing"
    ],
    "imageUrl": "http://api.technopac.net/files/1788248056051.jpg",
    "images": [
      "http://api.technopac.net/files/1788248056051.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-129",
    "name": "Heavy Duty Vacuum Machine (Horizontal Type)",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Heavy Duty Vacuum Machine (Horizontal Type)",
    "model": "TP-129-HEAVY-DU",
    "tagline": "To vacuum-pack bulk materials efficiently.",
    "description": "Industrial vacuum packaging system designed for large bags and heavy products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "120 – 600 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Horizontal Chamber Vacuum Sealing",
      "Heavy-Duty Industrial Design",
      "High Capacity Vacuum Pump",
      "Stainless Steel SS304 Construction",
      "Digital Control Panel",
      "Adjustable Vacuum & Sealing Time",
      "Double Seal Bar",
      "Gas Flushing (Optional)"
    ],
    "applications": [
      "Bulk vacuum packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1788247849288.jpg",
    "images": [
      "http://api.technopac.net/files/1788247849288.jpg",
      "http://api.technopac.net/files/1788247849289.jpg",
      "http://api.technopac.net/files/1788247849289.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-128",
    "name": "Double Chamber Vacuum Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Double Chamber Vacuum Machine",
    "model": "TP-128-DOUBLE-C",
    "tagline": "To extend product shelf life by removing air before sealing.",
    "description": "A vacuum packaging machine with two chambers for high production output.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "2 – 6 Cycles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Digital PLC",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Double Chamber Vacuum Sealing",
      "High Vacuum Pump",
      "Stainless Steel SS304 Construction",
      "Digital Control Panel",
      "Adjustable Vacuum & Sealing Time",
      "Nitrogen Gas Flushing (Optional)",
      "Heavy-Duty Vacuum Lid",
      "High-Speed Continuous Operation"
    ],
    "applications": [
      "Vacuum packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1788247734511.jpg",
    "images": [
      "http://api.technopac.net/files/1788247734511.jpg",
      "http://api.technopac.net/files/1788247734512.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-127",
    "name": "Rotary Pick and Place Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Rotary Pick and Place Machine for Stand-Up Pouches",
    "model": "TP-127-ROTARY-P",
    "tagline": "To automate pouch handling and increase production speed.",
    "description": "An automatic rotary machine that picks preformed pouches and places them for filling and sealing operations.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Pouches/Minute",
    "speed": "20 – 80 Pouches/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Rotary Pick & Place System",
      "Automatic Pouch Pick-Up & Opening",
      "Servo Driven System",
      "PLC & HMI Control",
      "High Accuracy Filling",
      "No Pouch–No Fill System",
      "No Pouch–No Seal System",
      "Z-Type Bucket Conveyor Compatible"
    ],
    "applications": [
      "Preformed pouch handling"
    ],
    "imageUrl": "http://api.technopac.net/files/1788600816765.png",
    "images": [
      "http://api.technopac.net/files/1788600816765.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-126",
    "name": "Liquid Bottle Filling Line",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Liquid Bottle Filling Line",
    "model": "TP-126-LIQUID-B",
    "tagline": "To automate liquid packaging operations",
    "description": "An integrated line for filling liquid products into bottles.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 300 Bottles/Minute",
    "speed": "20 – 150 Bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Complete Bottle Filling Line",
      "Bottle Unscrambler Integration",
      "Air Bottle Cleaning System",
      "Multi-Head Liquid Filling Machine",
      "Automatic Capping Machine",
      "Cap Sterilizer (Optional)",
      "Induction Sealing Machine",
      "Labeling Machine"
    ],
    "applications": [
      "Liquid filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1788169591943.png",
    "images": [
      "http://api.technopac.net/files/1788169591943.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-125",
    "name": "Powder Bottle Filling Line",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Powder Bottle Filling Line",
    "model": "TP-125-POWDER-B",
    "tagline": "To accurately fill powder products while minimizing dust generation",
    "description": "A complete automatic line for filling powder products into bottles.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 150 Bottles/Minute",
    "speed": "10 – 80 Bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Complete Powder Bottle Filling Line",
      "Automatic Bottle Unscrambler",
      "Air Bottle Cleaning System",
      "Auger Powder Filling Machine",
      "Servo Driven Auger System",
      "PLC & HMI Control",
      "No Bottle–No Fill System",
      "Automatic Capping Machine"
    ],
    "applications": [
      "Powder products"
    ],
    "imageUrl": "http://api.technopac.net/files/1788169390526.png",
    "images": [
      "http://api.technopac.net/files/1788169390526.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-124",
    "name": "Granule Bottle Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Granule Bottle Filling Machine",
    "model": "TP-124-GRANULE-",
    "tagline": "To automate bottle filling operations for granular products.",
    "description": "An automatic filling machine designed to fill granular products into bottles with high accuracy.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Bottles/Minute",
    "speed": "10 – 60 Bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric Cup Filling / Linear Weigher / Multihead Weigher Integration",
      "Servo Driven Filling System",
      "PLC & HMI Control",
      "High Filling Accuracy (±0.5–1%)",
      "Automatic Bottle Indexing",
      "No Bottle–No Fill System",
      "Vibratory Feeding System",
      "Automatic Capping Machine Integration"
    ],
    "applications": [
      "Granule filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1789196503093.png",
    "images": [
      "http://api.technopac.net/files/1789196503093.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-123",
    "name": "Four Head Linear Weigher",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Four head linear weigher",
    "model": "TP-123-FOUR-HEA",
    "tagline": "Used for precise weighing of products before packaging to ensure consistent product quantity",
    "description": "A Four Head Linear Weigher is an automatic weighing system designed for accurate weighing and dispensing of granules and free-flowing products into pouches, containers, or cartons.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 60 Weighments/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Four Head Linear Weighing System",
      "High Accuracy Weighing (±0.5–1 g)",
      "PLC & HMI Touch Screen Control",
      "Servo Controlled Operation",
      "Vibratory Feed System",
      "Independent Weigh Hoppers",
      "Recipe Memory Function",
      "Stainless Steel SS304 Contact Parts"
    ],
    "applications": [
      "Granules",
      "snacks",
      "pulses"
    ],
    "imageUrl": "http://api.technopac.net/files/1789130788191.png",
    "images": [
      "http://api.technopac.net/files/1789130788191.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-121",
    "name": "Powder filling machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Powder filling machine",
    "model": "TP-121-POWDER-F",
    "tagline": "Designed specifically for filling free-flowing and non-free-flowing powder products such as spices, flour, milk powder, protein powder, chemicals, detergents, and pharmaceutical powders into containers, pouches, jars, or bags.",
    "description": "Designed specifically for filling free-flowing and non-free-flowing powder products such as spices, flour, milk powder, protein powder, chemicals, detergents, and pharmaceutical powders into containers, pouches, jars, or bags.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 to 60 packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with Touch Screen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Auger screw filling"
    ],
    "applications": [
      "Spices",
      "Flour",
      "Milk Powder",
      "Coffee Powder",
      "Protein Powder",
      "Chemicals"
    ],
    "imageUrl": "http://api.technopac.net/files/1782132789074.JPG",
    "images": [
      "http://api.technopac.net/files/1782132789074.JPG",
      "http://api.technopac.net/files/1782132789232.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-117",
    "name": "Chemical Industry Turnkey Projects",
    "categorySlug": "turnkey",
    "categoryName": "Turnkey",
    "subCategoryName": "Chemical Industry Turnkey Projects",
    "model": "TP-117-CHEMICAL",
    "tagline": "Precision Turnkey Engineered by Technopac",
    "description": "We design and implement complete chemical processing plants with a focus on safety, scalability, and adherence to environmental standards, enabling efficient bulk or specialty chemical production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Plant Design",
      "Process Engineering",
      "Utility Planning",
      "Equipment Selection",
      "Installation & Commissioning",
      "Automation Integration",
      "End-to-End EPC Solutions"
    ],
    "applications": [
      "Typical projects include: •\tAgrochemical formulation",
      "packing plants •\tPaint",
      "ink",
      "and coatings manufacturing units •\tAdhesives",
      "sealant production lines •\tDetergent",
      "cleaning chemical plants •\tEssential oils"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145490410.png",
    "images": [
      "http://api.technopac.net/files/1782145490410.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-116",
    "name": "Pharma Industry Turnkey Projects",
    "categorySlug": "turnkey",
    "categoryName": "Turnkey",
    "subCategoryName": "Pharma Industry Turnkey Projects",
    "model": "TP-116-PHARMA-I",
    "tagline": "Precision Turnkey Engineered by Technopac",
    "description": "We set up GMP-compliant pharmaceutical production facilities, covering sterile & non-sterile dosage forms, with validated processes, precision filling systems, and fully integrated cleanrooms.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "GMP-Compliant Plant Design",
      "Clean Room Solutions",
      "Process Equipment Integration",
      "Validation Support",
      "Utility Systems",
      "Installation & Commissioning"
    ],
    "applications": [
      "Typical projects include: •\tVial",
      "ampoule",
      "and bottle filling lines •\tOintment",
      "cream manufacturing plants •\tTablet",
      "capsule production units •\tInjectable formulation facilities •\tAPI intermediate plants •\tLaboratory",
      "R"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145501667.png",
    "images": [
      "http://api.technopac.net/files/1782145501667.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-115",
    "name": "Food Industry Turnkey Projects",
    "categorySlug": "turnkey",
    "categoryName": "Turnkey",
    "subCategoryName": "Food Industry Turnkey Projects",
    "model": "TP-115-FOOD-IND",
    "tagline": "Precision Turnkey Engineered by Technopac",
    "description": "We design and set up complete processing and packaging plants for food products, ensuring compliance with food safety standards (FSSAI, HACCP, ISO 22000) and maximizing efficiency for high-volume production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Complete Food Processing Plant",
      "Process Line Design",
      "Packaging Integration",
      "Utility Planning",
      "Installation",
      "Commissioning",
      "Training & After-Sales Support"
    ],
    "applications": [
      "Typical projects include: •\tDairy processing",
      "packing plants (milk",
      "ghee",
      "butter",
      "cheese) •\tSpice and spice powder processing lines •\tReady-to-eat",
      "ready-to-cook food factories •\tBakery and confectionery manufacturing units •\tEdible oil processing"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145530591.png",
    "images": [
      "http://api.technopac.net/files/1782145530591.png",
      "http://api.technopac.net/files/1782145530623.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-114",
    "name": "Documentation & Compliance",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Documentation & Compliance",
    "model": "TP-114-DOCUMENT",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Provides complete documentation for engineering, regulatory approvals, and quality certifications.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SOP Preparation",
      "IQ/OQ/PQ Documentation",
      "GMP Documentation",
      "Validation Support",
      "Regulatory Compliance",
      "Technical Documentation",
      "Equipment Manuals"
    ],
    "applications": [
      "•\tGenerating IQ",
      "OQ",
      "PQ protocols for pharma plants •\tAs-built drawings for final handover •\tMeeting statutory requirements from bodies like FSSAI",
      "FDA",
      "or Pollution Control Boards"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145556030.png",
    "images": [
      "http://api.technopac.net/files/1782145556030.png",
      "http://api.technopac.net/files/1788432434666.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-113",
    "name": "Packaging Line Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Packaging Line Design",
    "model": "TP-113-PACKAGIN",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Designs automated and manual packaging lines with integrated conveyors and end-of-line systems.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "End-to-End Packaging Line Design",
      "Equipment Selection",
      "Line Balancing",
      "Conveyor Integration",
      "Automation Planning",
      "Productivity Optimization"
    ],
    "applications": [
      "•\tHigh-speed bottling or pouch filling lines •\tCartoning and palletizing systems •\tIntegration of labellers",
      "coders",
      "and inspection units"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145568488.png",
    "images": [
      "http://api.technopac.net/files/1782145568488.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-112",
    "name": "Plant Layout & 3D Modeling",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Plant Layout & 3D Modeling",
    "model": "TP-112-PLANT-LA",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Creates detailed plant layouts and 3D visualizations for accurate planning, approvals, and execution.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "2D Plant Layout",
      "3D Plant Modeling",
      "Equipment Positioning",
      "Space Optimization",
      "Utility Routing",
      "Workflow Simulation",
      "CAD-Based Design"
    ],
    "applications": [
      "•\tOptimizing equipment arrangement for ergonomic workflow •\tReducing clashes between utilities",
      "piping",
      "and machinery •\tProviding clients with virtual tours of proposed plants"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145771036.png",
    "images": [
      "http://api.technopac.net/files/1782145771036.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-111",
    "name": "Utility Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Utility Design",
    "model": "TP-111-UTILITY-",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Plans essential utility networks supporting the main process, ensuring reliable and efficient operation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "HVAC System Design",
      "Clean Room HVAC",
      "Air Handling Unit (AHU) Design",
      "Ducting Layout",
      "Ventilation Design",
      "Pressure Differential Control",
      "Energy-Efficient HVAC",
      "GMP & ISO Compliance"
    ],
    "applications": [
      "•\tSteam distribution for pasteurization or sterilization •\tChilled water systems for dairy or chocolate processing •\tCompressed air systems for pneumatic conveyors"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145723180.png",
    "images": [
      "http://api.technopac.net/files/1782145723180.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-110",
    "name": "HVAC Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "HVAC Design",
    "model": "TP-110-HVAC-DES",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Designs ventilation, air conditioning, and cleanroom systems, ensuring air quality and climate control.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "•\tCleanrooms for sterile pharma production •\tPositive",
      "negative pressure areas in food factories •\tTemperature and humidity control for sensitive products"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145735222.png",
    "images": [
      "http://api.technopac.net/files/1782145735222.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-109",
    "name": "Civil & Structural Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Civil & Structural Design",
    "model": "TP-109-CIVIL-ST",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Plans and designs the plant building, foundations, structural supports, and site infrastructure.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Factory Building Design",
      "Structural Analysis",
      "Foundation Design",
      "RCC & Steel Structure Design",
      "Equipment Foundation",
      "Industrial Shed Design",
      "Earthquake-Resistant Design"
    ],
    "applications": [
      "•\tDesigning industrial buildings for GMP compliance •\tRCC floors for heavy equipment •\tSteel structures for mezzanines or process platforms"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145789736.png",
    "images": [
      "http://api.technopac.net/files/1782145789736.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-108",
    "name": "Instrumentation & Automation Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Instrumentation & Automation Design",
    "model": "TP-108-INSTRUME",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Defines measurement, monitoring, and control systems for process precision and automation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "PLC Programming",
      "SCADA Design",
      "HMI Development",
      "Instrument Selection",
      "Process Automation",
      "Control Panel Design",
      "Field Instrument Integration",
      "Industry 4.0 Ready"
    ],
    "applications": [
      "•\tAutomating ghee filling or spice blending •\tSensors",
      "transmitters for flow",
      "temperature",
      "or level •\tPLC",
      "SCADA systems for complete plant control"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145831894.png",
    "images": [
      "http://api.technopac.net/files/1782145831894.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-107",
    "name": "Electrical Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Electrical Design",
    "model": "TP-107-ELECTRIC",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Covers the design of power distribution systems, control panels, and electrical safety.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Electrical Load Calculation",
      "LT/HT Panel Design",
      "Cable Routing",
      "Power Distribution System",
      "MCC & PCC Design",
      "Earthing & Lightning Protection",
      "Electrical Safety Compliance"
    ],
    "applications": [
      "•\tDesigning MCC panels for automated packaging lines •\tEnsuring uninterrupted power to process equipment •\tPlanning power loads for entire factories"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145892767.png",
    "images": [
      "http://api.technopac.net/files/1782145892767.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-106",
    "name": "Mechanical Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Mechanical Design",
    "model": "TP-106-MECHANIC",
    "tagline": "Precision Design solutions Engineered by Technopac",
    "description": "Involves design of machinery, equipment, piping systems, tanks, and structural supports.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Process Equipment Design",
      "Piping Design",
      "3D Mechanical Modeling",
      "Pressure Vessel Design",
      "Conveyor System Design",
      "Fabrication Drawings",
      "CAD/CAE Engineering",
      "Design Validation"
    ],
    "applications": [
      "•\tPressure vessels for ghee or chemical storage •\tStainless steel pipelines for hygienic food",
      "pharma lines •\tMixers",
      "reactors",
      "and packaging machinery parts"
    ],
    "imageUrl": "http://api.technopac.net/files/1782145910763.png",
    "images": [
      "http://api.technopac.net/files/1782145910763.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-105",
    "name": "Process Engineering Design",
    "categorySlug": "design-solutions",
    "categoryName": "Design solutions",
    "subCategoryName": "Process Engineering Design",
    "model": "TP-105-PROCESS-",
    "tagline": "Develops and optimizes process flows to ensure efficient, safe, and cost-effective production.",
    "description": "Develops and optimizes process flows to ensure efficient, safe, and cost-effective production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Process Flow Diagram (PFD)",
      "P&ID Development",
      "Equipment Selection",
      "Utility Design",
      "Process Optimization",
      "Capacity Planning",
      "Energy Efficiency",
      "Commissioning Support"
    ],
    "applications": [
      "•\tDesigning manufacturing lines for foods",
      "APIs",
      "chemicals •\tOptimizing energy and material consumption in plants •\tTroubleshooting production bottlenecks"
    ],
    "imageUrl": "http://api.technopac.net/files/1782149070779.png",
    "images": [
      "http://api.technopac.net/files/1782149070779.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-104",
    "name": "Batter Filling Machine",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Batter Filling Machine",
    "model": "TP-104-BATTER-F",
    "tagline": "•\tAdjustable Volume: Dispenses precise quantities to minimize wastage. •\tHygienic Design: Made of stainless steel with easy-to-clean components. •\tVersatile Applications: Suitable for various liquid or semi-liquid batters. •\tUser-friendly Interface: Includes programmable settings for speed and volume.",
    "description": "A batter filling machine is designed for efficiently dispensing and packaging liquid batters, such as those for pancakes, dosas, or idlis, into pouches, jars, or bottles.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 to 40 fills/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Servo Driven Filling",
      "High Accuracy Dosing",
      "Anti-Drip Nozzle",
      "PLC & HMI Control",
      "Stainless Steel SS304 Construction",
      "Hygienic Design"
    ],
    "applications": [
      "•\tFood Manufacturing Units: Prepares ready-to-cook batter for retail. •\tBakeries: Packages batter for cakes and pastries. •\tSmall-scale Producers: Assists home-based batter production businesses."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146047751.png",
    "images": [
      "http://api.technopac.net/files/1782146047751.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-103",
    "name": "Chapati Manufacturing Line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Chapati Manufacturing Line",
    "model": "TP-103-CHAPATI-",
    "tagline": "•\tHigh Throughput: Produces hundreds to thousands of chapatis per hour. •\tUniform Rolling: Ensures chapatis of consistent thickness and diameter. •\tEnergy Efficient: Optimized heating elements for baking. •\tCompact Design: Fits into medium or large production setups.",
    "description": "A chapati manufacturing line automates the production of flatbreads, ensuring consistent size, texture, and quality while maintaining hygiene.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 to 6000 chapatis/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC or manual controls",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Dough Feeding",
      "Automatic Sheeting",
      "Baking Conveyor",
      "PLC Controlled",
      "Stainless Steel Construction",
      "Adjustable Chapati Size & Thickness"
    ],
    "applications": [
      "•\tFood Processing Units: Supplies fresh chapatis to restaurants",
      "canteens",
      "and retail outlets. •\tCatering Services: Supports large-scale production for events."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146061615.png",
    "images": [
      "http://api.technopac.net/files/1782146061615.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-102",
    "name": "Mango Pickle Manufacturing Line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Mango Pickle Manufacturing Line",
    "model": "TP-102-MANGO-PI",
    "tagline": "•\tCustomizable Blends: Machines allow variation in spice and seasoning levels. •\tHygienic Operation: Ensures contamination-free production. •\tTemperature Control: Maintains ideal conditions for fermentation or preservation. •\tDurable Equipment: Stainless steel tanks and mixers resist acidic ingredients.",
    "description": "Pickle manufacturing involves the preparation, seasoning, and preservation of vegetables or fruits in a mixture of oil, vinegar, or brine.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 kg/hr to 1000 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Washing",
      "Cutting",
      "Mixing",
      "Steam Cooking",
      "Storage Tanks",
      "Hygienic SS304 Design",
      "Complete Processing Line",
      "CIP Compatible"
    ],
    "applications": [
      "•\tFood Industry: Produces pickles for domestic and international markets. •\tSmall-scale Enterprises: Supports artisan pickle makers."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146079842.png",
    "images": [
      "http://api.technopac.net/files/1782146079842.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-101",
    "name": "RO Water Manufacturing Line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "RO Water Manufacturing Line",
    "model": "TP-101-RO-WATER",
    "tagline": "•\tAdvanced Filtration: Removes 99% of contaminants, including heavy metals and microbes. •\tEnergy Efficient: Modern systems optimize energy usage. •\tDurable Components: Long-lasting filters and membranes. •\tAutomated Monitoring: Digital controls for real-time quality checks.",
    "description": "Reverse Osmosis (RO) water manufacturing involves purifying water to remove impurities, minerals, and contaminants, producing safe, potable water for consumption or industrial use.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "250 LPH to 10,000 LPH",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Auto / Manual with TDS meter",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Reverse Osmosis System",
      "UV Sterilization",
      "Ozonation",
      "Multi-Stage Filtration",
      "PLC Control",
      "SS304 Piping",
      "CIP Compatible"
    ],
    "applications": [
      "•\tBottled Water Production: Produces purified water for retail. •\tFood Processing: Supplies clean water for food preparation. •\tIndustrial Use: Provides water for chemical and pharmaceutical production"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146131570.png",
    "images": [
      "http://api.technopac.net/files/1782146131570.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-100",
    "name": "Juice Manufacturing Line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Juice Manufacturing Line",
    "model": "TP-100-JUICE-MA",
    "tagline": "•\tSanitary Design: Food-grade stainless steel to prevent contamination. •\tAutomated Systems: Includes PLC controls for seamless operation. •\tHigh Efficiency: Rapid processing capabilities to handle large volumes. •\tVersatility: Suitable for various fruits like oranges, mangoes, apples, and vegetables.",
    "description": "Juice manufacturing involves extracting, processing, and packaging juices from fruits or vegetables while retaining their flavor and nutritional value. The process includes washing, pulping, homogenizing, pasteurizing, and packaging the juice in hygienic conditions.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "200 LPH to 5000 LPH",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Fruit Washing",
      "Pulp Extraction",
      "Mixing & Blending",
      "Pasteurization",
      "Storage Tanks",
      "CIP System",
      "PLC Controlled",
      "Complete Juice Processing Line"
    ],
    "applications": [
      "•\tBeverage Industry: Produces bottled",
      "canned",
      "or boxed juices. •\tHealth Food Industry: Used for fresh and cold-pressed juices. •\tRetail and Exports: Prepares juice for local markets and international trade."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146167566.png",
    "images": [
      "http://api.technopac.net/files/1782146167566.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-99",
    "name": "Spice Powder Manufacturing Line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Spice Powder Manufacturing Line",
    "model": "TP-99-SPICE-PO",
    "tagline": "Precision Industrial projects Engineered by Technopac",
    "description": "Spice Powder Manufacturing Line engineered by Technopac Automation with high-precision components and CE compliant construction.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 kg/hr to 1000 kg/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "15–50 kW (depending on line)",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Cleaning System",
      "Roasting Unit",
      "Pulverizer",
      "Vibro Sifter",
      "Ribbon Blender",
      "Dust Collection System",
      "Automatic Packing Integration",
      "SS304 Construction"
    ],
    "applications": [
      "Food & Beverage",
      "Pharmaceuticals",
      "Chemicals",
      "Agriculture",
      "FMCG Packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146186851.png",
    "images": [
      "http://api.technopac.net/files/1782146186851.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-98",
    "name": "Energy/protein/peanut bar manufacturing line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Energy/protein/peanut bar manufacturing line",
    "model": "TP-98-ENERGYPR",
    "tagline": "Used for large-scale and consistent production of energy, protein, peanut, cereal, and nutrition bars with controlled shape, size, weight, and texture while reducing manual processing and improving production efficiency.",
    "description": "An Energy/Protein/Peanut Bar Manufacturing Line is an integrated food processing and production system designed for continuous manufacturing of energy bars, protein bars, peanut bars, cereal bars, and other nutrition-based snack bars. The line can include ingredient mixing, cooking or binding, forming, slab preparation, cooling, cutting, and automatic packaging. It ensures consistent product dimensions, weight, texture, hygiene, and production efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC based",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "eanut Roasting",
      "Syrup Cooking",
      "Mixing",
      "Slab Forming",
      "Cooling Conveyor",
      "Automatic Cutting",
      "Packing Line Integration",
      "Food Grade SS304"
    ],
    "applications": [
      "Peanut bars",
      "Energy bar processing and packing machine"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146210824.png",
    "images": [
      "http://api.technopac.net/files/1782146210824.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-97",
    "name": "Noodles Manufacturing Line",
    "categorySlug": "industrial-projects",
    "categoryName": "Industrial projects",
    "subCategoryName": "Noodles Manufacturing Line",
    "model": "TP-97-NOODLES-",
    "tagline": "Processing and packing of noodles",
    "description": "Noodles Manufacturing Line engineered by Technopac Automation with high-precision components and CE compliant construction.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Dough Mixer",
      "Sheet Roller",
      "Noodle Cutter",
      "Steaming System",
      "Frying/Hot Air Drying",
      "Cooling Conveyor",
      "PLC Controlled",
      "Complete Processing Line"
    ],
    "applications": [
      "Noodles plant"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146224994.png",
    "images": [
      "http://api.technopac.net/files/1782146224994.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-96",
    "name": "Robot & Vision Camera Integration",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Robot & Vision Camera Integration",
    "model": "TP-96-ROBOT-VI",
    "tagline": "•\tCombines robotic precision with vision-based intelligence. •\tEnhanced object detection, positioning, and defect correction. •\tAdapts to dynamic production environments. •\tSeamless integration for quality assurance and automation.",
    "description": "•\tCombines robotic precision with vision-based intelligence.\r\n•\tEnhanced object detection, positioning, and defect correction.\r\n•\tAdapts to dynamic production environments.\r\n•\tSeamless integration for quality assurance and automation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Machine Vision Integration",
      "AI-Based Inspection",
      "Quality Inspection",
      "Robot Guidance",
      "Defect Detection",
      "Barcode & QR Code Inspection",
      "PLC/SCADA Integration",
      "Industry 4.0 Ready"
    ],
    "applications": [
      "Defect detection",
      "alignment",
      "tracking"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146243066.png",
    "images": [
      "http://api.technopac.net/files/1782146243066.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-95",
    "name": "Pick & Place Robots",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Pick & Place Robots",
    "model": "TP-95-PICK-PLA",
    "tagline": "•\tHigh-speed and accurate object handling. •\tFlexible EOAT for different item types. •\tEasy integration with conveyors and trays. •\tVision-guided for improved placement accuracy.",
    "description": "•\tHigh-speed and accurate object handling.\r\n•\tFlexible EOAT for different item types.\r\n•\tEasy integration with conveyors and trays.\r\n•\tVision-guided for improved placement accuracy.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "Up to 150 picks/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Integrated vision + PLC/SCADA",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Delta/SCARA/6-Axis Robots",
      "Vision Guided Picking",
      "High-Speed Operation",
      "PLC Integration",
      "Servo Controlled",
      "End-of-Line Automation",
      "Flexible Product Handling"
    ],
    "applications": [
      "Electronics",
      "Food",
      "FMCG",
      "Pharma"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146257787.png",
    "images": [
      "http://api.technopac.net/files/1782146257787.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-94",
    "name": "Glue Dispensing Robots",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Glue Dispensing Robots",
    "model": "TP-94-GLUE-DIS",
    "tagline": "•\tPrecision-controlled adhesive application. •\tMultiple dispensing nozzles for simultaneous tasks. •\tIntegrated heating and curing systems. •\tVersatile programming for different patterns and volumes.",
    "description": "•\tPrecision-controlled adhesive application.\r\n•\tMultiple dispensing nozzles for simultaneous tasks.\r\n•\tIntegrated heating and curing systems.\r\n•\tVersatile programming for different patterns and volumes.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "Up to 100 mm/s",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Precision Adhesive Dispensing",
      "XYZ Robot System",
      "PLC & HMI Control",
      "Vision Inspection Compatible",
      "High Repeatability",
      "Servo Driven",
      "Automatic Glue Flow Control"
    ],
    "applications": [
      "Electronics",
      "packaging",
      "automotive"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146276723.png",
    "images": [
      "http://api.technopac.net/files/1782146276723.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-93",
    "name": "Cobots (Collaborative Robots)",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Cobots (Collaborative Robots)",
    "model": "TP-93-COBOTS-C",
    "tagline": "•\tLightweight, portable, and safe for human collaboration. •\tIntuitive programming interfaces. •\tEquipped with force sensors for collision detection. •\tCost-effective automation for small-medium enterprises (SMEs).",
    "description": "•\tLightweight, portable, and safe for human collaboration.\r\n•\tIntuitive programming interfaces.\r\n•\tEquipped with force sensors for collision detection.\r\n•\tCost-effective automation for small-medium enterprises (SMEs).",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Human-Robot Collaboration",
      "Force & Torque Sensing",
      "Easy Programming",
      "Vision System Integration",
      "Flexible Automation",
      "Safety Certified",
      "PLC Integration"
    ],
    "applications": [
      "Assembly",
      "packaging",
      "lab automation"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146290744.png",
    "images": [
      "http://api.technopac.net/files/1782146290744.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-92",
    "name": "SCARA Robot",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "SCARA Robot",
    "model": "TP-92-SCARA-RO",
    "tagline": "•\t4-axis robotic arm with high-speed operation. •\tCompact design for tight spaces. •\tExcellent for horizontal movements. •\tHigh precision with repeatability.",
    "description": "•\t4-axis robotic arm with high-speed operation.\r\n•\tCompact design for tight spaces.\r\n•\tExcellent for horizontal movements.\r\n•\tHigh precision with repeatability.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "5000 mm/s",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "High-Speed Pick & Place",
      "Precision Assembly",
      "Servo Controlled",
      "PLC Integration",
      "Compact Footprint",
      "Vision System Compatible"
    ],
    "applications": [
      "•\tAssembly (small parts",
      "electronics). •\tPackaging and kitting. •\tPick and place tasks. •\tDispensing adhesives and sealants."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146324136.png",
    "images": [
      "http://api.technopac.net/files/1782146324136.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-91",
    "name": "Head Pickers",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Head Pickers",
    "model": "TP-91-HEAD-PIC",
    "tagline": "•\tDesigned for specific picking applications (e.g., high-speed small object handling). •\tCan handle delicate, lightweight, or irregularly shaped objects. •\tCustomizable grippers for various product types.",
    "description": "•\tDesigned for specific picking applications (e.g., high-speed small object handling).\r\n•\tCan handle delicate, lightweight, or irregularly shaped objects.\r\n•\tCustomizable grippers for various product types.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi-Head Picking System",
      "High-Speed Product Handling",
      "Servo Driven",
      "Vision Guided Picking",
      "Conveyor Synchronization",
      "PLC Controlled"
    ],
    "applications": [
      "Pick",
      "place",
      "sorting",
      "loading"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146337971.png",
    "images": [
      "http://api.technopac.net/files/1782146337971.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-90",
    "name": "Vision Cameras in Automation",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Vision Cameras in Automation",
    "model": "TP-90-VISION-C",
    "tagline": "•\tHigh-resolution imaging for inspection and guidance. •\tAI/ML algorithms for defect detection and pattern recognition. •\tReal-time integration with robotic systems. •\tAdaptable to various lighting and environments.",
    "description": "•\tHigh-resolution imaging for inspection and guidance.\r\n•\tAI/ML algorithms for defect detection and pattern recognition.\r\n•\tReal-time integration with robotic systems.\r\n•\tAdaptable to various lighting and environments.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "AI Vision Inspection",
      "Barcode & QR Code Reading",
      "OCR Verification",
      "Defect Detection",
      "Product Inspection",
      "Robot Guidance",
      "PLC & SCADA Integration"
    ],
    "applications": [
      "Quality inspection",
      "barcode reading"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146397998.png",
    "images": [
      "http://api.technopac.net/files/1782146397998.png",
      "http://api.technopac.net/files/1782146423608.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-89",
    "name": "Soldering Robots",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Soldering Robots",
    "model": "TP-89-SOLDERIN",
    "tagline": "•\tHigh-precision soldering tips with temperature control. •\tAutomated flux application and wire feeding. •\tVision-guided for precise soldering on small components. •\tFlexible programming for multiple soldering patterns.",
    "description": "•\tHigh-precision soldering tips with temperature control.\r\n•\tAutomated flux application and wire feeding.\r\n•\tVision-guided for precise soldering on small components.\r\n•\tFlexible programming for multiple soldering patterns.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Precision Soldering",
      "Temperature Controlled",
      "Multi-Axis Robot",
      "Automatic Solder Feed",
      "Vision Guided Positioning",
      "High Repeatability"
    ],
    "applications": [
      "PCB soldering",
      "electronics assembly"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146442354.png",
    "images": [
      "http://api.technopac.net/files/1782146442354.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-88",
    "name": "Palletizing Robots",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Palletizing Robots",
    "model": "TP-88-PALLETIZ",
    "tagline": "•\tHigh-speed operation for stacking and de-stacking. •\tCompact design for space-saving deployment. •\tIntegrated grippers for handling various sizes and shapes. •\tEasy integration with conveyors and warehouse systems",
    "description": "•\tHigh-speed operation for stacking and de-stacking.\r\n•\tCompact design for space-saving deployment.\r\n•\tIntegrated grippers for handling various sizes and shapes.\r\n•\tEasy integration with conveyors and warehouse systems",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC + Robot Controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "High Payload Capacity",
      "Multi-Pattern Palletizing",
      "Servo Controlled",
      "PLC & HMI Integration",
      "End-of-Line Automation",
      "Automatic Pallet Handling",
      "Safety Fencing Compatible"
    ],
    "applications": [
      "Bag",
      "box",
      "drum palletizing"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146463079.png",
    "images": [
      "http://api.technopac.net/files/1782146463079.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-87",
    "name": "Articulated Robots",
    "categorySlug": "special-purpose-machines",
    "categoryName": "Special purpose machines",
    "subCategoryName": "Articulated Robots",
    "model": "TP-87-ARTICULA",
    "tagline": "•\tMulti-axis flexibility (4 to 7 degrees of freedom). •\tHigh payload capacity and precision. •\tVersatile end-of-arm tooling (EOAT) options. •\tIdeal for complex trajectories and tasks.",
    "description": "•\tMulti-axis flexibility (4 to 7 degrees of freedom).\r\n•\tHigh payload capacity and precision.\r\n•\tVersatile end-of-arm tooling (EOAT) options.\r\n•\tIdeal for complex trajectories and tasks.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "Up to 2000 mm/s per axis",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Teach pendant with robot controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "6-Axis Robot",
      "High Payload Capacity",
      "Vision Integration",
      "PLC & HMI Compatible",
      "Pick & Place",
      "Palletizing",
      "Machine Tending",
      "Welding Support"
    ],
    "applications": [
      "•\tAssembly and disassembly. •\tWelding and cutting. •\tMaterial handling and part transfer. •\tQuality inspection and painting."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146479522.png",
    "images": [
      "http://api.technopac.net/files/1782146479522.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-86",
    "name": "Inspection conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Inspection conveyor",
    "model": "TP-86-INSPECTI",
    "tagline": "An inspection conveyor is a specialized conveyor system designed to transport products or materials to an inspection station, where they are examined for defects, quality assurance, or other checks before moving forward in the production or packaging process.",
    "description": "An inspection conveyor is a specialized conveyor system designed to transport products or materials to an inspection station, where they are examined for defects, quality assurance, or other checks before moving forward in the production or packaging process.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 6000 Units/Hour",
    "speed": "Adjustable",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Stainless Steel Conveyor",
      "Inspection Table",
      "LED Lighting",
      "Variable Speed Drive",
      "Quality Inspection Station",
      "Modular Design"
    ],
    "applications": [
      "Visual inspection in production lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146495329.png",
    "images": [
      "http://api.technopac.net/files/1782146495329.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-85",
    "name": "Screw Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Screw conveyor",
    "model": "TP-85-SCREW-CO",
    "tagline": "A conveyor system that uses a rotating screw or auger to move bulk materials.",
    "description": "A conveyor system that uses a rotating screw or auger to move bulk materials.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 5000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Stainless Steel Construction",
      "Dust-Free Material Transfer",
      "Inclined/Horizontal Conveyor",
      "Variable Speed Drive",
      "Food Grade Design",
      "Hopper Integration"
    ],
    "applications": [
      "Bulk material handling",
      "powders",
      "granules"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146514012.png",
    "images": [
      "http://api.technopac.net/files/1782146514012.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-84",
    "name": "Conveyor with Sealing Machines",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Conveyor with Sealing Machines",
    "model": "TP-84-CONVEYOR",
    "tagline": "Combines conveyor movement with the integration of sealing machines for automatic packaging or sealing.",
    "description": "Combines conveyor movement with the integration of sealing machines for automatic packaging or sealing.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 3000 Packs/Hour",
    "speed": "Adjustable",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC / Manual controls",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous Band Sealing",
      "Adjustable Conveyor Height",
      "Variable Speed Control",
      "Temperature Control",
      "SS304 Construction",
      "Continuous Operation"
    ],
    "applications": [
      "Packaging lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146532633.jpg",
    "images": [
      "http://api.technopac.net/files/1782146532633.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-83",
    "name": "Conveyor for Bagging System",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Conveyor for Bagging System",
    "model": "TP-83-CONVEYOR",
    "tagline": "A conveyor specifically designed to transport bags or pouches into a bagging system for filling, weighing, or sealing.",
    "description": "A conveyor specifically designed to transport bags or pouches into a bagging system for filling, weighing, or sealing.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "200 – 1200 Bags/Hour",
    "speed": "Adjustable, 0.1 to 1.5 m/s",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Heavy Duty Belt Conveyor",
      "Bag Transfer Conveyor",
      "Variable Speed Drive",
      "Integrated with Bagging Machine",
      "SS/MS Construction",
      "Low Maintenance"
    ],
    "applications": [
      "Moving bags for filling and sealing"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146549642.png",
    "images": [
      "http://api.technopac.net/files/1782146549642.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-82",
    "name": "Transfer Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Transfer Conveyor",
    "model": "TP-82-TRANSFER",
    "tagline": "Transfers items from one conveyor line to another or redirects products to different locations in a facility.",
    "description": "Transfers items from one conveyor line to another or redirects products to different locations in a facility.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "Adjustable",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Belt/Roller Conveyor",
      "Variable Speed Control",
      "Modular Design",
      "Heavy Duty Construction",
      "Line Integration",
      "Smooth Product Transfer"
    ],
    "applications": [
      "Transferring products between lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146568148.png",
    "images": [
      "http://api.technopac.net/files/1782146568148.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-81",
    "name": "Outfeed Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Outfeed Conveyor",
    "model": "TP-81-OUTFEED-",
    "tagline": "Moves products or materials from the processing machine or workstation to the next area in the production line.",
    "description": "Moves products or materials from the processing machine or workstation to the next area in the production line.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "Adjustable",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "End-of-Line Conveyor",
      "Variable Speed",
      "Product Accumulation",
      "PLC Integration",
      "Heavy Duty Belt",
      "Low Maintenance"
    ],
    "applications": [
      "Carrying finished products away"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146618669.jpg",
    "images": [
      "http://api.technopac.net/files/1782146618669.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-80",
    "name": "Infeed Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Infeed Conveyor",
    "model": "TP-80-INFEED-C",
    "tagline": "Transfers products into a machine or processing area from a prior system.",
    "description": "Transfers products into a machine or processing area from a prior system.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "Adjustable",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Product Feeding Conveyor",
      "Variable Speed Drive",
      "PLC Compatible",
      "Smooth Product Feeding",
      "Stainless Steel Construction",
      "Modular Design"
    ],
    "applications": [
      "Feeding products to machines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146636048.png",
    "images": [
      "http://api.technopac.net/files/1782146636048.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-79",
    "name": "Telescopic Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Telescopic Conveyor",
    "model": "TP-79-TELESCOP",
    "tagline": "A conveyor that can extend and retract, typically used for loading or unloading goods from trucks or containers.",
    "description": "A conveyor that can extend and retract, typically used for loading or unloading goods from trucks or containers.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "0.2 to 1.0 m/s",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Extendable Conveyor",
      "Adjustable Length",
      "Loading & Unloading Conveyor",
      "Variable Speed Drive",
      "Heavy Duty Construction",
      "Height Adjustable"
    ],
    "applications": [
      "Loading and unloading trucks"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146650369.png",
    "images": [
      "http://api.technopac.net/files/1782146650369.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-78",
    "name": "Rotary Conveyors",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Rotary Conveyors",
    "model": "TP-78-ROTARY-C",
    "tagline": "Provides a rotating movement to move products or items in a circular or oval path.",
    "description": "Provides a rotating movement to move products or items in a circular or oval path.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 – 6000 Units/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Product Accumulation Table",
      "Rotary Transfer System",
      "Stainless Steel Construction",
      "Variable Speed",
      "Smooth Product Rotation",
      "PLC Compatible"
    ],
    "applications": [
      "Accumulation",
      "buffering of products"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146683444.png",
    "images": [
      "http://api.technopac.net/files/1782146683444.png",
      "http://api.technopac.net/files/1782146683452.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-77",
    "name": "Spiral Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Spiral Conveyor",
    "model": "TP-77-SPIRAL-C",
    "tagline": "Used to move products vertically (either up or down) in a compact space.",
    "description": "Used to move products vertically (either up or down) in a compact space.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 – 6000 Units/Hour",
    "speed": "0.2 to 1.5 m/s",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vertical Product Conveying",
      "Space Saving Design",
      "Continuous Flow",
      "Stainless Steel Construction",
      "Variable Speed Drive",
      "Cooling/Buffer Conveyor"
    ],
    "applications": [
      "Vertical conveying of products"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146709628.jpg",
    "images": [
      "http://api.technopac.net/files/1782146709628.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-76",
    "name": "Gravity Roller Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Gravity Roller Conveyor",
    "model": "TP-76-GRAVITY-",
    "tagline": "Uses rollers positioned at an incline to allow products to move using gravity",
    "description": "Uses rollers positioned at an incline to allow products to move using gravity",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 3000 Units/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Non-Powered Conveyor",
      "Heavy Duty Rollers",
      "Modular Design",
      "Adjustable Height",
      "Low Maintenance",
      "Cost-Effective Material Handling"
    ],
    "applications": [
      "Sorting",
      "packing lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146721012.jpg",
    "images": [
      "http://api.technopac.net/files/1782146721012.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-75",
    "name": "Handling Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Handling conveyor",
    "model": "TP-75-HANDLING",
    "tagline": "Specifically designed for the handling of goods, especially during sorting or assembly processes.",
    "description": "Specifically designed for the handling of goods, especially during sorting or assembly processes.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "Adjustable",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Material Handling Conveyor",
      "Belt/Roller Type",
      "Variable Speed Control",
      "Heavy Duty Frame",
      "PLC Integration",
      "Modular Construction"
    ],
    "applications": [
      "Movement of goods between stations"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146744912.jpg",
    "images": [
      "http://api.technopac.net/files/1782146744912.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-74",
    "name": "Belt Conveyor",
    "categorySlug": "conveyors",
    "categoryName": "Industrial Conveyors",
    "subCategoryName": "Belt conveyor",
    "model": "TP-74-BELT-CON",
    "tagline": "A continuous loop of flexible material (belt) used to transport items from one location to another.",
    "description": "A continuous loop of flexible material (belt) used to transport items from one location to another.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "0.1 to 3 m/s",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Food Grade Belt",
      "Variable Speed Drive",
      "Stainless Steel/MS Construction",
      "Inclined/Horizontal Design",
      "Low Maintenance",
      "Continuous Operation"
    ],
    "applications": [
      "Material handling",
      "assembly lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146767638.jpg",
    "images": [
      "http://api.technopac.net/files/1782146767638.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-73",
    "name": "Loading Conveyor",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Loading Conveyor",
    "model": "TP-73-LOADING-",
    "tagline": "Transfers filled bags to the next stage of the production line or to a palletizing station.",
    "description": "Transfers filled bags to the next stage of the production line or to a palletizing station.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 Units/Hour",
    "speed": "Variable speed with VFD",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Truck Loading Conveyor",
      "Inclined Belt Conveyor",
      "Adjustable Height",
      "Heavy Duty Construction",
      "Variable Speed Control",
      "Mobile Conveyor",
      "Easy Loading & Unloading"
    ],
    "applications": [
      "Bag loading",
      "unloading to trucks or lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146795946.jpg",
    "images": [
      "http://api.technopac.net/files/1782146795946.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-72",
    "name": "Pick and Fill Bagging Machines",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Pick and Fill Bagging Machines",
    "model": "TP-72-PICK-AND",
    "tagline": "Automatically picks up bags, places them in the filling position, and fills them with the designated product.",
    "description": "Automatically picks up bags, places them in the filling position, and fills them with the designated product.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 1200 Bags/Hour",
    "speed": "Up to 20 bags/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC-based HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Bag Pick-Up",
      "Automatic Bag Opening",
      "Automatic Filling",
      "Load Cell Based Weighing",
      "High Accuracy Filling",
      "PLC & HMI Control",
      "Servo Driven System",
      "Dust-Free Filling"
    ],
    "applications": [
      "Used in high-volume production environments where fast and efficient bag filling is necessary",
      "such as in food",
      "chemicals",
      "and agricultural industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146822468.png",
    "images": [
      "http://api.technopac.net/files/1782146822468.png",
      "http://api.technopac.net/files/1782146822476.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-71",
    "name": "Double Stitching Machine",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Double Stitching Machine",
    "model": "TP-71-DOUBLE-S",
    "tagline": "Adds a second line of stitching for extra security, often used for heavy-duty bags that need to carry a large volume of material.",
    "description": "Adds a second line of stitching for extra security, often used for heavy-duty bags that need to carry a large volume of material.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 to 600 bags/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Foot pedal / auto cut thread",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Heavy-duty stitching"
    ],
    "applications": [
      "Ideal for packaging heavy products like sand",
      "cement",
      "fertilizer",
      "and chemicals."
    ],
    "imageUrl": "http://api.technopac.net/files/1782291873389.jpg",
    "images": [
      "http://api.technopac.net/files/1782291873389.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-70",
    "name": "Bag Stitching Machine",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Bag Stitching Machine",
    "model": "TP-70-BAG-STIT",
    "tagline": "Stitches the top of the bag shut after it has been filled, often used for burlap, paper, or woven polypropylene bags.",
    "description": "Stitches the top of the bag shut after it has been filled, often used for burlap, paper, or woven polypropylene bags.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 to 600 bags/hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "250W to 500W",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Portable stitching"
    ],
    "applications": [
      "Common in agriculture",
      "construction",
      "and bulk packaging industries for products like cement",
      "grains",
      "or seeds."
    ],
    "imageUrl": "http://api.technopac.net/files/1782149107503.jpg",
    "images": [
      "http://api.technopac.net/files/1782149107503.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-69",
    "name": "Bag Sealing Machine",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Bag Sealing Machine",
    "model": "TP-69-BAG-SEAL",
    "tagline": "Seals the top of a bag after it has been filled to protect the contents and ensure product freshness.",
    "description": "Seals the top of a bag after it has been filled to protect the contents and ensure product freshness.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 to 20 bags/min",
    "speed": "Up to 12 meters/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "Single phase, 230V, 50 Hz",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous sealing"
    ],
    "applications": [
      "Used in food processing",
      "pharmaceuticals",
      "and chemical packaging",
      "especially for bags containing powders",
      "granules",
      "or bulk solids."
    ],
    "imageUrl": "http://api.technopac.net/files/1782146860416.jpg",
    "images": [
      "http://api.technopac.net/files/1782146860416.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-68",
    "name": "Bag Filling Machines",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Bag Filling Machines",
    "model": "TP-68-BAG-FILL",
    "tagline": "Fill pre-made bags with various types of products (powders, granules, pellets, or liquids).",
    "description": "Fill pre-made bags with various types of products (powders, granules, pellets, or liquids).",
    "priceEstimate": "Contact for Quotation",
    "capacity": "200 to 600 bags/hour",
    "speed": "Up to 12 meters/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "Single phase, 230V, 50 Hz",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Gravity filling"
    ],
    "applications": [
      "Common in food",
      "chemicals",
      "agricultural products",
      "and construction materials industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1782291908596.jpg",
    "images": [
      "http://api.technopac.net/files/1782291908596.jpg",
      "http://api.technopac.net/files/1782291909077.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-67",
    "name": "Bagging Machines for Granules",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Bagging Machines for Granules",
    "model": "TP-67-BAGGING-",
    "tagline": "Tailored for packing granular products such as seeds, rice, sugar, grains, fertilizers, and other small solid items.",
    "description": "Tailored for packing granular products such as seeds, rice, sugar, grains, fertilizers, and other small solid items.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "200 – 1200 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "3–5 kW approx",
    "controlSystem": "PLC-based system",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Load Cell Based Weighing",
      "High Accuracy Filling",
      "Automatic Bag Clamping",
      "PLC & HMI Control",
      "Dust-Free Filling",
      "Conveyor Integration",
      "Suitable for Free-Flowing Granules"
    ],
    "applications": [
      "Food packaging",
      "chemical",
      "and agricultural industries for packing products like grains",
      "seeds",
      "fertilizers",
      "or granular detergents."
    ],
    "imageUrl": "http://api.technopac.net/files/1782149138079.jpg",
    "images": [
      "http://api.technopac.net/files/1782149138079.jpg",
      "http://api.technopac.net/files/1789134121970.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-66",
    "name": "Bagging Machines for Powder",
    "categorySlug": "bagging-mc",
    "categoryName": "Bagging mc",
    "subCategoryName": "Bagging Machines for Powder",
    "model": "TP-66-BAGGING-",
    "tagline": "Specifically designed to pack fine powders into bags with high accuracy and minimal dusting.",
    "description": "Specifically designed to pack fine powders into bags with high accuracy and minimal dusting.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "200 – 1000 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "3 Phase, 440V, 50 Hz",
    "controlSystem": "PLC with touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Auger Filling System",
      "Dust-Free Filling",
      "Load Cell Based Weighing",
      "PLC & HMI Control",
      "High Filling Accuracy",
      "Automatic Bag Clamping",
      "Conveyor Integration"
    ],
    "applications": [
      "Used in industries like food",
      "chemicals",
      "pharmaceuticals",
      "and agriculture to pack powders like flour",
      "sugar",
      "spices"
    ],
    "imageUrl": "http://api.technopac.net/files/1782146847999.png",
    "images": [
      "http://api.technopac.net/files/1782146847999.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-65",
    "name": "Palletizing Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Palletizing Machine",
    "model": "TP-65-PALLETIZ",
    "tagline": "A palletizing machine automates the process of stacking and organizing products (such as cases, bags, or containers) onto a pallet for storage or shipping. It is a critical part of the end-of-line packaging process.",
    "description": "A palletizing machine automates the process of stacking and organizing products (such as cases, bags, or containers) onto a pallet for storage or shipping. It is a critical part of the end-of-line packaging process.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 40 Pallets/Hour",
    "speed": "Up to 10 pallets/hour",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Robotic Palletizing",
      "Automatic Layer Formation",
      "Servo Controlled",
      "PLC & HMI Control",
      "High Payload Capacity",
      "End-of-Line Automation",
      "Safety Fencing Compatible"
    ],
    "applications": [
      "Pallet stacking in warehouses"
    ],
    "imageUrl": "http://api.technopac.net/files/1782148346997.png",
    "images": [
      "http://api.technopac.net/files/1782148346997.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-64",
    "name": "Case Erector",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Case Erector",
    "model": "TP-64-CASE-ERE",
    "tagline": "Automatically forms and erects cardboard boxes (cases) from flat, pre-cut cardboard sheets, preparing them for product filling and sealing.",
    "description": "Automatically forms and erects cardboard boxes (cases) from flat, pre-cut cardboard sheets, preparing them for product filling and sealing.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "Up to 20 cases/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Continuous Web Sealing",
      "Heat Sealing Technology",
      "PLC & HMI Control",
      "Servo Driven Film Feeding",
      "High-Speed Operation",
      "Leak-Proof Sealing",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Carton forming in packaging lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1788329684227.png",
    "images": [
      "http://api.technopac.net/files/1788329684227.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-63",
    "name": "Web Sealing Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Web Sealing Machine",
    "model": "TP-63-WEB-SEAL",
    "tagline": "Seals continuous rolls of plastic film (web) to form packaging, often used for pouch and bag packaging.",
    "description": "Seals continuous rolls of plastic film (web) to form packaging, often used for pouch and bag packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 60 Pallets/Hour",
    "speed": "Up to 100 m/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Digital temperature controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Film Wrapping",
      "Turntable Type",
      "Pre-Stretch Film System",
      "Adjustable Wrapping Cycles",
      "PLC Controlled",
      "Pallet Stabilization",
      "Heavy-Duty Construction"
    ],
    "applications": [
      "Film sealing in packaging lines"
    ],
    "imageUrl": "http://api.technopac.net/files/1782138222148.webp",
    "images": [
      "http://api.technopac.net/files/1782138222148.webp"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-62",
    "name": "Stretch Wrapping Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Stretch Wrapping Machine",
    "model": "TP-62-STRETCH-",
    "tagline": "Wraps products or pallets with stretch film to hold them together securely for transportation or storage.",
    "description": "Wraps products or pallets with stretch film to hold them together securely for transportation or storage.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 60 Pallets/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC or manual control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Turntable Stretch Wrapper",
      "Pre-Stretch Film System",
      "PLC Controlled",
      "Adjustable Wrapping Cycles",
      "Automatic Film Cutter",
      "Heavy-Duty Construction"
    ],
    "applications": [
      "Pallet wrapping"
    ],
    "imageUrl": "http://api.technopac.net/files/1782138135574.jpg",
    "images": [
      "http://api.technopac.net/files/1782138135574.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-61",
    "name": "Tray Sealing Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Tray Sealing Machine",
    "model": "TP-61-TRAY-SEA",
    "tagline": "Seals products in trays, typically with a plastic film or a lid, often used for fresh or prepared food packaging.",
    "description": "Seals products in trays, typically with a plastic film or a lid, often used for fresh or prepared food packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 80 Trays/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Heat Sealing",
      "MAP (Modified Atmosphere Packaging) Compatible",
      "PLC Controlled",
      "Servo Driven",
      "Leak-Proof Sealing",
      "SS304 Construction"
    ],
    "applications": [
      "Ready meals",
      "bakery",
      "fresh food"
    ],
    "imageUrl": "http://api.technopac.net/files/1782138078089.jpg",
    "images": [
      "http://api.technopac.net/files/1782138078089.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-60",
    "name": "L-Sealer with shrink tunnel",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "L-Sealer",
    "model": "TP-60-L-SEALER",
    "tagline": "Seals and cuts plastic film to create a protective bag around a product or group of products.",
    "description": "Seals and cuts plastic film to create a protective bag around a product or group of products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Manual or semi-automatic",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "L-Bar Sealing",
      "Shrink Tunnel Integration",
      "PLC Control",
      "Adjustable Temperature",
      "High-Speed Wrapping",
      "Compact Design"
    ],
    "applications": [
      "Pouches",
      "bags sealing"
    ],
    "imageUrl": "http://api.technopac.net/files/1782138047761.jpg",
    "images": [
      "http://api.technopac.net/files/1782138047761.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-59",
    "name": "Shrink Wrap Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Shrink Wrap Machine",
    "model": "TP-59-SHRINK-W",
    "tagline": "Wraps products in plastic shrink film, which shrinks tightly around the item when heat is applied.",
    "description": "Wraps products in plastic shrink film, which shrinks tightly around the item when heat is applied.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 80 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Manual / Semi-automatic",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Film Wrapping",
      "Heat Shrink Technology",
      "PLC Controlled",
      "Adjustable Conveyor Speed",
      "High-Speed Operation",
      "SS304 Construction"
    ],
    "applications": [
      "Food",
      "beverages",
      "pharmaceuticals"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137876160.jpg",
    "images": [
      "http://api.technopac.net/files/1782137876160.jpg",
      "http://api.technopac.net/files/1782137928871.webp"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-58",
    "name": "Shrink Tunnel",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Shrink Tunnel",
    "model": "TP-58-SHRINK-T",
    "tagline": "Uses heat to shrink plastic film around packaged products or groups of products for protection and presentation.",
    "description": "Uses heat to shrink plastic film around packaged products or groups of products for protection and presentation.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 80 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Digital temperature controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Uniform Heat Distribution",
      "Adjustable Temperature Control",
      "Variable Conveyor Speed",
      "Energy-Efficient Heating System",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Shrink film packaging"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137854511.JPG",
    "images": [
      "http://api.technopac.net/files/1782137854511.JPG",
      "http://api.technopac.net/files/1782137854513.JPG",
      "http://api.technopac.net/files/1782137854514.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-57",
    "name": "Tapping Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Tapping Machine",
    "model": "TP-57-TAPPING-",
    "tagline": "Used to tap or place caps (especially cork or screw-type) onto containers, often with precision.",
    "description": "Used to tap or place caps (especially cork or screw-type) onto containers, often with precision.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "600 – 1800 Cartons/Hour",
    "speed": "Up to 100 bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Top & Bottom Tape Sealing",
      "Adjustable Carton Size",
      "Side Belt Drive",
      "PLC Control (Optional)",
      "Continuous Operation",
      "Heavy-Duty Frame"
    ],
    "applications": [
      "Bottles with screw caps"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137809815.webp",
    "images": [
      "http://api.technopac.net/files/1782137809815.webp"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-54",
    "name": "Inner Capping Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Capping Machine",
    "model": "TP-54-INNER-CA",
    "tagline": "Applies caps to containers while also applying tamper-evident seals or secondary capping (such as foil seals) between the primary cap and the container.",
    "description": "Applies caps to containers while also applying tamper-evident seals or secondary capping (such as foil seals) between the primary cap and the container.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 to 120 bottles/min",
    "speed": "Up to 120 caps/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Screw cap sealing"
    ],
    "applications": [
      "Bottling plants",
      "pharma industries"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137727917.jpg",
    "images": [
      "http://api.technopac.net/files/1782137727917.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-47",
    "name": "Labelling Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Labelling machine",
    "model": "TP-47-LABELLIN",
    "tagline": "Applies labels to products, containers, or packaging.",
    "description": "Applies labels to products, containers, or packaging.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 to 120 bottles/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Self-adhesive labeling"
    ],
    "applications": [
      "Bottles",
      "jars",
      "cans"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137711342.jpg",
    "images": [
      "http://api.technopac.net/files/1782137711342.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-46",
    "name": "Blister Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Blister Packing Machine",
    "model": "TP-46-BLISTER-",
    "tagline": "A blister packing machine forms and seals plastic blister packs (usually with a backing of paperboard or foil) around a product, commonly used for small consumer goods, pharmaceuticals, or hardware items.",
    "description": "A blister packing machine forms and seals plastic blister packs (usually with a backing of paperboard or foil) around a product, commonly used for small consumer goods, pharmaceuticals, or hardware items.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 to 40 cycles/min",
    "speed": "Up to 40 cycles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Thermoforming"
    ],
    "applications": [
      "Pharmaceuticals",
      "candies"
    ],
    "imageUrl": "http://api.technopac.net/files/1788246757893.jpg",
    "images": [
      "http://api.technopac.net/files/1788246757893.jpg",
      "http://api.technopac.net/files/1788246757895.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-45",
    "name": "Induction Sealing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Induction Sealing Machine",
    "model": "TP-45-INDUCTIO",
    "tagline": "Seals the cap of a container (usually plastic or metal) using induction heat to create a hermetic seal.",
    "description": "Seals the cap of a container (usually plastic or metal) using induction heat to create a hermetic seal.",
    "priceEstimate": "Contact for Quotation",
    "capacity": ": 20 to 60 bottles/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Digital timer and power controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Leak-proof foil sealing"
    ],
    "applications": [
      "Bottles",
      "jars with induction foil"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137469256.jpg",
    "images": [
      "http://api.technopac.net/files/1782137469256.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-44",
    "name": "Flow Wrapping Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Flow Wrapping Machine",
    "model": "TP-44-FLOW-WRA",
    "tagline": "Wraps products in a flexible film to keep them sealed and protected.",
    "description": "Wraps products in a flexible film to keep them sealed and protected.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 – 300 Packs/Minute",
    "speed": "Up to 150 packs/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Horizontal Flow Wrap (HFFS)",
      "Servo Driven",
      "Photoelectric Film Tracking",
      "PLC & HMI Control",
      "Date Coding Compatible",
      "Nitrogen Flushing (Optional)",
      "High-Speed Packaging"
    ],
    "applications": [
      "Snacks",
      "bakery",
      "confectionery"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137426728.JPG",
    "images": [
      "http://api.technopac.net/files/1782137426728.JPG",
      "http://api.technopac.net/files/1782137426740.JPG",
      "http://api.technopac.net/files/1782137426752.jpeg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-43",
    "name": "Vacuum Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Vacuum Packing Machine",
    "model": "TP-43-VACUUM-P",
    "tagline": "Removes air from the package and seals it to extend the shelf life of products.",
    "description": "Removes air from the package and seals it to extend the shelf life of products. 1. Single chamber vacuum packing machines 2. Double chamber Vacuum packing machines",
    "priceEstimate": "Contact for Quotation",
    "capacity": "2 to 6 cycles/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Digital programmable controller",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Air removal",
      "shelf-life extension"
    ],
    "applications": [
      "Meat",
      "cheese",
      "food products"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137387162.jpg",
    "images": [
      "http://api.technopac.net/files/1782137387162.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-42",
    "name": "Dip Tea Packing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Dip Tea Packing Machine",
    "model": "TP-42-DIP-TEA-",
    "tagline": "Specifically designed for packaging tea into bags or pouches.",
    "description": "Specifically designed for packaging tea into bags or pouches.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 to 40 packs/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Tea bag with string"
    ],
    "applications": [
      "Tea",
      "herbs",
      "spices"
    ],
    "imageUrl": "http://api.technopac.net/files/1782137357363.jpg",
    "images": [
      "http://api.technopac.net/files/1782137357363.jpg",
      "http://api.technopac.net/files/1782137364141.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-41",
    "name": "Capping Machine",
    "categorySlug": "secondary-packing",
    "categoryName": "Secondary packing",
    "subCategoryName": "Capping Machine",
    "model": "TP-41-CAPPING-",
    "tagline": "Used to apply caps onto bottles, jars, or containers.",
    "description": "Used to apply caps onto bottles, jars, or containers.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 200 Bottles/Minute",
    "speed": "Up to 100 bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Screw Capping",
      "ROPP Capping",
      "Press-On Capping",
      "Servo Controlled",
      "PLC & HMI",
      "No Bottle-No Cap System",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Bottles",
      "jars",
      "containers"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136943855.jpg",
    "images": [
      "http://api.technopac.net/files/1782136943855.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-40",
    "name": "Pick and Fill Sealing Machine",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Pick and Fill Sealing Machine",
    "model": "TP-40-PICK-AND",
    "tagline": ": Automates the process of placing items into containers or packaging trays.",
    "description": "Automates the process of placing items into containers or packaging trays.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "300 – 1200 Bags/Hour",
    "speed": "Up to 50 packs/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Automatic Bag Picking",
      "Filling & Sealing",
      "PLC Controlled",
      "Servo Driven",
      "Load Cell Weighing",
      "High Accuracy",
      "Conveyor Integration",
      "Dust-Free Operation"
    ],
    "applications": [
      "Powders",
      "granules",
      "snacks"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136915567.jpg",
    "images": [
      "http://api.technopac.net/files/1782136915567.jpg",
      "http://api.technopac.net/files/1782136915581.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-39",
    "name": "Vertical form fill sealing machines for groceries",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "VFFS machine",
    "model": "TP-39-VERTICAL",
    "tagline": "Used for packaging products in pre-formed pouches. It creates pouches from flat film, fills them with product, and seals them.",
    "description": "Highly helpful for all kinds of fill free flowing Granules like chemicals, food grains, pulses, seeds, salt ,sugar ,pesticides. \r\nFeatures Using PLC controls and Touch Screen / HMI Our unique mechanical design with the servo drive system for flim feed systems allows for accurate positioning and easy adjustment. Paper cutting position and web tracking can be adjusted through touch screen during continues running Self centering paper roll holding with pneumatic collect Having the alarming for no film. \r\nOptional: Batch coding device [Inject/ hot foil coding]. The Screw type in feeding conveyor, the gas flushing device, the outtake conveyor, the hole puncher and extra-large bag formers",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vertical Form-Fill-Seal (VFFS)",
      "Servo Driven",
      "PLC & HMI",
      "Collar Type Forming",
      "Date Coding Compatible",
      "Nitrogen Flushing (Optional)",
      "Multi-Pouch Formats"
    ],
    "applications": [
      "Powder products like spices",
      "flour"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136827465.jpg",
    "images": [
      "http://api.technopac.net/files/1782136827465.jpg",
      "http://api.technopac.net/files/1782136827467.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-38",
    "name": "Continuous band sealing machine CBS H 910 EHS",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous band sealer",
    "model": "TP-38-CONTINUO",
    "tagline": "To seal biscuits, cookies pouches",
    "description": "Description: Continuous band sealing machine suits for Pharmaceuticals, chemical industries, dairy, cosmetic, food & groceries, seed processing units, automobile spare parts, electronic spare and online and offline Packaging of respective product range.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 to 1000 pouches/hr",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "1750Lx 730Wx 1200H(mm)",
    "features": [
      "Continuous sealing",
      "temperature control"
    ],
    "applications": [
      "Food industries like Biscuits"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136747864.jpg",
    "images": [
      "http://api.technopac.net/files/1782136747864.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-37",
    "name": "Continuous band sealing CSM H 910",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous band sealer",
    "model": "TP-37-CONTINUO",
    "tagline": "To seal pouches",
    "description": "Continuous band sealing machine suits for Pharmaceuticals, chemical industries, dairy, cosmetic, food & groceries, seed processing units, automobile spare parts, electronic spare and online and offline Packaging of respective product range.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 2000 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "1750Lx 730Wx 1200H(mm)",
    "features": [
      "Horizontal Band Sealing",
      "Temperature Control",
      "Variable Speed Conveyor",
      "Continuous Sealing",
      "SS304 Construction"
    ],
    "applications": [
      "Food",
      "pharma",
      "chemicals"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136497943.JPG",
    "images": [
      "http://api.technopac.net/files/1782136497943.JPG"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-36",
    "name": "Continuous band sealing V 910 FC",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous band sealer",
    "model": "TP-36-CONTINUO",
    "tagline": "To seal heavy bags",
    "description": "Continuous band sealing machine suits for Pharmaceuticals, chemical industries, dairy, cosmetic, food & groceries, seed processing units, automobile spare parts, electronic spare and online and offline Packaging of respective product range.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 2000 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "1750Lx 730Wx 1430H(mm)",
    "features": [
      "Vertical Band Sealing",
      "Conveyor Type",
      "Variable Speed",
      "Digital Temperature Control",
      "Continuous Operation"
    ],
    "applications": [
      "Food",
      "Pharma",
      "chemical"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136464360.jpg",
    "images": [
      "http://api.technopac.net/files/1782136464360.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-35",
    "name": "Continuous band sealing V 710",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous band sealer",
    "model": "TP-35-CONTINUO",
    "tagline": "To seal small pouches",
    "description": "Continuous band sealing machine suits for Pharmaceuticals, chemical industries, dairy, cosmetic, food & groceries, seed processing units, automobile spare parts, electronic spare and online and offline Packaging of respective product range.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 1500 Packs/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "1100Lx 500Wx 950H(mm)",
    "features": [
      "Vertical Sealing",
      "Compact Design",
      "Adjustable Conveyor Height",
      "Digital Temperature Controller",
      "SS Construction"
    ],
    "applications": [
      "Food",
      "pharma",
      "chemical"
    ],
    "imageUrl": "http://api.technopac.net/files/1781603649957.jpg",
    "images": [
      "http://api.technopac.net/files/1781603649957.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-34",
    "name": "Continuous band sealing machine V 910 NF",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous band sealer",
    "model": "TP-34-CONTINUO",
    "tagline": "To seal pouches",
    "description": "Continuous band sealing machine suits for Pharmaceuticals, chemical industries, dairy, cosmetic, food & groceries, seed processing units, automobile spare parts, electronic spare and online and offline Packaging of respective product range.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 2000 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "1750Lx 730Wx 1430H(mm)",
    "features": [
      "Vertical Continuous Band Sealer",
      "Nitrogen Flush Ready",
      "Digital Temperature Control",
      "Heavy Duty Conveyor"
    ],
    "applications": [
      "Food",
      "Pharma",
      "Chemical"
    ],
    "imageUrl": "http://api.technopac.net/files/1781603621153.JPG",
    "images": [
      "http://api.technopac.net/files/1781603621153.JPG",
      "http://api.technopac.net/files/1781603621169.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-33",
    "name": "Continuous Band sealers (Semi-automatic) CSM V 910",
    "categorySlug": "packing-machines",
    "categoryName": "Packing machines",
    "subCategoryName": "Continuous band sealer",
    "model": "TP-33-CONTINUO",
    "tagline": "To seal pouches",
    "description": "This machine is used for sealing various pre-made pouches and it is a best sealing equipment to be widely used in food & groceries, seed processing units, pharmaceuticals, chemical industries, dairy, cosmetic, automobile spare parts, electronic spare and online and offline packaging of respective product range.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 2000 Bags/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "1750Lx 730Wx 1430H(mm)",
    "features": [
      "Vertical Band Sealing",
      "Continuous Operation",
      "Adjustable Conveyor",
      "Digital Temperature Controller",
      "Stainless Steel Body"
    ],
    "applications": [
      "Food",
      "Pharma and Chemical"
    ],
    "imageUrl": "http://api.technopac.net/files/1781603591910.JPG",
    "images": [
      "http://api.technopac.net/files/1781603591910.JPG",
      "http://api.technopac.net/files/1781603591915.JPG",
      "http://api.technopac.net/files/1781603593124.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-32",
    "name": "Bottle Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Bottle Filling Machine",
    "model": "TP-32-BOTTLE-F",
    "tagline": "Used for filling liquid or semi-liquid products into bottles, such as water, beverages, sauces, or detergents.",
    "description": "Used for filling liquid or semi-liquid products into bottles, such as water, beverages, sauces, or detergents.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 200 Bottles/Minute",
    "speed": "Up to 200 bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric/Piston Filling",
      "Servo Controlled",
      "Anti-Drip Nozzles",
      "PLC & HMI",
      "High Filling Accuracy",
      "No Bottle-No Fill"
    ],
    "applications": [
      "Water",
      "oils",
      "juices filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136354866.png",
    "images": [
      "http://api.technopac.net/files/1782136354866.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-31",
    "name": "Tins Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Tins Filling Machine",
    "model": "TP-31-TINS-FIL",
    "tagline": "Specifically designed to fill tins (metal containers) with products like canned food, beverages, or other liquids.",
    "description": "Specifically designed to fill tins (metal containers) with products like canned food, beverages, or other liquids.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 120 Tins/Minute",
    "speed": "Up to 60 tins/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC / Semi-automatic",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Load Cell/Volumetric Filling",
      "Servo Controlled",
      "High Accuracy Filling",
      "No Container-No Fill",
      "Stainless Steel Construction",
      "Conveyor Integration"
    ],
    "applications": [
      "Oils",
      "liquids filling in tins"
    ],
    "imageUrl": "http://api.technopac.net/files/1788168365772.png",
    "images": [
      "http://api.technopac.net/files/1788168365772.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-30",
    "name": "Pouch Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Pouch Filling Machine",
    "model": "TP-30-POUCH-FI",
    "tagline": "Used for filling pouches (typically flexible packaging) with liquids, powders, or solids.",
    "description": "Used for filling pouches (typically flexible packaging) with liquids, powders, or solids.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 to 80 pouches/min",
    "speed": "Up to 80 pouches/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi-head filling"
    ],
    "applications": [
      "Liquids",
      "powders",
      "granules filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136254913.png",
    "images": [
      "http://api.technopac.net/files/1782136254913.png",
      "http://api.technopac.net/files/1782136254916.JPG",
      "http://api.technopac.net/files/1782136254937.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-29",
    "name": "Granule Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Granule Filling Machine",
    "model": "TP-29-GRANULE-",
    "tagline": "Designed for filling granular products like sugar, salt, rice, or coffee beans into containers.",
    "description": "Designed for filling granular products like sugar, salt, rice, or coffee beans into containers.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "30 to 60 packs/min",
    "speed": "Up to 60 packs/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC / Semi-automatic",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vibratory feeding"
    ],
    "applications": [
      "Granules",
      "powders filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1782135980064.png",
    "images": [
      "http://api.technopac.net/files/1782135980064.png",
      "http://api.technopac.net/files/1782135980065.jpg",
      "http://api.technopac.net/files/1782135980065.jpg",
      "http://api.technopac.net/files/1782136054426.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-28",
    "name": "Cup Filler Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Cup Filler Machine",
    "model": "TP-28-CUP-FILL",
    "tagline": "Used to fill pre-formed cups (often plastic or paper) with products like yogurt, pudding, or other semi-liquid food products.",
    "description": "Used to fill pre-formed cups (often plastic or paper) with products like yogurt, pudding, or other semi-liquid food products.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 100 Cups/Minute",
    "speed": "Up to 60 cups/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC based control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Volumetric Cup Filling",
      "Adjustable Cup Volume",
      "PLC & HMI Control",
      "Servo Driven",
      "High Accuracy Filling",
      "SS304 Construction"
    ],
    "applications": [
      "Yogurt",
      "pudding",
      "sauces filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1782135829189.png",
    "images": [
      "http://api.technopac.net/files/1782135829189.png",
      "http://api.technopac.net/files/1782136577496.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-27",
    "name": "Multi Head Weigher Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Multi Head Weigher Machine",
    "model": "TP-27-MULTI-HE",
    "tagline": "A machine designed to weigh and fill products using multiple weighing heads for precise portion control.",
    "description": "A machine designed to weigh and fill products using multiple weighing heads for precise portion control.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 to 100 packs/min",
    "speed": "Up to 100 packs/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touchscreen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "10–14 heads"
    ],
    "applications": [
      "Snacks",
      "granules",
      "nuts",
      "candies"
    ],
    "imageUrl": "http://api.technopac.net/files/1782135489029.jpg",
    "images": [
      "http://api.technopac.net/files/1782135489029.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-26",
    "name": "Six Head Filling Machines",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Six Head Filling Machines",
    "model": "TP-26-SIX-HEAD",
    "tagline": "A filling machine with six nozzles or heads to fill containers in parallel.",
    "description": "A filling machine with six nozzles or heads to fill containers in parallel.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 – 240 Bottles/Minute",
    "speed": "Up to 180 bottles/min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with touch screen",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "6-Head Servo Filling",
      "Anti-Drip Nozzles",
      "PLC & HMI Control",
      "No Bottle-No Fill",
      "High-Speed Filling",
      "Stainless Steel Construction"
    ],
    "applications": [
      "High-speed liquid filling"
    ],
    "imageUrl": "http://api.technopac.net/files/1782136179106.png",
    "images": [
      "http://api.technopac.net/files/1782136179106.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-25",
    "name": "Four Head Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Four Head Filling Machine",
    "model": "TP-25-FOUR-HEA",
    "tagline": "A filling machine with four heads for filling multiple containers at the same time.",
    "description": "A filling machine with four heads for filling multiple containers at the same time.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "40 – 160 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "4-Head Filling System",
      "Servo Driven",
      "Anti-Drip Nozzles",
      "PLC Control",
      "High Filling Accuracy",
      "SS304 Construction"
    ],
    "applications": [
      "Typically used in larger production lines or high-volume operations",
      "especially in the beverage and food industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1782136140061.png",
    "images": [
      "http://api.technopac.net/files/1782136140061.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-24",
    "name": "Two Head Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Two Head Filling Machine",
    "model": "TP-24-TWO-HEAD",
    "tagline": "A filling machine that uses two nozzles or heads to fill two containers simultaneously.",
    "description": "A filling machine that uses two nozzles or heads to fill two containers simultaneously.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "20 – 80 Bottles/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Dual Nozzle Filling",
      "Volumetric/Piston Filling",
      "Anti-Drip System",
      "PLC & HMI",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Suitable for industries that need faster filling speeds but still require precision."
    ],
    "imageUrl": "http://api.technopac.net/files/1782136069725.png",
    "images": [
      "http://api.technopac.net/files/1782136069725.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-23",
    "name": "Single Head Filling Machine",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Single Head Filling Machine",
    "model": "TP-23-SINGLE-H",
    "tagline": ": A filling machine with one nozzle or head for filling products into containers.",
    "description": "A filling machine with one nozzle or head for filling products into containers.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Single Nozzle Filling",
      "Manual Container Loading",
      "Compact Design",
      "Adjustable Filling Volume",
      "SS304 Construction"
    ],
    "applications": [
      "Used for small batches or industries that require slower speeds but high accuracy."
    ],
    "imageUrl": "http://api.technopac.net/files/1782135357509.png",
    "images": [
      "http://api.technopac.net/files/1782135357509.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-22",
    "name": "Liquid Filling Machines",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Liquid Filling Machines",
    "model": "TP-22-LIQUID-F",
    "tagline": "Designed specifically for filling liquid products such as beverages, oils, or chemicals into bottles or other containers.",
    "description": "Designed specifically for filling liquid products such as beverages, oils, or chemicals into bottles or other containers.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "60 to 120 bottles/min",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Piston / Gravity filling"
    ],
    "applications": [
      "Common in beverage",
      "cosmetic",
      "and pharmaceutical industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1793340888785.png",
    "images": [
      "http://api.technopac.net/files/1793340888785.png",
      "http://api.technopac.net/files/1793340889882.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-21",
    "name": "Two Head Linear Weigher",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Two Head Linear Weigher",
    "model": "TP-21-TWO-HEAD",
    "tagline": "A variation of the linear weigher that uses two weighing heads for increased speed and efficiency.",
    "description": "A variation of the linear weigher that uses two weighing heads for increased speed and efficiency.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 40 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "2-Head Linear Weighing",
      "Load Cell Technology",
      "PLC Control",
      "High Accuracy",
      "VFFS Compatible",
      "Stainless Steel Construction"
    ],
    "applications": [
      "Similar to the linear weigher but often used for products requiring higher output and faster filling speeds."
    ],
    "imageUrl": "http://api.technopac.net/files/1789130706075.png",
    "images": [
      "http://api.technopac.net/files/1789130706075.png",
      "http://api.technopac.net/files/1789130706086.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-20",
    "name": "Linear Weigher",
    "categorySlug": "filling-machines",
    "categoryName": "Filling machines",
    "subCategoryName": "Linear weigher",
    "model": "TP-20-LINEAR-W",
    "tagline": "Used for measuring and filling products into containers by weight, typically in a linear arrangement.",
    "description": "Used for measuring and filling products into containers by weight, typically in a linear arrangement.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "10 – 60 Packs/Minute",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Load Cell Weighing",
      "High Accuracy",
      "PLC Controlled",
      "Multi-Recipe Memory",
      "VFFS Integration",
      "SS304 Construction"
    ],
    "applications": [
      "Common in the food industry (e.g.",
      "for dry ingredients like rice",
      "pasta",
      "or candy)",
      "pharmaceuticals",
      "and chemicals."
    ],
    "imageUrl": "http://api.technopac.net/files/1788520211447.jpg",
    "images": [
      "http://api.technopac.net/files/1788520211447.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-19",
    "name": "Solar Panels",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Solar Panels",
    "model": "TP-19-SOLAR-PA",
    "tagline": "Solar panels are devices that convert sunlight into electricity using photovoltaic (PV) cells.",
    "description": "Solar panels are devices that convert sunlight into electricity using photovoltaic (PV) cells. They are typically mounted on rooftops, open fields, or integrated into various devices for generating renewable energy.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1 – 1000 kW System Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "On-Grid System",
      "Off-Grid System",
      "Hybrid Solar System",
      "Rooftop Installation",
      "Energy Saving",
      "Industrial Power Backup",
      "MNRE Compliant"
    ],
    "applications": [
      "Power generation for industrial",
      "residential"
    ],
    "imageUrl": "http://api.technopac.net/files/1782135019232.png",
    "images": [
      "http://api.technopac.net/files/1782135019232.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-18",
    "name": "Solar Dryers for Processing Food Items",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Solar Dryers for Processing Food Items",
    "model": "TP-18-SOLAR-DR",
    "tagline": "Solar dryers use solar energy to dehydrate and preserve fruits, vegetables, spices, fish, and meat.",
    "description": "Solar dryers use solar energy to dehydrate and preserve fruits, vegetables, spices, fish, and meat. They are designed to trap heat from the sun, reduce humidity levels, and maintain optimal airflow to dry food products effectively",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 1000 kg/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Solar-Powered Drying",
      "Energy Efficient",
      "Hygienic Drying Chamber",
      "Uniform Air Circulation",
      "SS304 Trays",
      "Eco-Friendly Design"
    ],
    "applications": [
      "Drying fruits",
      "vegetables",
      "spices"
    ],
    "imageUrl": "http://api.technopac.net/files/1782134909144.png",
    "images": [
      "http://api.technopac.net/files/1782134909144.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-17",
    "name": "Retort Technology Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Retort Technology Machine",
    "model": "TP-17-RETORT-T",
    "tagline": "A retort technology machine is a device used for sterilizing and preserving food products in hermetically sealed packaging such as cans, pouches, or jars.",
    "description": "A retort technology machine is a device used for sterilizing and preserving food products in hermetically sealed packaging such as cans, pouches, or jars. It uses high-temperature steam or hot water under pressure to kill bacteria, enzymes, and other microorganisms, extending shelf life and ensuring food safety.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 5000 Packs/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "PLC with temperature & pressure control",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Steam/Water Spray Retort",
      "High-Pressure Sterilization",
      "PLC & HMI Control",
      "F₀ Value Monitoring",
      "Recipe Management",
      "Data Logging",
      "SS316/SS304 Construction",
      "GMP Compliant"
    ],
    "applications": [
      "Sterilization of packaged foods"
    ],
    "imageUrl": "http://api.technopac.net/files/1782134851591.png",
    "images": [
      "http://api.technopac.net/files/1782134851591.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-16",
    "name": "Vegetable Cutting Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Vegetable Cutting Machine",
    "model": "TP-16-VEGETABL",
    "tagline": "A machine designed for cutting vegetables into various shapes, sizes, and forms (e.g., slices, cubes, strips",
    "description": "A machine designed for cutting vegetables into various shapes, sizes, and forms (e.g., slices, cubes, strips",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 2000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi-Cut Blades",
      "Dice/Slice/Julienne Cutting",
      "Adjustable Cutting Size",
      "SS304 Construction",
      "High-Speed Operation",
      "Easy Cleaning",
      "Food Grade Design"
    ],
    "applications": [
      "Used in food processing",
      "catering",
      "and restaurant kitchens for bulk vegetable preparation."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134715249.png",
    "images": [
      "http://api.technopac.net/files/1782134715249.png",
      "http://api.technopac.net/files/1782134715257.webp"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-15",
    "name": "UV Tunnel",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "UV Tunnel",
    "model": "TP-15-UV-TUNNE",
    "tagline": "A device used for sanitizing or sterilizing products by exposing them to ultraviolet (UV) light.",
    "description": "A device used for sanitizing or sterilizing products by exposing them to ultraviolet (UV) light.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "1000 – 6000 Containers/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "UV Sterilization",
      "Germicidal UV Lamps",
      "Conveyor Integrated",
      "Adjustable Conveyor Speed",
      "SS304 Construction",
      "PLC Compatible"
    ],
    "applications": [
      "Common in the food and beverage industry",
      "pharmaceutical packaging",
      "and medical device sterilization."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134549787.png",
    "images": [
      "http://api.technopac.net/files/1782134549787.png",
      "http://api.technopac.net/files/1782134549794.jpeg",
      "http://api.technopac.net/files/1782134549794.jpg",
      "http://api.technopac.net/files/1782134549795.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-14",
    "name": "Shifter",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Shifter",
    "model": "TP-14-SHIFTER",
    "tagline": "A machine used for separating finer particles from coarse materials, often used in flour mills, spices, and powder production.",
    "description": "A machine used for separating finer particles from coarse materials, often used in flour mills, spices, and powder production.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 3000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Vibro Screening",
      "Multi-Deck Sieving",
      "Dust-Free Operation",
      "SS304 Construction",
      "Low Noise",
      "Easy Mesh Replacement"
    ],
    "applications": [
      "Food and pharmaceutical industries",
      "and chemical processing."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134039814.png",
    "images": [
      "http://api.technopac.net/files/1782134039814.png",
      "http://api.technopac.net/files/1788000422147.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-13",
    "name": "Mixing tank",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Mixing Tank",
    "model": "TP-13-MIXING-T",
    "tagline": ": A large tank used to blend liquids or semi-solids, usually for large-scale production processes.",
    "description": "A large tank used to blend liquids or semi-solids, usually for large-scale production processes.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100 – 10,000 Litres/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304/SS316 Construction",
      "Agitator Mixer",
      "Jacketed Tank (Optional)",
      "CIP Compatible",
      "Bottom Discharge Valve",
      "Variable Speed Mixing"
    ],
    "applications": [
      "Used in food processing (sauces",
      "soups)",
      "pharmaceuticals",
      "chemicals",
      "and cosmetics."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134006867.jpg",
    "images": [
      "http://api.technopac.net/files/1782134006867.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-12",
    "name": "Grading Machine",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Grading Machine",
    "model": "TP-12-GRADING-",
    "tagline": "Used to sort products based on size, weight, or other characteristics.",
    "description": "Used to sort products based on size, weight, or other characteristics.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Size Grading",
      "Roller/Belt Type",
      "Adjustable Sorting",
      "High Throughput",
      "Food Grade Construction",
      "Low Maintenance"
    ],
    "applications": [
      "Often used for fruits",
      "vegetables",
      "nuts",
      "and other agricultural products."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134097009.png",
    "images": [
      "http://api.technopac.net/files/1782134097009.png",
      "http://api.technopac.net/files/1782134283800.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-11",
    "name": "Destoner",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Destoner",
    "model": "TP-11-DESTONER",
    "tagline": "A machine used to remove stones, dirt, and other foreign particles from food grains, seeds, or nuts.",
    "description": "A machine used to remove stones, dirt, and other foreign particles from food grains, seeds, or nuts.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 5000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Gravity Destoning",
      "High Separation Efficiency",
      "Air Blower System",
      "Adjustable Deck",
      "Low Power Consumption",
      "SS Contact Parts"
    ],
    "applications": [
      "Common in agriculture and food processing industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1782133896612.png",
    "images": [
      "http://api.technopac.net/files/1782133896612.png",
      "http://api.technopac.net/files/1782133896619.jpeg",
      "http://api.technopac.net/files/1782133896623.jpeg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-10",
    "name": "Juice Processing Unit",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Juice Processing Unit",
    "model": "TP-10-JUICE-PR",
    "tagline": "A system designed for the extraction, processing, and packaging of juice from fruits or vegetables.",
    "description": "A system designed for the extraction, processing, and packaging of juice from fruits or vegetables.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 10,000 Litres/Hour (LPH)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Fruit Washing",
      "Pulp Extraction",
      "Mixing",
      "Pasteurization",
      "Storage Tanks",
      "CIP System",
      "PLC Controlled",
      "Complete Juice Processing Line"
    ],
    "applications": [
      ": Common in the beverage industry for juice production."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134122801.png",
    "images": [
      "http://api.technopac.net/files/1782134122801.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-9",
    "name": "RO Water Processing Unit",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "RO Water Processing Unit",
    "model": "TP-9-RO-WATER",
    "tagline": "A water filtration system that uses reverse osmosis (RO) to remove impurities from water.",
    "description": "A water filtration system that uses reverse osmosis (RO) to remove impurities from water.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "500 – 20,000 Litres/Hour (LPH)",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Multi-Stage Filtration",
      "Reverse Osmosis",
      "UV Sterilization",
      "Ozonation",
      "SS304 Piping",
      "PLC Control",
      "CIP Compatible"
    ],
    "applications": [
      "Used in food and beverage processing",
      "pharmaceuticals",
      "and water treatment."
    ],
    "imageUrl": "http://api.technopac.net/files/1782133774568.png",
    "images": [
      "http://api.technopac.net/files/1782133774568.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-8",
    "name": "Roaster",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Roaster",
    "model": "TP-8-ROASTER",
    "tagline": "A machine used for roasting food products (such as coffee beans, nuts, or seeds) at high temperatures.",
    "description": "A machine used for roasting food products (such as coffee beans, nuts, or seeds) at high temperatures.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 1000 kg/Batch",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Uniform Roasting",
      "Electric/Gas Heating",
      "Temperature Control",
      "Drum Type Roaster",
      "PLC Control (Optional)",
      "SS304 Construction"
    ],
    "applications": [
      "Coffee",
      "nuts",
      "and other food industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1787999523658.png",
    "images": [
      "http://api.technopac.net/files/1787999523658.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-7",
    "name": "Pulveriser",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Pulverizer",
    "model": "TP-7-PULVERIS",
    "tagline": "A machine used to crush or grind materials into fine powder.",
    "description": "A machine used to crush or grind materials into fine powder.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "50 – 3000 kg/Hour",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "Fine Grinding",
      "Hammer Mill/Pin Mill Technology",
      "Dust Collection System",
      "SS304 Contact Parts",
      "Adjustable Mesh Size",
      "High-Efficiency Pulverizing",
      "Low Maintenance"
    ],
    "applications": [
      "Used in the food industry (spices",
      "flour)",
      "pharmaceuticals",
      "chemicals",
      "and plastics."
    ],
    "imageUrl": "http://api.technopac.net/files/1782133427367.jpg",
    "images": [
      "http://api.technopac.net/files/1782133427367.jpg",
      "http://api.technopac.net/files/1782133427367.jpeg",
      "http://api.technopac.net/files/1782133427368.jpeg",
      "http://api.technopac.net/files/1789130580672.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-6",
    "name": "Silo",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Silo",
    "model": "TP-6-SILO",
    "tagline": "Large storage containers used for holding bulk materials such as grains, powders, or other raw ingredients",
    "description": "Large storage containers used for holding bulk materials such as grains, powders, or other raw ingredients",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Common in agriculture",
      "food processing",
      "and chemical industries."
    ],
    "imageUrl": "http://api.technopac.net/files/1782133743275.png",
    "images": [
      "http://api.technopac.net/files/1782133743275.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-5",
    "name": "Sigma mixer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Sigma mixer",
    "model": "TP-5-SIGMA-MI",
    "tagline": "A heavy-duty mixing machine used for thick, pasty materials, especially in the food, chemical, and pharmaceutical industries.",
    "description": "A heavy-duty mixing machine used for thick, pasty materials, especially in the food, chemical, and pharmaceutical industries.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Used in dough mixing",
      "food preparation",
      "and processing of viscous substances."
    ],
    "imageUrl": "http://api.technopac.net/files/1782133835223.png",
    "images": [
      "http://api.technopac.net/files/1782133835223.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-4",
    "name": "Mixer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Mixer",
    "model": "TP-4-MIXER",
    "tagline": "Used to mix ingredients uniformly, ensuring consistent texture, flavour, or appearance in the final product.",
    "description": "Used to mix ingredients uniformly, ensuring consistent texture, flavour, or appearance in the final product.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Widely used in bakeries",
      "food manufacturing",
      "pharmaceuticals",
      "and cosmetics."
    ],
    "imageUrl": "http://api.technopac.net/files/1782133145729.jpg",
    "images": [
      "http://api.technopac.net/files/1782133145729.jpg"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-3",
    "name": "Fryer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Fryer",
    "model": "TP-3-FRYER",
    "tagline": "Used for deep-frying food items by submerging them in hot oil.",
    "description": "Used for deep-frying food items by submerging them in hot oil.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Common in food processing and cooking (e.g.",
      "fried snacks",
      "potatoes",
      "chicken)."
    ],
    "imageUrl": "http://api.technopac.net/files/1782134333894.png",
    "images": [
      "http://api.technopac.net/files/1782134333894.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-2",
    "name": "Dryer",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Dryer",
    "model": "TP-2-DRYER",
    "tagline": "Removes moisture from food or other materials to preserve them or prepare them for further processing.",
    "description": "Removes moisture from food or other materials to preserve them or prepare them for further processing.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "Custom Capacity",
    "speed": "20 - 60 Units / Min",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Siemens / Delta PLC with Touchscreen HMI",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Used in food processing",
      "pharmaceuticals",
      "and chemicals"
    ],
    "imageUrl": "http://api.technopac.net/files/1782132940045.png",
    "images": [
      "http://api.technopac.net/files/1782132940045.png",
      "http://api.technopac.net/files/1782134389556.png"
    ],
    "isPopular": false,
    "isFeatured": false
  },
  {
    "id": "tp-m-1",
    "name": "Blender",
    "categorySlug": "processing-machines",
    "categoryName": "Processing machines",
    "subCategoryName": "Blender",
    "model": "TP-1-BLENDER",
    "tagline": "Mixing",
    "description": "Used for mixing, pureeing, or emulsifying ingredients into a homogeneous mixture.",
    "priceEstimate": "Contact for Quotation",
    "capacity": "100-1000",
    "speed": "20 - 100 RPM (variable)",
    "materialGrade": "SS304 / SS316 Sanitary Food Grade",
    "powerRequirement": "230V / 415V AC, 50 Hz, 3-Phase",
    "controlSystem": "Manual / PLC with VFD",
    "dimensions": "Customizable to Plant Layout",
    "features": [
      "SS304 / SS316 food and pharma contact parts",
      "Pneumatic and motorized high-precision dosing/handling",
      "Digital touch panel with multi-recipe memory",
      "Emergency safety stop & interlocked safety guarding",
      "Tool-less quick changeover design"
    ],
    "applications": [
      "Food",
      "pharma",
      "chemical mixing"
    ],
    "imageUrl": "http://api.technopac.net/files/1779518409185.jpg",
    "images": [
      "http://api.technopac.net/files/1779518409185.jpg",
      "http://api.technopac.net/files/1782132878137.png",
      "http://api.technopac.net/files/1782132878176.png"
    ],
    "isPopular": false,
    "isFeatured": false
  }
];

export const TURNKEY_CONFIGURATOR = {
  industries: [
    { id: 'food', name: 'Food & Spices', icon: '🌶️', defaultSpeed: '60 bpm' },
    { id: 'pharma', name: 'Pharma & Biotech', icon: '💊', defaultSpeed: '90 bpm' },
    { id: 'chemical', name: 'Chemicals & Agrochemicals', icon: '🧪', defaultSpeed: '45 bpm' },
    { id: 'fmcg', name: 'FMCG & Personal Care', icon: '🧴', defaultSpeed: '100 bpm' },
    { id: 'coir', name: 'Coir Pith & Agro Bulk', icon: '🌴', defaultSpeed: '400 bags/hr' },
  ],
  formats: [
    { id: 'vffs', name: 'Pouch / Sachet (VFFS)', speedRange: '40 - 120 bpm' },
    { id: 'bottle', name: 'Rigid Bottle / Jar', speedRange: '30 - 120 bpm' },
    { id: 'bulk_bag', name: 'Open Mouth Bag (10-50kg)', speedRange: '300 - 600 bags/hr' },
    { id: 'can', name: 'Tin Can Seaming', speedRange: '25 - 60 cans/min' },
  ],
};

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
    id: 1,
    name: "Rajesh Kumar",
    clientName: "Rajesh Kumar (ITC Limited)",
    position: "Production Manager",
    company: "ITC Limited",
    location: "Mumbai, India",
    rating: 5,
    text: "Technopac's VFFS machines have revolutionized our snack packaging line. The precision and speed are unmatched. We've seen a 40% increase in productivity since installation.",
    industry: "Food & Beverage",
    verified: true
  },
  {
    id: 2,
    name: "Sarah Chen",
    clientName: "Sarah Chen (Nestlé)",
    position: "Operations Director",
    company: "Nestlé",
    location: "Singapore",
    rating: 5,
    text: "The multi-head weighing machine from Technopac has exceeded our expectations. Accurate weighing and consistent portion control have improved our product quality significantly.",
    industry: "Food Processing",
    verified: true
  },
  {
    id: 3,
    name: "Dr. Amit Patel",
    clientName: "Dr. Amit Patel (Aavin Dairy)",
    position: "Plant Head",
    company: "Aavin Dairy",
    location: "Chennai, India",
    rating: 5,
    text: "Their bottle filling and capping line has been running flawlessly for 2 years. The after-sales support and maintenance service is exceptional. Highly recommended!",
    industry: "Dairy",
    verified: true
  },
  {
    id: 4,
    name: "Michael Thompson",
    clientName: "Michael Thompson (P&G)",
    position: "Engineering Manager",
    company: "P&G",
    location: "Ohio, USA",
    rating: 5,
    text: "Technopac delivered a complete packaging solution that integrated seamlessly with our existing production line. Their engineering expertise is world-class.",
    industry: "Consumer Goods",
    verified: true
  },
  {
    id: 5,
    name: "Priya Sharma",
    clientName: "Priya Sharma (Britannia Industries)",
    position: "Quality Head",
    company: "Britannia Industries",
    location: "Bangalore, India",
    rating: 5,
    text: "The automated pouch packaging system has eliminated manual errors and improved our packaging consistency. ROI was achieved within 18 months.",
    industry: "Biscuits & Snacks",
    verified: true
  },
  {
    id: 6,
    name: "James Wilson",
    clientName: "James Wilson (Unigen Pharmaceuticals)",
    position: "Production Supervisor",
    company: "Unigen Pharmaceuticals",
    location: "London, UK",
    rating: 5,
    text: "GMP compliant machinery with precise controls. Perfect for our pharmaceutical packaging requirements. The training provided by their team was comprehensive.",
    industry: "Pharmaceuticals",
    verified: true
  }
];

export const IMPACT_METRICS = [
  { number: "98%", label: "Customer Satisfaction" },
  { number: "40%", label: "Average Productivity Increase" },
  { number: "18", label: "Months Average ROI" },
  { number: "99.5%", label: "Machine Uptime" }
];
