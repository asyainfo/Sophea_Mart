import { Component } from "react";
import { FiAlertTriangle, FiRefreshCw, FiRotateCcw } from "react-icons/fi";
import i18n from "../../../i18n";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: String(error?.message || "Unexpected rendering error"),
    };
  }

  componentDidCatch(error, info) {
    console.error("[ErrorBoundary]", error, info?.componentStack || "");
  }

  componentDidUpdate(prevProps) {
    if (
      this.state.hasError &&
      this.props.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ hasError: false, errorMessage: "" });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  handleHardReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isKm = (i18n?.language || "en").toLowerCase().startsWith("km");
    const compact = Boolean(this.props.compact);

    const card = (
      <div className="w-full max-w-md mx-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg p-6 sm:p-7 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
          <FiAlertTriangle size={24} />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
            {isKm
              ? "មានបញ្ហាក្នុងការបង្ហាញផ្ទាំងនេះ"
              : "Something went wrong loading this view"}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {isKm
              ? "សូមសាកល្បងម្តងទៀត ឬផ្ទុកទំព័រឡើងវិញដើម្បីទទួលបានកំណែថ្មីចុងក្រោយ។"
              : "Please try again or reload the app to fetch the latest version."}
          </p>
        </div>
        {this.state.errorMessage && (
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 break-words">
            {this.state.errorMessage}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
          >
            <FiRotateCcw size={15} />
            {isKm ? "សាកល្បងម្តងទៀត" : "Try Again"}
          </button>
          <button
            type="button"
            onClick={this.handleHardReload}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-bold bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition cursor-pointer"
          >
            <FiRefreshCw size={15} />
            {isKm ? "ផ្ទុកកម្មវិធីឡើងវិញ" : "Reload App"}
          </button>
        </div>
      </div>
    );

    if (compact) {
      return <div className="py-12 px-4">{card}</div>;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
        {card}
      </div>
    );
  }
}
