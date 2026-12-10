import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { formatFirestoreErrorForUser } from '../services/firestoreService';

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

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: formatFirestoreErrorForUser(error),
    };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled application error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#161B20] text-[#E6ECE2] flex items-center justify-center p-6">
          <div className="tactical-slate-panel rounded-md max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#F2A6A6]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-semibold uppercase tracking-wide">
                Виникла помилка в роботі додатку
              </h1>
            </div>
            <p className="text-xs text-[#CFDCE7] leading-relaxed bg-[#141A20] border border-[#2F3B47] rounded p-3">
              {this.state.message || 'Неочікуваний збій інтерфейсу або доступу до бази даних.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-3 py-1.5 rounded bg-[#25303A] hover:bg-[#2F3E4B] border border-[#3E4F5E] text-xs font-medium text-[#E0EAF2] cursor-pointer"
              >
                Спробувати продовжити
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="tactical-btn-olive px-3.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Перезавантажити
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
