import React from 'react';
import {BellRing, Check, Eye, X, XCircle} from 'lucide-react';
import type {AdminRequestItem} from '../shared/types';
import {formatDateFr} from '../utils/format';

interface AdminNotificationToastProps {
  notifications: AdminRequestItem[];
  decidingId: string | null;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onOpenConsole: (id: string) => void;
  onDismiss: (id: string) => void;
}

export const AdminNotificationToast: React.FC<AdminNotificationToastProps> = ({
  notifications,
  decidingId,
  onAccept,
  onReject,
  onOpenConsole,
  onDismiss,
}) => {
  if (notifications.length === 0) return null;

  return (
    <aside
      aria-live="assertive"
      aria-label="Notifications de demandes de téléchargement"
      className="fixed bottom-5 right-5 z-50 flex w-[calc(100vw-2.5rem)] max-w-md flex-col gap-3"
    >
      {notifications.map((item) => {
        const busy = decidingId === item.id;
        return (
          <div
            key={item.id}
            role="alert"
            className="rounded-xl border border-blue-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-blue-700">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50">
                  <BellRing className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-display text-sm font-bold text-slate-900">
                    Nouvelle demande de téléchargement
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {formatDateFr(item.createdAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(item.id)}
                aria-label="Fermer la notification"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 space-y-1 text-sm">
              <p className="font-medium text-slate-900">
                {item.requesterName}{' '}
                <span className="font-normal text-slate-600">({item.requesterEmail})</span>
              </p>
              {item.organization && (
                <p className="text-xs text-slate-500">{item.organization}</p>
              )}
              {item.reason && (
                <p className="text-xs text-slate-600 line-clamp-2 pt-0.5">{item.reason}</p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onAccept(item.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Accepter
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onReject(item.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Refuser
              </button>
              <button
                type="button"
                onClick={() => onOpenConsole(item.id)}
                className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Voir
              </button>
            </div>
          </div>
        );
      })}
    </aside>
  );
};
