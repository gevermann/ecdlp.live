import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { attemptStaleChunkReload, isChunkLoadError } from "@/lib/lazyWithRetry";

interface RouteErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    if (isChunkLoadError(error)) {
      attemptStaleChunkReload();
    }
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const chunkErr = isChunkLoadError(this.state.error);
    return (
      <main className="mx-auto w-full max-w-[920px] flex-1 px-5 py-14 sm:px-8">
        <div className="border-y border-[#1B1414]/15 bg-[#FAF7F1] px-5 py-6 space-y-4">
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
            {chunkErr ? "A newer version of ecdlp.live was deployed" : "Could not render this view"}
          </h1>
          <p className="text-sm text-[#5E504C] leading-relaxed">
            {chunkErr
              ? "This tab was opened before the latest update, so its cached page bundle expired. Reload to load the latest build."
              : this.state.error.message || "An unexpected client error occurred."}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="sm"
              onClick={() => window.location.reload()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reload page</span>
            </Button>
            <a
              href="/"
              className="editorial-link text-xs text-[#5E504C]"
            >
              Return to leaderboard
            </a>
          </div>
        </div>
      </main>
    );
  }
}
