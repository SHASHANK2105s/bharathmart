import { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw, RotateCcw, LifeBuoy, ChevronDown, ChevronUp } from "lucide-react";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  incidentId: string;
  showDetails: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      incidentId: "",
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    const randomHex = Math.random().toString(16).substring(2, 8).toUpperCase();
    return {
      hasError: true,
      error,
      incidentId: `INC-${Date.now().toString().slice(-6)}-${randomHex}`,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({ errorInfo });
    // Log structured error to browser console / IT observability
    // eslint-disable-next-line no-console
    console.error("[IT Operations:ErrorBoundary] React rendering exception captured:", {
      incidentId: this.state.incidentId,
      error: error.message,
      stack: error.stack,
      componentStack: errorInfo.componentStack,
    });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetSession = () => {
    try {
      sessionStorage.clear();
      // Keep essential auth tokens, clear transient view caches
      localStorage.removeItem("technomart_view_cache");
    } catch {}
    window.location.href = "/";
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#040812] text-slate-100 flex items-center justify-center p-4">
          <div className="max-w-xl w-full bg-slate-900/90 border border-red-500/30 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-3 text-red-400 mb-4">
              <div className="p-3 bg-red-500/10 rounded-xl border border-red-500/20">
                <AlertTriangle className="w-8 h-8 text-red-400" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white tracking-wide">
                  {this.props.fallbackTitle || "System Incident Captured"}
                </h1>
                <p className="text-xs font-mono text-slate-400">
                  Tracking Reference: <span className="text-emerald-400 font-semibold">{this.state.incidentId}</span>
                </p>
              </div>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed mb-6">
              An unexpected client-side rendering exception was intercepted by the BharathMart IT Operations
              safety layer. The core services remain secure and online.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              <button
                onClick={this.handleReload}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-medium text-sm transition-all shadow-lg shadow-emerald-900/30 active:scale-95"
              >
                <RefreshCw className="w-4 h-4" />
                Reload Application
              </button>
              <button
                onClick={this.handleResetSession}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 rounded-xl font-medium text-sm transition-all active:scale-95"
              >
                <RotateCcw className="w-4 h-4" />
                Return to Home
              </button>
            </div>

            <div className="border-t border-white/10 pt-4">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                <div className="flex items-center gap-1.5">
                  <LifeBuoy className="w-3.5 h-3.5 text-blue-400" />
                  <span>24/7 Hotline: +91 98432 62378 (Technopac Works)</span>
                </div>
                <button
                  onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                  className="flex items-center gap-1 text-slate-400 hover:text-white transition-colors"
                >
                  <span>Diagnostic Details</span>
                  {this.state.showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              {this.state.showDetails && (
                <div className="mt-3 p-3 bg-black/60 rounded-lg border border-white/5 font-mono text-[11px] text-red-300 overflow-x-auto max-h-48 leading-relaxed">
                  <p className="font-bold text-red-400">{this.state.error?.toString()}</p>
                  <pre className="text-slate-400 mt-2 whitespace-pre-wrap">
                    {this.state.errorInfo?.componentStack}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
