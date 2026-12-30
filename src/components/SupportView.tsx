import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Headphones, Shield, X } from 'lucide-react';
import type { SupportRepairActionId } from '../lib/supportDiagnostics';
import {
  SupportDesk,
  type SupportWorkspaceTab,
} from './chat/SupportDesk';

interface SupportViewProps {
  mode?: 'public' | 'admin';
  currentUserEmail: string;
  currentUserName: string;
  isVerifiedModerator: boolean;
  hasAdminOrModRole?: boolean;
  signingIn?: boolean;
  requestedTab?: SupportWorkspaceTab | null;
  onRequestedTabHandled?: () => void;
  onVerifyModerator?: () => void;
  onOpenVerifyOptions?: () => void;
  onOpenAdminSupport?: () => void;
  onExecuteRepairAction?: (actionId: SupportRepairActionId) => Promise<string> | string;
}

export function SupportView({
  mode = 'public',
  currentUserEmail,
  currentUserName,
  isVerifiedModerator,
  hasAdminOrModRole = false,
  signingIn = false,
  requestedTab = null,
  onRequestedTabHandled,
  onVerifyModerator,
  onOpenVerifyOptions,
  onOpenAdminSupport,
  onExecuteRepairAction,
}: SupportViewProps) {
  const [activeTab, setActiveTab] = useState<SupportWorkspaceTab>(
    requestedTab === 'staff-queue' && isVerifiedModerator
      ? 'staff-queue'
      : mode === 'admin' && isVerifiedModerator
      ? 'staff-queue'
      : 'assistant'
  );
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab === 'staff-queue' && !isVerifiedModerator) {
      setActiveTab('assistant');
    } else {
      setActiveTab(requestedTab);
    }
    onRequestedTabHandled?.();
  }, [requestedTab, isVerifiedModerator, onRequestedTabHandled]);

  const flashToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#FAFAFA] dark:bg-[#0A0C10]">
      {/* Standalone Support Section Header */}
      {mode === 'public' && (
        <header className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#11141B] shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span>adamx Help Center</span>
                <span aria-hidden="true">·</span>
                <span>AI Vision Diagnostics, Auto-Repair & Human Handoff</span>
              </div>
              <h1 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 mt-0.5">
                Support
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {hasAdminOrModRole && !isVerifiedModerator && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => {
                    if (onOpenVerifyOptions) {
                      onOpenVerifyOptions();
                    } else if (onVerifyModerator) {
                      onVerifyModerator();
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>
                    {signingIn ? 'Verifying...' : 'Unlock Staff Queue'}
                  </span>
                </button>
              )}

              {isVerifiedModerator && onOpenAdminSupport && (
                <button
                  type="button"
                  onClick={onOpenAdminSupport}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Headphones className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Open in Admin Panel</span>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Toast Feedback Banner */}
      {toast && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 border-b shrink-0 ${
            toast.kind === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            {toast.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span className="truncate">{toast.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Full-Height Support Desk */}
      <SupportDesk
        mode={mode}
        currentUserEmail={currentUserEmail}
        currentUserName={currentUserName}
        isVerifiedModerator={isVerifiedModerator}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onFlashToast={flashToast}
        onExecuteRepairAction={onExecuteRepairAction}
      />
    </div>
  );
}
