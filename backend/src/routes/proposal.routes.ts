import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import { generateProposalPdf, ProposalPayload } from "../utils/proposalGenerator";
import { auditLogger } from "../services/auditLogger.service";
import { AuthedRequest, optionalAuth } from "../middleware/auth";
import { proposalLimiter } from "../middleware/rateLimit";

const router = Router();
router.use(proposalLimiter);
router.use(optionalAuth);

// Standard Technopac Machinery Engineering Presets
export const TECHNOPAC_PROPOSAL_PRESETS = [
  {
    id: "vffs-multihead",
    name: "Continuous-Motion VFFS Form-Fill-Seal Packaging Line",
    model: "TP-VFFS-100C",
    industry: "Snacks, Grains, Confectionery & Spices",
    throughput: "80 - 120 Bags/Min",
    powerKw: "4.8 kW / 3 Phase",
    specs: [
      "14-Head Multihead Weigher with Dimple Pan SS316",
      "Continuous-Motion Servo Pull-Down Belts & Rotary Jaw",
      "Siemens S7-1200 PLC with 10.1-inch Color Touch HMI",
      "Gas Flushing / Nitrogen Purge System for Shelf Life",
      "Photocell Eye-Mark Registration & Hot-Foil Coder",
      "Safety Interlocked Polycarbonate Enclosures",
    ],
    defaultPrice: 1850000,
    typicalReplacedLabor: 6,
    materialScrapReduction: 75,
  },
  {
    id: "auger-powder",
    name: "Servo-Driven Cleanroom Auger Powder Packaging Line",
    model: "TP-AUG-50S",
    industry: "Dairy Powders, Spices, Flour & Nutraceuticals",
    throughput: "40 - 65 Bags/Min",
    powerKw: "4.2 kW / 3 Phase",
    specs: [
      "Servo-Driven Metering Auger Tooling with SS316 Contact Parts",
      "Split-Hopper Design for Quick CIP Washdown Sanitation",
      "Negative-Pressure Dust Extraction Shroud & De-Aerator",
      "Delta Motion Controller with Recipe Memory Storage",
      "Bottom-Up Pouch Filling Eliminating Dust Dispersion",
      "Inline Checkweigher with Servo Reject Arm",
    ],
    defaultPrice: 1450000,
    typicalReplacedLabor: 5,
    materialScrapReduction: 80,
  },
  {
    id: "liquid-bottling",
    name: "Rotary Ghee & Edible Oil Monoblock Bottling Line",
    model: "TP-MONO-60B",
    industry: "Edible Oils, Ghee, Syrups & Condiments",
    throughput: "50 - 75 Bottles/Min",
    powerKw: "6.5 kW / 3 Phase",
    specs: [
      "12-Head Rotary Gravimetric Liquid Filling Monoblock",
      "Automated Bottle Infeed Turntable & Air Rinsing System",
      "Servo Capping Turret for ROPP & Plastic Screw Caps",
      "No-Bottle-No-Fill Pneumatic Sensor Interlocks",
      "SS316 Tri-Clover Sanitary Valves and CIP Piping",
      "Automated Wrap-Around Labeler with Batch Inkjet Coder",
    ],
    defaultPrice: 2450000,
    typicalReplacedLabor: 8,
    materialScrapReduction: 70,
  },
  {
    id: "case-packer",
    name: "Fully Automated End-of-Line Secondary Case Packer & Taper",
    model: "TP-CASE-25D",
    industry: "FMCG, Food & Beverage, Pharma Secondary Packaging",
    throughput: "20 - 30 Cases/Min",
    powerKw: "7.8 kW / 3 Phase",
    specs: [
      "High-Speed Delta Robotic Carton Pick & Place Erector",
      "Bottom & Top Flap Folding with BoPP Tape Sealing",
      "Synchronized Collation Infeed Belt Conveyor",
      "Allen-Bradley CompactLogix PLC with E-Stop Safety Gate",
      "Low Tape & Low Carton Magazine Sensor Alarms",
      "Integrated Automatic Palletizing Robot Interface",
    ],
    defaultPrice: 3250000,
    typicalReplacedLabor: 10,
    materialScrapReduction: 85,
  },
];

const EquipmentItemSchema = z.object({
  name: z.string().min(1),
  model: z.string().min(1),
  throughput: z.string().min(1),
  powerKw: z.string().min(1),
  specs: z.array(z.string()).min(1),
  quantity: z.number().int().positive().default(1),
  unitPrice: z.number().positive(),
  totalPrice: z.number().positive(),
});

