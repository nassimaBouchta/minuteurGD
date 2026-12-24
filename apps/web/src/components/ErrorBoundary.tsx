// Keeps a failure inside an optional part of the screen (the Transcript
// panel): whatever it throws, the round, the clock and the controls carry on.
import { Component } from "react";
import type { ReactNode } from "react";

export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
