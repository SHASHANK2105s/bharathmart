import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { Sparkles, ArrowRight, ArrowLeft, RotateCcw, Check, Cpu, CheckCircle2 } from "lucide-react";
import { WIZARD_FILTERS_SCHEMA, TECHNOPAC_PRODUCTS, MachineryProduct } from "../data/technopacData";

interface MachineWizardProps {
  onSelectMachine?: (product: MachineryProduct) => void;
  className?: string;
}

export default function MachineWizard({ onSelectMachine, className = "" }: MachineWizardProps) {
  const [currentStep, setCurrentStep] = useState(1);
  const [selectedTagSlugs, setSelectedTagSlugs] = useState<string[]>([]);

  const totalSteps = WIZARD_FILTERS_SCHEMA.length;
  const activeStepConfig = WIZARD_FILTERS_SCHEMA.find((s) => s.step === currentStep) || WIZARD_FILTERS_SCHEMA[0];

  function toggleTag(slug: string) {
    setSelectedTagSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  }

  function handleReset() {
    setSelectedTagSlugs([]);
    setCurrentStep(1);
  }

  // Filter matching machines
  const matchingMachines = useMemo(() => {
    if (selectedTagSlugs.length === 0) return TECHNOPAC_PRODUCTS;

    return TECHNOPAC_PRODUCTS.filter((m) => {
      if (!m.filterTags || m.filterTags.length === 0) {
        // Fallback match based on name or category if tags not populated
        const combined = `${m.name} ${m.categoryName} ${m.description} ${m.features.join(" ")}`.toLowerCase();
        return selectedTagSlugs.some((tag) => combined.includes(tag.replace(/-/g, " ")));
      }
      const mTags = m.filterTags.map((t) => t.slug.toLowerCase());
      // Match if machine shares any of selected tags
      return selectedTagSlugs.some((s) => mTags.includes(s.toLowerCase()));
    });
  }, [selectedTagSlugs]);

  return (
    <div className={`bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 rounded-3xl p-6 sm:p-8 border border-white/10 shadow-2xl text-white ${className}`}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 text-xs font-semibold mb-2 border border-cyan-500/30">
            <Sparkles size={14} className="text-cyan-400" />
            <span>Interactive Machine Finder • Step {currentStep} of {totalSteps}</span>
          </div>
          <h3 className="font-display font-bold text-xl sm:text-2xl text-white">
            Technopac Automation Machinery Selector
          </h3>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
            Configure your technical packaging parameters to pinpoint the ideal industrial equipment.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedTagSlugs.length > 0 && (
            <button
              onClick={handleReset}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/20 text-slate-300 flex items-center gap-1.5 transition-all"
            >
              <RotateCcw size={14} /> Reset
            </button>
          )}
          <div className="px-3.5 py-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 font-bold text-xs sm:text-sm flex items-center gap-1.5">
            <Cpu size={16} />
            <span>{matchingMachines.length} Matches</span>
          </div>
        </div>
      </div>

      {/* Step Progress Tracker */}
      <div className="py-4">
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
          {WIZARD_FILTERS_SCHEMA.map((step) => {
            const isCompleted = step.step < currentStep;
            const isCurrent = step.step === currentStep;
            return (
              <button
                key={step.step}
                onClick={() => setCurrentStep(step.step)}
                className={`py-2 px-1 rounded-xl text-center transition-all ${
                  isCurrent
                    ? "bg-cyan-500 text-slate-950 font-bold shadow-lg shadow-cyan-500/30 ring-2 ring-cyan-400"
                    : isCompleted
                    ? "bg-white/10 text-cyan-300 hover:bg-white/20"
                    : "bg-white/5 text-slate-400 hover:bg-white/10"
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider truncate">
                  {step.name}
                </div>
                <div className="text-[11px] font-mono mt-0.5">
                  {isCompleted ? <Check size={12} className="inline" /> : `0${step.step}`}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Title & Tag Buttons */}
      <div className="my-6">
        <h4 className="text-sm sm:text-base font-bold text-white mb-3 flex items-center gap-2">
          <span>Select {activeStepConfig.name}:</span>
          <span className="text-xs text-slate-400 font-normal">(Select all that apply)</span>
        </h4>

        <div className="flex flex-wrap gap-2.5">
          {activeStepConfig.tags.map((tag) => {
            const isSelected = selectedTagSlugs.includes(tag.slug);
            return (
              <button
                key={tag.id}
                onClick={() => toggleTag(tag.slug)}
                className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-semibold transition-all duration-200 flex items-center gap-2 ${
                  isSelected
                    ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-md shadow-cyan-500/30 scale-102 border border-cyan-400"
                    : "bg-white/10 hover:bg-white/15 text-slate-200 border border-white/10"
                }`}
              >
                {isSelected && <CheckCircle2 size={15} className="text-white" />}
                <span>{tag.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Navigation Controls */}
      <div className="flex items-center justify-between pt-6 border-t border-white/10">
        <button
          onClick={() => setCurrentStep((p) => Math.max(1, p - 1))}
          disabled={currentStep === 1}
          className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-white/10 hover:bg-white/20 disabled:opacity-40 disabled:pointer-events-none text-slate-200 flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={16} /> Previous
        </button>

        {currentStep < totalSteps ? (
          <button
            onClick={() => setCurrentStep((p) => Math.min(totalSteps, p + 1))}
            className="px-6 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-2 shadow-lg shadow-cyan-500/25 transition-all"
          >
            Next: {WIZARD_FILTERS_SCHEMA[currentStep]?.name} <ArrowRight size={16} />
          </button>
        ) : (
          <div className="text-xs font-semibold text-cyan-400 flex items-center gap-1.5">
            <CheckCircle2 size={16} /> Filter Applied • See Matched Machines Below
          </div>
        )}
      </div>

      {/* Matching Machines Showcase */}
      <div className="mt-8 pt-8 border-t border-white/10">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <span>Recommended Machinery Models</span>
            <span className="text-xs text-cyan-400 font-mono">({matchingMachines.length} Available)</span>
          </h4>
          <Link
            to="/post-requirement"
            className="text-xs text-cyan-300 hover:underline flex items-center gap-1"
          >
            Need Custom Automation? Request Line RFQ <ArrowRight size={14} />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[460px] overflow-y-auto pr-2 custom-scrollbar">
          {matchingMachines.slice(0, 9).map((m) => (
            <div
              key={m.id}
              className="bg-white/5 hover:bg-white/10 rounded-2xl p-4 border border-white/10 hover:border-cyan-500/40 transition-all flex flex-col justify-between group"
            >
              <div>
                <div className="relative rounded-xl overflow-hidden h-36 bg-slate-950 mb-3">
                  <img
                    src={m.imageUrl}
                    alt={m.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    loading="lazy"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-900/80 backdrop-blur-xs text-cyan-300 border border-white/10">
                    {m.categoryName}
                  </span>
                </div>

                <div className="text-xs font-mono text-cyan-400 mb-0.5">{m.model}</div>
                <h5 className="font-bold text-sm text-white line-clamp-2 mb-1.5 group-hover:text-cyan-300 transition-colors">
                  {m.name}
                </h5>
                <p className="text-[11px] text-slate-400 line-clamp-2 mb-3">
                  {m.tagline || m.description}
                </p>

                <div className="space-y-1 text-[11px] text-slate-300 bg-white/5 rounded-xl p-2.5 mb-3">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Capacity:</span>
                    <span className="font-semibold text-slate-200 truncate ml-2">{m.capacity}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Speed:</span>
                    <span className="font-semibold text-slate-200 truncate ml-2">{m.speed}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                <Link
                  to={`/product/${m.id}`}
                  className="flex-1 py-2 px-3 rounded-xl text-center text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition-all"
                >
                  View Specs
                </Link>
                <Link
                  to={`/post-requirement?product=${encodeURIComponent(m.name)}&model=${encodeURIComponent(m.model)}`}
                  className="flex-1 py-2 px-3 rounded-xl text-center text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-all font-bold"
                >
                  Get Quote
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
