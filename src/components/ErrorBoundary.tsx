import React from 'react';
import { BrandMark } from './BrandMark';
import { formatUserFriendlyError } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: formatUserFriendlyError(error, 'An unexpected workspace error occurred.'),
    };
  }

  componentDidCatch(error: unknown): void {
    console.error('VendorFlow UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-8 max-w-md w-full space-y-4 text-center">
            <div className="flex justify-center">
              <BrandMark size={32} />
            </div>
            <h1 className="text-[18px] font-semibold text-[#111827]">Something went wrong</h1>
            <p className="text-[14px] text-[#64748B] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium cursor-pointer"
            >
              Reload workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
