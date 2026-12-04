import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "./lib/prisma";

export async function seedIndustrialPortals() {
  console.log("⚡ Starting Technopac Industrial Enterprise Database Seeding...");

  const passwordHash = await bcrypt.hash("TechnoMart@2026", 10);

  // 1. Create Enterprise Persona Users
  const clientUser = await prisma.user.upsert({
    where: { email: "client@parleagro.com" },
    update: { role: "CLIENT" },
    create: {
      name: "Suresh Menon (Plant Head)",
      email: "client@parleagro.com",
      phone: "+91 98432 00101",
      passwordHash,
      role: "CLIENT",
      accountType: "B2B",
      isVerified: true,
    },
  });

  const engineerUser = await prisma.user.upsert({
    where: { email: "engineer@technopac.net" },
    update: { role: "ENGINEER" },
    create: {
      name: "Ramesh Kannan (Senior Field Specialist)",
      email: "engineer@technopac.net",
      phone: "+91 98432 62378",
      passwordHash,
      role: "ENGINEER",
      accountType: "B2B",
      isVerified: true,
    },
  });

  const supplierUser = await prisma.user.upsert({
    where: { email: "supplier@festopneumatics.com" },
    update: { role: "SUPPLIER" },
    create: {
      name: "Vikram Rathore (Industrial OEM Sales)",
      email: "supplier@festopneumatics.com",
      phone: "+91 98432 00202",
      passwordHash,
      role: "SUPPLIER",
      accountType: "B2B",
      isVerified: true,
    },
  });

  const distributorUser = await prisma.user.upsert({
    where: { email: "distributor@ceylonpack.lk" },
    update: { role: "DISTRIBUTOR" },
    create: {
      name: "Chaminda Silva (Country Director)",
      email: "distributor@ceylonpack.lk",
      phone: "+94 77 123 4567",
      passwordHash,
      role: "DISTRIBUTOR",
      accountType: "B2B",
      isVerified: true,
    },
  });

  console.log("✔ Created/Updated Enterprise Persona Users");

  // 2. Seed Commissioned Machines for Client
  const machine1 = await prisma.commissionedMachine.upsert({
    where: { serialNumber: "TP-2024-VFFS-108" },
    update: {},
    create: {
      serialNumber: "TP-2024-VFFS-108",
      modelNumber: "TP-VFFS-400M",
      machineName: "14-Head High Speed Collar Type VFFS System",
      categorySlug: "packing-machines",
      clientId: clientUser.id,
      clientCompany: "Parle Agro Foods Pvt Ltd",
      plantLocation: "Hosur Unit 2, Tamil Nadu",
      commissionDate: new Date("2024-03-15"),
      warrantyExpiry: new Date("2026-03-15"),
      amcStatus: "ACTIVE",
      operatingStatus: "RUNNING",
      currentOee: 92.4,
      currentAvailability: 96.5,
      currentPerformance: 97.2,
      currentQuality: 98.6,
      lineSpeed: 120.0,
      motorTempC: 51.8,
      vibrationRms: 1.6,
      pneumaticPressureBar: 6.2,
      totalCycles: BigInt(8452910),
      lastServiceDate: new Date("2026-10-10"),
      nextServiceDue: new Date("2026-12-10"),
    },
  });

  const machine2 = await prisma.commissionedMachine.upsert({
    where: { serialNumber: "TP-2023-FLOW-042" },
    update: {},
    create: {
      serialNumber: "TP-2023-FLOW-042",
      modelNumber: "TP-FW-350S",
      machineName: "Triple-Servo Horizontal Flow Wrap Packaging Line",
      categorySlug: "packing-machines",
      clientId: clientUser.id,
      clientCompany: "Parle Agro Foods Pvt Ltd",
      plantLocation: "Hosur Unit 2, Tamil Nadu",
      commissionDate: new Date("2023-08-20"),
      warrantyExpiry: new Date("2025-08-20"),
      amcStatus: "ACTIVE",
      operatingStatus: "RUNNING",
      currentOee: 89.1,
      currentAvailability: 94.0,
      currentPerformance: 95.8,
      currentQuality: 99.0,
      lineSpeed: 240.0,
      motorTempC: 48.5,
      vibrationRms: 1.4,
      pneumaticPressureBar: 6.0,
      totalCycles: BigInt(14210300),
      lastServiceDate: new Date("2026-09-18"),
      nextServiceDue: new Date("2026-11-25"),
    },
  });

  const machine3 = await prisma.commissionedMachine.upsert({
    where: { serialNumber: "TP-2024-ROT-019" },
    update: {},
    create: {
      serialNumber: "TP-2024-ROT-019",
      modelNumber: "TP-RPF-800",
      machineName: "8-Station Rotary Premade Pouch Nitrogen Fill-Seal Unit",
      categorySlug: "filling-machines",
      clientId: clientUser.id,
      clientCompany: "Parle Agro Foods Pvt Ltd",
      plantLocation: "Hosur Unit 2, Tamil Nadu",
      commissionDate: new Date("2024-06-10"),
      warrantyExpiry: new Date("2026-06-10"),
      amcStatus: "ACTIVE",
      operatingStatus: "MAINTENANCE",
      currentOee: 78.5,
      currentAvailability: 82.0,
      currentPerformance: 96.0,
      currentQuality: 99.7,
      lineSpeed: 55.0,
      motorTempC: 56.2,
      vibrationRms: 2.3,
      pneumaticPressureBar: 5.8,
      totalCycles: BigInt(3190450),
      lastServiceDate: new Date("2026-11-01"),
      nextServiceDue: new Date("2026-11-18"),
    },
  });

  console.log("✔ Commissioned Machines Seeded (3 Units)");

  // 3. Seed Time-Series Telemetry Points
  const now = Date.now();
  const telemetryRecords = [];
  for (let i = 24; i >= 0; i--) {
    const timestamp = new Date(now - i * 3600 * 1000);
    telemetryRecords.push({
      machineId: machine1.id,
      timestamp,
      oee: Number((90 + Math.sin(i / 3) * 3.5).toFixed(1)),
      availability: Number((95 + Math.sin(i / 2) * 2).toFixed(1)),
      performance: Number((96 + Math.cos(i / 4) * 2).toFixed(1)),
      quality: Number((98.5 + (Math.random() * 0.8)).toFixed(1)),
      speedBpm: Number((118 + Math.sin(i) * 4).toFixed(0)),
      motorTempC: Number((50 + Math.cos(i / 2) * 3).toFixed(1)),
      vibrationRms: Number((1.5 + Math.random() * 0.4).toFixed(2)),
      pneumaticPressureBar: Number((6.1 + Math.random() * 0.3).toFixed(2)),
      status: "RUNNING",
      cyclesDelta: 7200,
    });
  }
  await prisma.machineTelemetryLog.createMany({ data: telemetryRecords });
  console.log(`✔ Generated ${telemetryRecords.length} Telemetry Points`);

  // 4. Seed Engineering Vault Documents
  await prisma.engineeringDocument.createMany({
    data: [
      {
        machineId: machine1.id,
        productModel: "TP-VFFS-400M",
        docType: "PID_SCHEMATIC",
        title: "P&ID Process & Instrumentation Diagram — Multihead VFFS Line",
        fileName: "TP-VFFS-400M-PID-REV4.pdf",
        fileUrl: "/documents/TP-VFFS-400M-PID-REV4.pdf",
        fileSizeBytes: 4892000,
        version: "v4.2",
        classification: "CONFIDENTIAL",
      },
      {
        machineId: machine1.id,
        productModel: "TP-VFFS-400M",
        docType: "ELECTRICAL_CAD",
        title: "Electrical Control Panel Wiring Diagram (Siemens S7-1500 / Delta VFD)",
        fileName: "TP-VFFS-ELEC-415V-SCHEMATIC.dwg",
        fileUrl: "/documents/TP-VFFS-ELEC-415V-SCHEMATIC.dwg",
        fileSizeBytes: 8940000,
        version: "v2.0",
        classification: "CONFIDENTIAL",
      },
      {
        machineId: machine1.id,
        productModel: "TP-VFFS-400M",
        docType: "OPERATION_MANUAL",
        title: "Operator Manual & Quick Start Maintenance Handbook",
        fileName: "TP-VFFS-USER-MANUAL-EN.pdf",
        fileUrl: "/documents/TP-VFFS-USER-MANUAL-EN.pdf",
        fileSizeBytes: 12450000,
        version: "v3.1",
        classification: "PUBLIC",
      },
      {
        machineId: machine1.id,
        productModel: "TP-VFFS-400M",
        docType: "FAT_CERTIFICATE",
        title: "Coimbatore Works Factory Acceptance Testing (FAT) Sign-off Certificate",
        fileName: "FAT-SIGN-OFF-TP-2024-VFFS-108.pdf",
        fileUrl: "/documents/FAT-SIGN-OFF-TP-2024-VFFS-108.pdf",
        fileSizeBytes: 1820000,
        version: "v1.0",
        classification: "RESTRICTED",
      },
    ],
  });
  console.log("✔ Engineering Vault Documents Seeded");

  // 5. Seed Field Service Tickets
  await prisma.serviceTicket.upsert({
    where: { ticketNumber: "SRV-2026-0042" },
    update: {},
    create: {
      ticketNumber: "SRV-2026-0042",
      clientId: clientUser.id,
      machineId: machine3.id,
      ticketType: "BREAKDOWN",
      priority: "CRITICAL",
      status: "DISPATCHED",
      title: "Rotary Pouch Station 4 Vacuum Gripper Seal Pressure Drop",
      issueDescription: "Station 4 nitrogen seal drops from 6.0 bar to 4.2 bar during continuous 60bpm cycle. Intermittent pouch seal defect observed.",
      plantLocation: "Parle Agro Hosur Plant Unit 2",
      contactPerson: "Suresh Menon",
      contactPhone: "+91 98432 00101",
      assignedEngineer: "Ramesh Kannan",
      assignedEngineerPhone: "+91 98432 62378",
      loggedAt: new Date(Date.now() - 3 * 3600 * 1000),
      dispatchedAt: new Date(Date.now() - 1 * 3600 * 1000),
    },
  });

  await prisma.serviceTicket.upsert({
    where: { ticketNumber: "SRV-2026-0038" },
    update: {},
    create: {
      ticketNumber: "SRV-2026-0038",
      clientId: clientUser.id,
      machineId: machine1.id,
      ticketType: "PREVENTIVE",
      priority: "MEDIUM",
      status: "RESOLVED",
      title: "Quarterly Scheduled PM — Multihead Ultrasonic Sensor Calibration",
      issueDescription: "Check weigher 14-bucket tare calibration and replace Teflon sealing tape on cross-seal jaws.",
      plantLocation: "Parle Agro Hosur Plant Unit 2",
      contactPerson: "Suresh Menon",
      contactPhone: "+91 98432 00101",
      assignedEngineer: "Ramesh Kannan",
      assignedEngineerPhone: "+91 98432 62378",
      rootCause: "Wear and tear on Teflon thermal barrier tape after 2,500 operating hours.",
      actionTaken: "Replaced dual Teflon strips, recalibrated 14 load cells with certified 500g test weights. Passed repeatability test.",
      sparesReplacedJson: [
        { partNo: "SP-TEF-400", name: "Teflon Sealing Tape 50mm", qty: 2 },
        { partNo: "SP-LC-CAL", name: "Load Cell Buffer Bushing", qty: 4 },
      ],
      loggedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000),
      dispatchedAt: new Date(Date.now() - 7 * 24 * 3600 * 1000),
      resolvedAt: new Date(Date.now() - 6 * 24 * 3600 * 1000),
      downtimeMinutes: 180,
    },
  });
  console.log("✔ Field Service Tickets Seeded");

  // 6. Seed Preventive Maintenance Schedules
  await prisma.preventiveMaintenanceSchedule.createMany({
    data: [
      {
        machineId: machine1.id,
        taskTitle: "Heating Element Resistance & Seal Jaw Alignment Check",
        frequency: "MONTHLY",
        component: "SEAL_JAWS",
        lastCompleted: new Date("2026-10-10"),
        nextDueDate: new Date("2026-11-20"),
        status: "DUE_SOON",
        checklistJson: [
          { check: "Measure Nichrome element resistance (Target: 14.2 Ohm +/- 5%)", status: "PENDING" },
          { check: "Verify pneumatic cylinder stroke synchronization", status: "PENDING" },
          { check: "Inspect thermocouple wire sheath integrity", status: "PENDING" },
        ],
        assignedTechnician: "Ramesh Kannan",
      },
      {
        machineId: machine1.id,
        taskTitle: "Main Servo Planetary Gearbox Synthetic Lubricant Flush",
        frequency: "ANNUAL",
        component: "SERVO_MOTOR",
        lastCompleted: new Date("2025-11-15"),
        nextDueDate: new Date("2026-11-30"),
        status: "SCHEDULED",
        checklistJson: [
          { check: "Drain Mobil SHC 630 gear oil and inspect for metal fines", status: "PENDING" },
          { check: "Flush gearbox casing with solvent", status: "PENDING" },
          { check: "Refill 1.2L fresh ISO VG 220 food-grade synthetic gear oil", status: "PENDING" },
        ],
        assignedTechnician: "Ramesh Kannan",
      },
    ],
  });
  console.log("✔ PM Maintenance Schedules Seeded");

  // 7. Seed OEM Supplier Procurement Tenders
  const tender1 = await prisma.supplierTender.upsert({
    where: { tenderNumber: "TND-2026-SS-019" },
    update: {},
    create: {
      tenderNumber: "TND-2026-SS-019",
      title: "Stainless Steel SS304 / SS316L 2B Finish Cold-Rolled Sheets (2mm, 3mm, 5mm)",
      category: "STAINLESS_STEEL",
      specifications: "ASTM A240 SS304/SS316L, 2B cold rolled surface finish, protective laser film coating, Mill Test Certificate (MTC 3.1) mandatory.",
      quantityRequired: 35.0,
      unit: "MT",
      targetPrice: 285000.0,
      currency: "INR",
      deliveryLocation: "Technopac Works Bay 1, Coimbatore, Tamil Nadu",
      deadline: new Date(Date.now() + 14 * 24 * 3600 * 1000),
      status: "OPEN",
      mtcRequired: true,
    },
  });

  const tender2 = await prisma.supplierTender.upsert({
    where: { tenderNumber: "TND-2026-PNEU-007" },
    update: {},
    create: {
      tenderNumber: "TND-2026-PNEU-007",
      title: "Festo ISO 15552 Pneumatic Cylinders & CPV10 Solenoid Valve Manifolds",
      category: "PNEUMATICS",
      specifications: "Festo DSNU-25-100-PPV-A, DNC-40-160-PPV-A cylinders, CPV10 valve terminals with multipin interface, 24VDC.",
      quantityRequired: 500.0,
      unit: "PIECES",
      targetPrice: 4200.0,
      currency: "INR",
      deliveryLocation: "Technopac Stores, Coimbatore",
      deadline: new Date(Date.now() + 10 * 24 * 3600 * 1000),
      status: "OPEN",
      mtcRequired: true,
    },
  });

  // Seed Purchase Order with MSME 45-Day Settlement Tracker
  await prisma.supplierPurchaseOrder.upsert({
    where: { poNumber: "PO-2026-8841" },
    update: {},
    create: {
      poNumber: "PO-2026-8841",
      tenderId: tender2.id,
      supplierId: supplierUser.id,
      itemDescription: "Festo Precision Pneumatics Consignment for 25x VFFS Machines",
      quantity: 250.0,
      unit: "SETS",
      unitPrice: 7400.0,
      taxableAmount: 1850000.0,
      gstAmount: 333000.0,
      totalAmount: 2183000.0,
      paymentTerms: "MSME_45_DAYS",
      status: "DISPATCHED",
      dispatchDate: new Date(Date.now() - 4 * 24 * 3600 * 1000),
      deliveryDate: new Date(Date.now() + 2 * 24 * 3600 * 1000),
      mtcDocumentUrl: "/documents/MTC-FESTO-BATCH-8841.pdf",
      mtcVerified: true,
      msmeSettlementDueDate: new Date(Date.now() + 41 * 24 * 3600 * 1000),
      paymentStatus: "PENDING",
    },
  });
  console.log("✔ Supplier Tenders & Confirmed POs Seeded");

  // 8. Seed Factory Acceptance Testing (FAT) Hub
  const fatSession = await prisma.fatSession.upsert({
    where: { sessionNumber: "FAT-2026-018" },
    update: {},
    create: {
      sessionNumber: "FAT-2026-018",
      machineId: machine1.id,
      machineModel: "TP-VFFS-400M High Speed Collar Weigher",
      machineSerial: "TP-2024-VFFS-108",
      clientCompany: "Parle Agro Foods Pvt Ltd",
      clientRepName: "Suresh Menon",
      clientRepEmail: "client@parleagro.com",
      scheduledDate: new Date("2026-11-20T10:00:00Z"),
      bayNumber: "Bay 3 (Assembly & Testing Wing, Coimbatore Works)",
      leadInspector: "K. Soundararajan (VP Engineering & Quality)",
      status: "SCHEDULED",
      trialSpeedAchieved: 122.0,
      rejectRatePercent: 0.12,
      continuousRunHours: 72.0,
      videoStreamUrl: "https://stream.technopac.net/bay3-live-4k",
      certificateUrl: "/documents/FAT-CERT-2026-018.pdf",
      notes: "Pre-dispatch continuous 72-hour trial with 500g laminated snack pouches. Nitrogen flush residual O2 < 1.0%.",
    },
  });

  await prisma.fatChecklistItem.createMany({
    data: [
      {
        sessionId: fatSession.id,
        category: "MECHANICAL",
        checkTitle: "Collar Forming Shoulder Laser Tolerance Check",
        specification: "Shoulder symmetry within +/- 0.05mm",
        actualValue: "+0.02mm (PASS)",
        status: "PASS",
        verifiedAt: new Date(),
      },
      {
        sessionId: fatSession.id,
        category: "PNEUMATICS",
        checkTitle: "Jaw Sealing Pressure & Pneumatic Air Consumption",
        specification: "6.0 to 6.5 Bar steady, air consumption < 400 L/min",
        actualValue: "6.2 Bar, 360 L/min (PASS)",
        status: "PASS",
        verifiedAt: new Date(),
      },
      {
        sessionId: fatSession.id,
        category: "SAFETY",
        checkTitle: "Interlock Category 4 Safety Doors & Dual E-Stop Response",
        specification: "Door open triggers immediate servo zero-speed in < 80ms",
        actualValue: "52ms recorded (PASS)",
        status: "PASS",
        verifiedAt: new Date(),
      },
      {
        sessionId: fatSession.id,
        category: "72HR_ENDURANCE",
        checkTitle: "Continuous Dry & Wet Packaging Run without Stoppage",
        specification: "72 Hours uninterrupted cycle at 120 bags/min",
        actualValue: "In progress (48/72 Hours completed)",
        status: "PENDING",
      },
    ],
  });
  console.log("✔ FAT Session & 100-Point Inspection Checklist Seeded");

  // 9. Seed Global Distributor Export Consignments
  await prisma.exportConsignment.upsert({
    where: { consignmentNumber: "EXP-2026-CMB-004" },
    update: {},
    create: {
      consignmentNumber: "EXP-2026-CMB-004",
      distributorId: distributorUser.id,
      destinationCountry: "Sri Lanka",
      destinationPort: "Port of Colombo",
      portOfLoading: "Tuticorin (V.O. Chidambaranar Port)",
      machinesSummary: "4x High Speed VFFS Systems with Nitrogen Purge for Ceylon Biscuits Ltd",
      totalValueUsd: 142000.0,
      containerType: "40FT_HC",
      containerNumber: "MSKU-829104-2",
      iecCode: "3208004512",
      lcNumber: "LC-BOC-2026-88120",
      blNumber: "BL-MSK-TUT-CMB-0091",
      status: "CUSTOMS_CLEARED",
      vesselName: "MSC Alessia V.2401",
      etd: new Date(Date.now() + 3 * 24 * 3600 * 1000),
      eta: new Date(Date.now() + 5 * 24 * 3600 * 1000),
    },
  });

  await prisma.exportConsignment.upsert({
    where: { consignmentNumber: "EXP-2026-MBA-002" },
    update: {},
    create: {
      consignmentNumber: "EXP-2026-MBA-002",
      distributorId: distributorUser.id,
      destinationCountry: "Kenya",
      destinationPort: "Port of Mombasa",
      portOfLoading: "Chennai Port (Trust)",
      machinesSummary: "Complete Turnkey Tea & Spices Weighing & Rotary Packing Plant",
      totalValueUsd: 285000.0,
      containerType: "2x 40FT_HC",
      containerNumber: "CMAU-918204-7",
      iecCode: "3208004512",
      lcNumber: "LC-KCB-2026-4410",
      blNumber: "BL-CMA-CHE-MBA-0412",
      status: "AT_SEA",
      vesselName: "CMA CGM Puget V.881A",
      etd: new Date(Date.now() - 6 * 24 * 3600 * 1000),
      eta: new Date(Date.now() + 8 * 24 * 3600 * 1000),
    },
  });

  await prisma.exportConsignment.upsert({
    where: { consignmentNumber: "EXP-2026-DXB-008" },
    update: {},
    create: {
      consignmentNumber: "EXP-2026-DXB-008",
      distributorId: distributorUser.id,
      destinationCountry: "United Arab Emirates",
      destinationPort: "Jebel Ali Port, Dubai",
      portOfLoading: "Tuticorin Port",
      machinesSummary: "2x Rotary Premade Pouch Packaging Systems for Dates & Confectionery",
      totalValueUsd: 198000.0,
      containerType: "40FT_HC",
      containerNumber: "HLCU-482019-1",
      iecCode: "3208004512",
      lcNumber: "LC-ENBD-2026-1920",
      blNumber: "BL-HAP-TUT-DXB-0023",
      status: "MANUFACTURING",
      etd: new Date(Date.now() + 18 * 24 * 3600 * 1000),
      eta: new Date(Date.now() + 24 * 24 * 3600 * 1000),
    },
  });
  console.log("✔ Global Export Consignments Seeded (Sri Lanka, Kenya, UAE)");

  console.log("🏁 All Technopac Industrial Enterprise Database tables populated successfully!");
}

if (require.main === module) {
  seedIndustrialPortals()
    .catch((e) => {
      console.error("❌ Seeding failed:", e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