const ProposalRequestSchema = z.object({
  presetId: z.string().optional(),
  client: z.object({
    companyName: z.string().min(2, "Company name is required"),
    contactPerson: z.string().min(2, "Contact person name is required"),
    designation: z.string().optional(),
    email: z.string().email("Valid email required"),
    phone: z.string().min(8, "Valid phone number required"),
    city: z.string().min(2, "City is required"),
    state: z.string().min(2, "State is required"),
    gstin: z.string().optional(),
  }),
  projectTitle: z.string().optional(),
  industry: z.string().optional(),
  targetProduct: z.string().optional(),
  customEquipment: z.array(EquipmentItemSchema).optional(),
  customPrice: z.number().positive().optional(),
  roi: z
    .object({
      annualLaborSavings: z.number().optional(),
      annualScrapSavings: z.number().optional(),
      totalAnnualSavings: z.number().optional(),
      paybackMonths: z.number().optional(),
      fiveYearNetRoi: z.number().optional(),
    })
    .optional(),
  commercialTerms: z
    .object({
      advancePercent: z.number().optional(),
      fatPercent: z.number().optional(),
      commissioningPercent: z.number().optional(),
      deliveryWeeks: z.string().optional(),
      warrantyMonths: z.number().optional(),
      fatDetails: z.string().optional(),
    })
    .optional(),
});

// GET /api/proposals/presets
router.get("/presets", (_req: Request, res: Response) => {
  return res.json({
    success: true,
    count: TECHNOPAC_PROPOSAL_PRESETS.length,
    presets: TECHNOPAC_PROPOSAL_PRESETS,
  });
});

// Helper to construct ProposalPayload
function buildProposalPayload(parsed: z.infer<typeof ProposalRequestSchema>): ProposalPayload {
  const proposalRef = `TP-PRP-2026-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const selectedPreset = TECHNOPAC_PROPOSAL_PRESETS.find((p) => p.id === parsed.presetId) || TECHNOPAC_PROPOSAL_PRESETS[0];

  let equipment: ProposalPayload["equipment"] = [];
  let subtotal = 0;

  if (parsed.customEquipment && parsed.customEquipment.length > 0) {
    equipment = parsed.customEquipment;
    subtotal = equipment.reduce((sum, item) => sum + item.totalPrice, 0);
  } else {
    const unitPrice = parsed.customPrice || selectedPreset.defaultPrice;
    equipment = [
      {
        name: selectedPreset.name,
        model: selectedPreset.model,
        throughput: selectedPreset.throughput,
        powerKw: selectedPreset.powerKw,
        specs: selectedPreset.specs,
        quantity: 1,
        unitPrice,
        totalPrice: unitPrice,
      },
    ];
    subtotal = unitPrice;
  }

  const projectTitle = parsed.projectTitle || `${selectedPreset.name} Installation Project`;
  const industry = parsed.industry || selectedPreset.industry;

  return {
    proposalRef,
    client: parsed.client,
    projectTitle,
    industry,
    targetProduct: parsed.targetProduct,
    equipment,
    subtotal,
    roi: parsed.roi,
    commercialTerms: parsed.commercialTerms,
  };
}

// POST /api/proposals/generate - Generates proposal and returns JSON or PDF buffer based on request
router.post("/generate", async (req: AuthedRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = ProposalRequestSchema.parse(req.body);
    const proposalData = buildProposalPayload(parsed);

    // Audit log this proposal generation for IT Operations and Compliance
    await auditLogger.log({
      action: "PROPOSAL_GENERATED",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: "EngineeringProposal",
      resourceId: proposalData.proposalRef,
      details: {
        proposalRef: proposalData.proposalRef,
        clientCompany: proposalData.client.companyName,
        contactPerson: proposalData.client.contactPerson,
        subtotal: proposalData.subtotal,
        equipmentModel: proposalData.equipment[0]?.model,
      },
      status: "SUCCESS",
    });

    const isDownloadRequested =
      req.query.download === "true" ||
      req.headers["accept"] === "application/pdf" ||
      req.body.downloadPdf === true;

    if (isDownloadRequested) {
      const pdfBuffer = await generateProposalPdf(proposalData);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="Technopac_Engineering_Proposal_${proposalData.proposalRef}.pdf"`
      );
      res.setHeader("Content-Length", pdfBuffer.length);
      return res.end(pdfBuffer);
    }

    // Return structured JSON response with summary and download metadata
    return res.json({
      success: true,
      proposalRef: proposalData.proposalRef,
      projectTitle: proposalData.projectTitle,
      client: proposalData.client,
      equipment: proposalData.equipment,
      financials: {
        subtotal: proposalData.subtotal,
        gstRatePercent: 18,
        gstAmount: Math.round(proposalData.subtotal * 0.18),
        grandTotal: Math.round(proposalData.subtotal * 1.18),
      },
      roi: proposalData.roi,
      commercialTerms: proposalData.commercialTerms,
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Validation failed", details: err.errors });
    }
    next(err);
  }
});

// POST /api/proposals/download-pdf - Always generates and streams the PDF directly
router.post("/download-pdf", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = ProposalRequestSchema.parse(req.body);
    const proposalData = buildProposalPayload(parsed);

    const pdfBuffer = await generateProposalPdf(proposalData);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Technopac_Engineering_Proposal_${proposalData.proposalRef}.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.end(pdfBuffer);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Validation failed", details: err.errors });
    }
    next(err);
  }
});

export default router;
