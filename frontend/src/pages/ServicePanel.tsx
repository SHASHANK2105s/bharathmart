import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  Wrench,
  AlertTriangle,
  Clock,
  CheckCircle2,
  PhoneCall,
  Activity,
  Cpu,
  Calendar,
  MapPin,
  ShieldCheck,
  Zap,
  ArrowRight,
  Filter,
  Check,
  Send
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { resolveCrmPublicBaseUrl } from "../components/crm/UnifiedCrmHub";
import { useSeo } from "../utils/useSeo";

interface ServiceTicket {
  id: string;
  clientName: string;
  location: string;
  machineModel: string;
  serialNumber: string;
  issueDescription: string;
  alarmCode: string;
  priority: "CRITICAL" | "HIGH" | "MEDIUM";
  status: "OPEN" | "DISPATCHED" | "RESOLVED";
  technician: string;
  createdAt: string;
}

const SAMPLE_TICKETS: ServiceTicket[] = [
  {
    id: "SRV-2024-041",
    clientName: "Annapoorna Spices & Foods Ltd",
    location: "Coimbatore Works, Line 2",
    machineModel: "TP-VFFS-100S",
    serialNumber: "TP-2024-VFFS-8841",
    issueDescription: "Horizontal sealing jaw temperature fluctuating ±8°C causing partial hermetic seal flaw at 85 PPM.",
    alarmCode: "ERR-204 (PID Heater Loop)",
    priority: "CRITICAL",
    status: "OPEN",
    technician: "R. Sundaram (Sr. Controls Engineer)",
    createdAt: "35 mins ago",
  },
  {
    id: "SRV-2024-039",
    clientName: "Himalaya Agro Commodities",
    location: "Hyderabad Packaging Hub",
    machineModel: "TP-AF-Servo-Dual",
    serialNumber: "TP-2023-AF-4109",
    issueDescription: "Scheduled 180-day preventative maintenance, servo calibration, and Teflon guide rail lubrication.",
    alarmCode: "PM-180-CYCLE",
    priority: "MEDIUM",
    status: "DISPATCHED",
    technician: "K. Mohan (Field Specialist)",
    createdAt: "2 hours ago",
  },
  {
    id: "SRV-2024-037",
    clientName: "Zenith Pharma Lab",
    location: "Mysuru Cleanroom Facility",
    machineModel: "TP-CW-500",
    serialNumber: "TP-2024-CW-1120",
    issueDescription: "Checkweigher dynamic tare zero-drift calibration post CIP chemical washdown.",
    alarmCode: "EMFR-TARE-01",
    priority: "HIGH",
    status: "RESOLVED",
    technician: "S. Vignesh (Metrology Engineer)",
    createdAt: "Yesterday",
  },
];

