import { Component, type ErrorInfo, type ReactNode } from 'react';

// Catches render and lazy-chunk-load errors so the user gets a way out instead of a blank screen.
// Typical cause: a page chunk fails to download (flaky network, or a deploy replaced the hashed file).
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error caught by ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <div role="alert" className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-lg font-bold">Something went wrong loading this page</p>
        <p className="text-sm text-gray-400 max-w-sm">Check your connection and reload. If it keeps happening, the app may have just been updated.</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-2 rounded-xl py-2.5 px-6 text-sm font-bold text-white bg-white/10 hover:bg-white/15 transition-colors"
        >
          Reload page
        </button>
      </div>
    );
  }
}
