import { FormEvent, useEffect, useState } from "react";
import { Globe, Users, Leaf, QrCode, Plane, RefreshCw, CheckCircle2, Sparkles } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

type FutureTab = "groupBuy" | "esg" | "passport" | "ondc" | "export";

export default function FutureCapabilitiesWorkspace({ defaultTab = "groupBuy" }: { defaultTab?: FutureTab }) {
  const { user } = useAuthStore();
  const isSeller = user?.role === "SELLER";
  const isStaff = ["ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER"].includes(user?.role || "");

  const [tab, setTab] = useState<FutureTab>(defaultTab);
  const [notice, setNotice] = useState("");

  // Group Buy
  const [pools, setPools] = useState<any[]>([]);
  const [poolTitle, setPoolTitle] = useState("");
  const [poolStdPrice, setPoolStdPrice] = useState("2200");
  const [poolTierPrice, setPoolTierPrice] = useState("1750");
  const [poolTargetQty, setPoolTargetQty] = useState("50");
  const [joinQtyMap, setJoinQtyMap] = useState<Record<string, string>>({});

  // ESG & Carbon
  const [esgProfiles, setEsgProfiles] = useState<any[]>([]);
  const [iso14001, setIso14001] = useState(true);
  const [zldWater, setZldWater] = useState(true);
  const [cbamReady, setCbamReady] = useState(true);
  const [solarPct, setSolarPct] = useState("65");
  const [recycledPct, setRecycledPct] = useState("70");
  const [co2Weight, setCo2Weight] = useState("1200");
  const [co2Distance, setCo2Distance] = useState("450");
  const [co2Mode, setCo2Mode] = useState("EV_CARGO");
  const [co2Result, setCo2Result] = useState<any>(null);

  // Asset Passport (QR/Serial DPP)
  const [passports, setPassports] = useState<any[]>([]);
  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState<any>(null);

  // ONDC Beckn Node
  const [ondcLogs, setOndcLogs] = useState<any[]>([]);
  const [ondcQuery, setOndcQuery] = useState("Packing Machine");
  const [ondcOut, setOndcOut] = useState<any>(null);

  // Export Landed Cost
  const [exwInr, setExwInr] = useState("250000");
  const [incoterm, setIncoterm] = useState("CIF");
  const [currency, setCurrency] = useState("USD");
  const [freightMode, setFreightMode] = useState("SEA");
  const [exportOut, setExportOut] = useState<any>(null);

  async function refreshTab(target: FutureTab) {
    try {
      if (target === "groupBuy") {
        const res = await api.get("/future/group-buys");
        setPools(res.data?.pools || []);
      } else if (target === "esg") {
        const res = await api.get("/future/esg/profiles");
        setEsgProfiles(res.data?.profiles || []);
      } else if (target === "passport") {
        const res = await api.get("/future/asset-passports/mine");
        setPassports(res.data?.passports || []);
      } else if (target === "ondc") {
        const res = await api.get("/future/ondc/logs");
        setOndcLogs(res.data?.logs || []);
      }
    } catch {
      // ignore transient initial load error
    }
  }

  useEffect(() => {
    refreshTab(tab);
  }, [tab]);

  async function handleCreatePool(e: FormEvent) {
    e.preventDefault();
    setNotice("");
    try {
      await api.post("/future/group-buys", {
        title: poolTitle,
        standardPriceInr: Number(poolStdPrice),
        pooledTierPriceInr: Number(poolTierPrice),
        targetQuantity: Number(poolTargetQty),
        durationDays: 7,
      });
      setPoolTitle("");
      setNotice("MSME Group-Buy demand pool opened!");
      refreshTab("groupBuy");
    } catch (err: any) {
      setNotice(err?.response?.data?.error || "Could not create pool.");
    }
  }

  async function handleJoinPool(poolId: string) {
    const qty = Number(joinQtyMap[poolId] || 5);
    setNotice("");
    try {
      const res = await api.post(`/future/group-buys/${poolId}/join`, { quantity: qty });
      setNotice(res.data.status === "UNLOCKED" ? "Tier-3 wholesale price UNLOCKED for this pool!" : `Joined pool with ${qty} unit(s).`);
      refreshTab("groupBuy");
    } catch (err: any) {
      setNotice(err?.response?.data?.error || "Join failed.");
    }
  }

  async function handleSaveEsg(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.put("/future/esg/profiles/me", {
        iso14001Certified: iso14001,
        zldWaterCompliant: zldWater,
        cbamExportReady: cbamReady,
        renewableEnergyPct: Number(solarPct) || 0,
        recycledPackagingPct: Number(recycledPct) || 0,
      });
      setNotice(`Saved Green MSME profile: ${res.data.greenMsmeTier} (${res.data.esgScore}/100)`);
      refreshTab("esg");
    } catch (err: any) {
      setNotice(err?.response?.data?.error || "ESG save failed.");
    }
  }

  async function handleEstimateCo2() {
    try {
      const res = await api.post("/future/esg/scope3-estimate", {
        weightKg: Number(co2Weight),
        distanceKm: Number(co2Distance),
        transportMode: co2Mode,
      });
      setCo2Result(res.data);
    } catch {
      setNotice("CO2 calculation failed.");
    }
  }

  async function handleScanPassport(e: FormEvent) {
    e.preventDefault();
    if (!scanCode.trim()) return;
    setNotice("");
    try {
      const res = await api.get(`/future/asset-passports/scan/${encodeURIComponent(scanCode.trim())}`);
      setScanResult(res.data);
    } catch (err: any) {
      setScanResult(null);
      setNotice(err?.response?.data?.error || "Passport not found.");
    }
  }

  async function handleOndcSearch(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post("/future/ondc/search", {
        context: { domain: "ONDC:RET1A", bap_id: "bharathmart-sandbox.ondc.org" },
        message: { intent: { item: { descriptor: { name: ondcQuery } } } },
      });
      setOndcOut(res.data);
      refreshTab("ondc");
    } catch (err: any) {
      setNotice(err?.response?.data?.error || "ONDC search failed.");
    }
  }

  async function handleCalcExport(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post("/future/export-landed-cost", {
        exwPriceInr: Number(exwInr),
        incoterm,
        targetCurrency: currency,
        freightMode,
      });
      setExportOut(res.data);
    } catch {
      setNotice("Export calculation failed.");
    }
  }

  const tabs: { key: FutureTab; label: string; icon: typeof Users }[] = [
    { key: "groupBuy", label: "Cluster Group Buys", icon: Users },
    { key: "esg", label: "ESG & Scope-3 Carbon", icon: Leaf },
    { key: "passport", label: "Digital Asset Passports", icon: QrCode },
    { key: "ondc", label: "ONDC Beckn Node", icon: Globe },
    { key: "export", label: "Export Incoterms FX", icon: Plane },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles size={18} className="text-emerald-500" /> Next-Gen Commerce Lab (2026–2027)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ONDC Beckn v1.2 Gateway, MSME Cluster Group-Buys, Green Scope-3 Carbon, QR Digital Asset Passports & Export FX Landed Cost
          </p>
        </div>
        <button type="button" onClick={() => refreshTab(tab)} className="btn-secondary text-xs inline-flex items-center gap-1">
          <RefreshCw size={12} /> Sync
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                active
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500"
              }`}
            >
              <Icon size={13} /> {item.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 px-4 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {tab === "groupBuy" && (
        <div className="space-y-4">
          <form onSubmit={handleCreatePool} className="card p-4 grid sm:grid-cols-5 gap-2 items-end">
            <div className="sm:col-span-2">
              <label className="text-[11px] font-semibold text-slate-500">Pool Item Title</label>
              <input value={poolTitle} onChange={(e) => setPoolTitle(e.target.value)} required placeholder="e.g. 50T SS304 Sheet Coils" className="input-glass w-full text-xs mt-1" />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Std ₹ / Pooled ₹</label>
              <div className="flex gap-1 mt-1">
                <input value={poolStdPrice} onChange={(e) => setPoolStdPrice(e.target.value)} type="number" className="input-glass w-1/2 text-xs" />
                <input value={poolTierPrice} onChange={(e) => setPoolTierPrice(e.target.value)} type="number" className="input-glass w-1/2 text-xs" />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Target Qty</label>
              <input value={poolTargetQty} onChange={(e) => setPoolTargetQty(e.target.value)} type="number" min={2} className="input-glass w-full text-xs mt-1" />
            </div>
            <button type="submit" className="btn-primary text-xs py-2">Open Group Pool</button>
          </form>

          {pools.length === 0 ? (
            <div className="card p-6 text-center text-xs text-slate-500">No active MSME Group-Buy pools yet.</div>
          ) : (
            <div className="space-y-3">
              {pools.map((p) => (
                <div key={p.id} className="card p-4 space-y-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 mr-2">{p.status}</span>
                      <span className="font-bold text-sm">{p.title}</span>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Pooled ₹{p.pooledTierPriceInr.toLocaleString("en-IN")} vs Std ₹{p.standardPriceInr.toLocaleString("en-IN")} ({p.savingsPercent}% Off) • {p.committedQuantity}/{p.targetQuantity} {p.unit}
                      </p>
                    </div>
                    <div className="flex gap-2 items-center">
                      <input type="number" min={p.minJoinQuantity || 1} placeholder="Qty" value={joinQtyMap[p.id] || ""} onChange={(e) => setJoinQtyMap((m) => ({ ...m, [p.id]: e.target.value }))} className="input-glass w-20 text-xs" />
                      <button type="button" onClick={() => handleJoinPool(p.id)} className="btn-primary text-xs">Join Pool</button>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-emerald-500" style={{ width: `${p.progressPercent || 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "esg" && (
        <div className="grid md:grid-cols-2 gap-4">
          <div className="card p-4 space-y-3">
            <h4 className="font-bold text-sm">Scope-3 Shipment Carbon & CBAM Estimator</h4>
            <div className="grid grid-cols-3 gap-2">
              <input value={co2Weight} onChange={(e) => setCo2Weight(e.target.value)} type="number" placeholder="Weight kg" className="input-glass text-xs" />
              <input value={co2Distance} onChange={(e) => setCo2Distance(e.target.value)} type="number" placeholder="Dist km" className="input-glass text-xs" />
              <select value={co2Mode} onChange={(e) => setCo2Mode(e.target.value)} className="input-glass text-xs">
                <option value="EV_CARGO">EV Cargo Fleet</option>
                <option value="RAIL_FREIGHT">Rail Freight</option>
                <option value="DIESEL_TRUCK">Diesel Truck</option>
              </select>
            </div>
            <button type="button" onClick={handleEstimateCo2} className="btn-primary text-xs">Calculate Scope-3 CO2e</button>
            {co2Result && (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3 text-xs">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">
                  Estimated Emissions: {co2Result.scope3Co2eKg} kg CO2e • Saved {co2Result.carbonSavedKg} kg vs Diesel
                </div>
                <div className="text-slate-500">{co2Result.cbamReportingUnit}</div>
              </div>
            )}
          </div>

          {(isSeller || isStaff) ? (
            <form onSubmit={handleSaveEsg} className="card p-4 space-y-2.5 text-xs">
              <h4 className="font-bold text-sm">Green MSME Supplier ESG Profile</h4>
              <label className="flex items-center gap-2"><input type="checkbox" checked={iso14001} onChange={(e) => setIso14001(e.target.checked)} /> ISO 14001 Environmental Certified</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={zldWater} onChange={(e) => setZldWater(e.target.checked)} /> Zero Liquid Discharge (ZLD) Compliant</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={cbamReady} onChange={(e) => setCbamReady(e.target.checked)} /> EU CBAM Carbon Reporting Ready</label>
              <div className="grid grid-cols-2 gap-2">
                <input value={solarPct} onChange={(e) => setSolarPct(e.target.value)} type="number" placeholder="Renewable %" className="input-glass text-xs" />
                <input value={recycledPct} onChange={(e) => setRecycledPct(e.target.value)} type="number" placeholder="Recycled Pkg %" className="input-glass text-xs" />
              </div>
              <button type="submit" className="btn-primary text-xs">Update ESG Badge</button>
            </form>
          ) : (
            <div className="card p-4 space-y-2">
              <h4 className="font-bold text-sm">Top ESG-Verified Suppliers ({esgProfiles.length})</h4>
              {esgProfiles.slice(0, 5).map((ep) => (
                <div key={ep.id} className="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-semibold">{ep.companyName}</span>
                  <span className="text-emerald-600 font-bold">{ep.greenMsmeTier} ({ep.esgScore}/100)</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "passport" && (
        <div className="card p-4 space-y-3">
          <h4 className="font-bold text-sm">Scan / Lookup Digital Asset Passport (BM-DPP)</h4>
          <form onSubmit={handleScanPassport} className="flex gap-2">
            <input value={scanCode} onChange={(e) => setScanCode(e.target.value)} placeholder="Enter QR / Serial Passport Code (e.g. BM-DPP-...)" className="input-glass flex-1 text-xs" />
            <button type="submit" className="btn-primary text-xs">Lookup Passport</button>
          </form>
          {scanResult?.passport && (
            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-3 text-xs space-y-1">
              <div className="font-bold text-sm flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-emerald-600" /> {scanResult.passport.productName} ({scanResult.passport.passportCode})
              </div>
              <p className="text-slate-600 dark:text-slate-300">
                Serial: {scanResult.passport.serialNumber || "N/A"} • Compatible Spares: {scanResult.compatibleSpares?.length || 0}
              </p>
            </div>
          )}
          <div className="text-[11px] text-slate-400">Passports issued/owned: {passports.length}</div>
        </div>
      )}

      {tab === "ondc" && (
        <div className="card p-4 space-y-3">
          <h4 className="font-bold text-sm">ONDC Beckn v1.2 Interoperability Simulator</h4>
          <form onSubmit={handleOndcSearch} className="flex gap-2">
            <input value={ondcQuery} onChange={(e) => setOndcQuery(e.target.value)} className="input-glass flex-1 text-xs" placeholder="Search ONDC:RET1A catalog..." />
            <button type="submit" className="btn-primary text-xs">Run Beckn Search</button>
          </form>
          {ondcOut && (
            <pre className="text-[10px] bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto max-h-44">
              {JSON.stringify(ondcOut, null, 2)}
            </pre>
          )}
          <div className="text-[11px] text-slate-400">Recent Beckn protocol transactions logged: {ondcLogs.length}</div>
        </div>
      )}

      {tab === "export" && (
        <div className="card p-4 space-y-3">
          <h4 className="font-bold text-sm">Cross-Border Incoterms & Multi-Currency Landed Cost</h4>
          <form onSubmit={handleCalcExport} className="grid sm:grid-cols-5 gap-2 items-end">
            <input value={exwInr} onChange={(e) => setExwInr(e.target.value)} type="number" className="input-glass text-xs" placeholder="EXW ₹" />
            <select value={incoterm} onChange={(e) => setIncoterm(e.target.value)} className="input-glass text-xs">
              <option value="EXW">EXW Factory</option>
              <option value="FOB">FOB Indian Port</option>
              <option value="CIF">CIF Dest. Port</option>
              <option value="DDP">DDP Delivered Duty Paid</option>
            </select>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="input-glass text-xs">
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="AED">AED</option>
              <option value="GBP">GBP (£)</option>
            </select>
            <select value={freightMode} onChange={(e) => setFreightMode(e.target.value)} className="input-glass text-xs">
              <option value="SEA">Ocean Freight</option>
              <option value="AIR">Air Cargo</option>
            </select>
            <button type="submit" className="btn-primary text-xs">Estimate Landed</button>
          </form>
          {exportOut && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-xs flex flex-wrap justify-between items-center gap-2">
              <div>
                <strong>{exportOut.incoterm} ({exportOut.freightMode})</strong> • Freight ₹{exportOut.breakdownInr.internationalFreight.toLocaleString("en-IN")} • Duty Est. ₹{exportOut.breakdownInr.destinationDutyEstimate.toLocaleString("en-IN")}
              </div>
              <div className="font-black text-brand-blue text-sm">
                {exportOut.targetCurrency} {Number(exportOut.convertedLandedTotal).toLocaleString()} (₹{exportOut.breakdownInr.totalLandedInr.toLocaleString("en-IN")})
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