export default function ServicePanel() {
  useSeo({ title: "Field Engineering & AMC Service Portal", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [tickets, setTickets] = useState<ServiceTicket[]>(SAMPLE_TICKETS);
  const [pmSchedules, setPmSchedules] = useState<
    { id: string; client: string; machine: string; date: string; task: string; checklist: string[] }[]
  >([
    {
      id: "pm-1",
      client: "Coimbatore Grains Corp",
      machine: "TP-OM-50 Open Mouth Bagging System",
      date: "Tomorrow, 10:00 AM",
      task: "Sealing heat profile inspection, conveyor belt tensioning, PLC backup",
      checklist: ["Verify PID heater thermocouple drift ±1°C", "Check belt tracking & roller bearings", "Archive PLC program backup"],
    },
    {
      id: "pm-2",
      client: "Kongu Dairy & Liquids",
      machine: "TP-ROTARY-LIQ 6-Head Monoblock",
      date: "Scheduled Next Cycle",
      task: "Rotary nozzle O-ring replacement, sanitary CIP valve timing check",
      checklist: ["Replace food-grade Silicone O-rings", "Validate CIP valve interlocks", "Run 100-bottle volumetric calibration"],
    },
    {
      id: "pm-3",
      client: "Global Spices Processing",
      machine: "TP-RB-2000L Double Helical Ribbon Blender",
      date: "Scheduled Inspection",
      task: "Helical ribbon clearance audit, gearbox oil viscosity testing",
      checklist: ["Inspect shaft seal integrity", "Sample helical gearbox oil", "Verify safety lid proximity sensor"],
    },
  ]);
  const [activePmId, setActivePmId] = useState<string | null>(null);
  const [selectedPriority, setSelectedPriority] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<"tickets" | "calendar" | "iot" | "spares">("tickets");
  const [newLogNotes, setNewLogNotes] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (!user) return;
    api.get("/portal/service/tickets")
      .then((res) => {
        if (res.data?.tickets && res.data.tickets.length > 0) {
          setTickets(res.data.tickets.map((t: any) => ({
            id: t.id,
            clientName: t.client?.name || t.contactPerson || "Client Facility",
            location: t.plantLocation,
            machineModel: t.machine?.modelNumber || "TP-VFFS-100S",
            serialNumber: t.machine?.serialNumber || "TP-2024-VFFS-8841",
            issueDescription: t.issueDescription,
            alarmCode: t.ticketNumber,
            priority: (t.priority || "MEDIUM") as any,
            status: (t.status === "LOGGED" ? "OPEN" : t.status === "DISPATCHED" ? "DISPATCHED" : "RESOLVED") as any,
            technician: t.assignedEngineer || "R. Sundaram (Sr. Controls Engineer)",
            createdAt: new Date(t.loggedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })));
        }
        if (Array.isArray(res.data?.pmSchedules) && res.data.pmSchedules.length > 0) {
          setPmSchedules(
            res.data.pmSchedules.map((pm: any) => ({
              id: pm.id,
              client: pm.machine?.machineName || "Commissioned Plant",
              machine: pm.machine?.serialNumber || pm.title || "Preventive Maintenance Task",
              date: new Date(pm.nextDueDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
              task: pm.checklistSummary || pm.title || "Standard OEM preventive inspection",
              checklist: [
                pm.checklistSummary || "Inspect seals, fasteners, and electrical cabinet cooling",
                "Verify PLC safety interlocks & E-stop latency",
                "Log preventive maintenance completion signoff",
              ],
            }))
          );
        }
      })
      .catch((err: any) => {
        setActionError(err?.response?.data?.error || "Showing sample preview; live service tickets could not be loaded.");
      });
  }, [user]);

  const filteredTickets = tickets.filter(
    (t) => selectedPriority === "ALL" || t.priority === selectedPriority
  );

  const handleUpdateStatus = async (ticketId: string, nextStatus: "DISPATCHED" | "RESOLVED") => {
    setActionError("");
    const previous = tickets;
    setTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, status: nextStatus } : t))
    );
    try {
      await api.patch(`/portal/service/ticket/${ticketId}/status`, {
        status: nextStatus,
        assignedEngineer: user?.name || "Ramesh Kannan (Senior Field Specialist)",
        actionTaken:
          nextStatus === "DISPATCHED"
            ? "Field engineering crew dispatched from Coimbatore works."
            : "Breakdown resolved on-site and verified via 100-cycle dry run.",
      });
    } catch (err: any) {
      setTickets(previous);
      setActionError(err?.response?.data?.error || "Could not update ticket status.");
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-6 text-slate-100">
        {!user && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span>Sign in with a verified Field Engineer or Service Agent account to submit dispatch updates.</span>
            <Link to="/login" className="px-3 py-1 rounded-lg bg-[#0F172A] text-white font-semibold shrink-0">
              Sign In
            </Link>
          </div>
        )}
        {/* Top Header */}
        {actionError && (
          <div className="bg-red-950/70 border border-red-500/40 rounded-xl px-4 py-3 text-xs text-red-200">
            {actionError}
          </div>
        )}
        <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-400 text-xs font-mono uppercase font-bold border border-cyan-500/30 flex items-center gap-1.5">
                <Wrench size={13} /> Field Engineering & 24/7 AMC Desk
              </span>
              <span className="text-xs text-slate-400">• Dispatch Node: Coimbatore HQ Works</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
              Service Engineer Command Portal
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              Coordinating on-site mechanical erection, emergency breakdown dispatch, PLC remote telemetry diagnostics, and scheduled preventive maintenance across 500+ automated lines.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center gap-1.5"
            >
              <PhoneCall size={14} />
              <span>Emergency Field Hotline</span>
            </a>
            <a
              href={`${resolveCrmPublicBaseUrl()}/servicemanager`}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-xs transition flex items-center gap-1.5"
            >
              <span>CRM Service &amp; AMC Console</span>
              <ArrowRight size={13} />
            </a>
            <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-mono text-emerald-400">
              Avg SLA: 3.2 hrs
            </div>
          </div>
        </div>

        {/* Tab Controls */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-white/10 text-xs sm:text-sm font-semibold">
          {[
            { id: "tickets", label: `Active Breakdown Tickets (${tickets.filter((t) => t.status !== "RESOLVED").length})`, icon: AlertTriangle },
            { id: "calendar", label: "Preventive AMC Calendar", icon: Calendar },
            { id: "iot", label: "IoT Telemetry & PLC Alarms", icon: Cpu },
            { id: "spares", label: "Service Vehicle Spares Kit", icon: Wrench },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-3 rounded-2xl transition-all flex items-center gap-2 shrink-0 ${
                  active
                    ? "bg-cyan-600 text-white shadow-lg shadow-cyan-600/30 font-bold"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <Icon size={16} className={active ? "text-white" : "text-slate-400"} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Breakdown Tickets Tab */}
        {activeTab === "tickets" && (
          <div className="space-y-6">
            {/* Filter Bar */}
            <div className="flex items-center justify-between flex-wrap gap-3 bg-slate-900/80 border border-white/10 p-3.5 rounded-2xl">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="text-slate-400">Priority Filter:</span>
                {["ALL", "CRITICAL", "HIGH", "MEDIUM"].map((p) => (
                  <button
                    key={p}
                    onClick={() => setSelectedPriority(p)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                      selectedPriority === p
                        ? "bg-cyan-600 text-white"
                        : "bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-400 font-mono">
                Showing {filteredTickets.length} of {tickets.length} logged tickets
              </span>
            </div>

            {/* Tickets Grid */}
            <div className="space-y-4">
              {filteredTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className={`bg-slate-900/90 border rounded-2xl p-5 space-y-4 transition ${
                    ticket.priority === "CRITICAL"
                      ? "border-rose-500/40 shadow-lg shadow-rose-950/20"
                      : ticket.priority === "HIGH"
                      ? "border-amber-500/40"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/20">
                        {ticket.id}
                      </span>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          ticket.priority === "CRITICAL"
                            ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse"
                            : ticket.priority === "HIGH"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : "bg-blue-500/20 text-blue-300 border border-blue-500/40"
                        }`}
                      >
                        {ticket.priority} PRIORITY
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          ticket.status === "OPEN"
                            ? "bg-rose-500/10 text-rose-400"
                            : ticket.status === "DISPATCHED"
                            ? "bg-amber-500/10 text-amber-400"
                            : "bg-emerald-500/10 text-emerald-400"
                        }`}
                      >
                        ● {ticket.status}
                      </span>
                    </div>

                    <div className="text-xs text-slate-400 flex items-center gap-2">
                      <Clock size={13} />
                      <span>Reported: {ticket.createdAt}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Plant / Client</span>
                      <p className="font-bold text-white text-sm">{ticket.clientName}</p>
                      <p className="text-slate-400 flex items-center gap-1 mt-0.5">
                        <MapPin size={11} className="text-cyan-400" /> {ticket.location}
                      </p>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Machinery Details</span>
                      <p className="font-bold text-white text-sm">{ticket.machineModel}</p>
                      <p className="text-slate-400 font-mono text-[11px] mt-0.5">SN: {ticket.serialNumber}</p>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Alarm Code</span>
                      <span className="font-mono text-rose-300 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20 inline-block font-bold">
                        {ticket.alarmCode}
                      </span>
                      <p className="text-slate-400 text-[11px] mt-1">Technician: {ticket.technician}</p>
                    </div>
                  </div>

                  <div className="bg-black/40 rounded-xl p-3 border border-white/5 text-xs text-slate-300">
                    <span className="font-semibold text-white block mb-0.5">Reported Issue:</span>
                    {ticket.issueDescription}
                  </div>

                  {/* Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      {ticket.status === "OPEN" && (
                        <button
                          onClick={() => handleUpdateStatus(ticket.id, "DISPATCHED")}
                          className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1"
                        >
                          <Zap size={13} /> Mark Engineer Dispatched
                        </button>
                      )}
                      {ticket.status === "DISPATCHED" && (
                        <button
                          onClick={() => handleUpdateStatus(ticket.id, "RESOLVED")}
                          className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1"
                        >
                          <Check size={13} /> Mark Resolved & Generate Service Signoff
                        </button>
                      )}
                      <a
                        href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
                        className="px-3.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1"
                      >
                        <PhoneCall size={13} /> Dial Plant Contact
                      </a>
                    </div>

                    <span className="text-[11px] text-slate-400">
                      Assigned Field Lead: <strong className="text-white">{ticket.technician}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Preventive AMC Calendar Tab */}
        {activeTab === "calendar" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <h3 className="text-lg font-bold text-white">Preventive Maintenance (PM) Schedule</h3>
            <div className="divide-y divide-white/5">
              {pmSchedules.map((pm) => {
                const isOpen = activePmId === pm.id;
                return (
                  <div key={pm.id} className="py-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-mono font-bold text-cyan-400 block mb-0.5">{pm.date}</span>
                        <h4 className="text-sm font-bold text-white">{pm.client}</h4>
                        <p className="text-xs text-slate-300">{pm.machine}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">SOP Checklist: {pm.task}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActivePmId(isOpen ? null : pm.id)}
                        className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-xl shrink-0 transition"
                      >
                        {isOpen ? "Hide PM Checklist" : "Open PM Checklist"}
                      </button>
                    </div>
                    {isOpen && (
                      <div className="bg-black/40 border border-cyan-500/20 rounded-xl p-3 space-y-2">
                        <p className="text-[11px] font-bold text-cyan-300 uppercase">SOP Inspection Steps</p>
                        {pm.checklist.map((step, sIdx) => (
                          <label key={sIdx} className="flex items-center gap-2 text-xs text-slate-200">
                            <input type="checkbox" className="rounded accent-cyan-500" />
                            <span>{step}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* IoT Telemetry Tab */}
        {activeTab === "iot" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <h3 className="text-lg font-bold text-white">Live IoT Telemetry & PLC Alarms Hub</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-black/30 border border-white/10 p-4 rounded-xl">
                <span className="text-xs text-slate-400 block mb-1">Active IoT Transmitters</span>
                <p className="text-2xl font-black text-emerald-400 font-mono">148 Units</p>
                <p className="text-[10px] text-slate-400 mt-1">4G / Industrial Ethernet VPN linked</p>
              </div>
              <div className="bg-black/30 border border-white/10 p-4 rounded-xl">
                <span className="text-xs text-slate-400 block mb-1">Unresolved Warning Codes</span>
                <p className="text-2xl font-black text-amber-400 font-mono">4 Warnings</p>
                <p className="text-[10px] text-slate-400 mt-1">Minor motor over-temperature alerts</p>
              </div>
              <div className="bg-black/30 border border-white/10 p-4 rounded-xl">
                <span className="text-xs text-slate-400 block mb-1">Fleet Telemetry Uptime</span>
                <p className="text-2xl font-black text-cyan-400 font-mono">99.7%</p>
                <p className="text-[10px] text-slate-400 mt-1">Coimbatore monitoring hub online</p>
              </div>
            </div>
          </div>
        )}

        {/* Spares Kit Tab */}
        {activeTab === "spares" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <h3 className="text-lg font-bold text-white">Mobile Service Van Toolkit & Critical Spares</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              {[
                { item: "Delta ASDA-B3 AC Servo Drive 750W", qty: "3 in Van", status: "Ready" },
                { item: "Siemens S7-1200 CPU 1214C DC/DC/DC", qty: "2 in Van", status: "Ready" },
                { item: "Festo 5/2 Double Solenoid Valves 24VDC", qty: "8 in Van", status: "Ready" },
                { item: "Omron E3Z Photoelectric Sensors (NPN/PNP)", qty: "12 in Van", status: "Ready" },
                { item: "Autonics TC4S Temperature Controllers", qty: "4 in Van", status: "Ready" },
                { item: "Fluke 87V Industrial Multimeter & Thermal Cam", qty: "Calibrated", status: "Verified" },
              ].map((tool, idx) => (
                <div key={idx} className="p-3 bg-black/30 border border-white/10 rounded-xl flex justify-between items-center">
                  <div>
                    <p className="font-bold text-white">{tool.item}</p>
                    <p className="text-slate-400 text-[11px]">{tool.qty}</p>
                  </div>
                  <span className="text-emerald-400 text-[10px] font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    {tool.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
