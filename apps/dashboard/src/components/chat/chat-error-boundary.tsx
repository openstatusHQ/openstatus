"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

import { ChatCrash } from "@/components/content/chat/chat";

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class ChatErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("chat render crash", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <ChatCrash>
          The conversation failed to render. Reload to recover.
        </ChatCrash>
      );
    }
    return this.props.children;
  }
}
