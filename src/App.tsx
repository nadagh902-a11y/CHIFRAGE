/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useRef, useState} from 'react';
import {AdminNotificationToast} from './components/AdminNotificationToast';
import {EmailDecisionPage} from './components/EmailDecisionPage';
import {OwnerConsole} from './components/OwnerConsole';
import {PublicPortal} from './components/PublicPortal';
import {TopBar} from './components/TopBar';
import type {AdminRequestItem, PublicPortalData} from './shared/types';
import {readApiJson} from './utils/api';
import {
  isNotificationSoundEnabled,
  playNotificationChime,
  setNotificationSoundEnabled,
  showBrowserNotification,
  unlockNotificationAudio,
} from './utils/sound';

export const ADMIN_TOKEN_KEY = 'appvault_admin_token_v1';

export interface AdminLiveEvent {
  type: 'created' | 'updated' | 'deleted';
  request?: AdminRequestItem;
  id?: string;
  seq: number;
}

interface EmailActionParams {
  action: 'approve' | 'reject';
  requestId: string;
  token: string;
}

function parseUrlState(): {
  initialView: 'public' | 'admin';
  emailAction: EmailActionParams | null;
} {
  const params = new URLSearchParams(window.location.search);
  const action = params.get('action');
  const requestId = params.get('requestId');
  const token = params.get('token');
  const view = params.get('view');

  if ((action === 'approve' || action === 'reject') && requestId && token) {
    return {
      initialView: 'public',
      emailAction: {action, requestId, token},
    };
  }
  return {
    initialView: view === 'admin' ? 'admin' : 'public',
    emailAction: null,
  };
}

export default function App() {
  const [urlState] = useState(parseUrlState);
  const [activeView, setActiveView] = useState<'public' | 'admin'>(urlState.initialView);
  const [emailAction, setEmailAction] = useState<EmailActionParams | null>(urlState.emailAction);

  const [portal, setPortal] = useState<PublicPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [adminToken, setAdminToken] = useState<string | null>(() =>
    sessionStorage.getItem(ADMIN_TOKEN_KEY),
  );
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [liveNotifications, setLiveNotifications] = useState<AdminRequestItem[]>([]);
  const [toastDecidingId, setToastDecidingId] = useState<string | null>(null);
  const [liveEvent, setLiveEvent] = useState<AdminLiveEvent | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isNotificationSoundEnabled());

  const seenRequestIdsRef = useRef<Set<string>>(new Set());
  const eventSeqRef = useRef(0);
  const baseTitleRef = useRef<string>(document.title);

  const fetchPortal = useCallback(async () => {
    try {
      const res = await fetch('/api/public/info');
      if (!res.ok) {
        throw new Error('Impossible de charger les données du portail.');
      }
      const data = await readApiJson<PublicPortalData>(res);
      setPortal(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Erreur de connexion au serveur.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPortal();
  }, [fetchPortal]);

  // Unlock Web Audio API on first user gesture so incoming notifications can chime reliably
  useEffect(() => {
    const unlock = () => {
      void unlockNotificationAudio();
    };
    window.addEventListener('pointerdown', unlock, {passive: true});
    window.addEventListener('keydown', unlock, {passive: true});
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const handleAdminTokenChange = useCallback((nextToken: string | null) => {
    if (nextToken) {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, nextToken);
    } else {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      setPendingIds(new Set());
      setLiveNotifications([]);
      seenRequestIdsRef.current.clear();
    }
    setAdminToken(nextToken);
  }, []);

  const handleToggleSound = useCallback((next: boolean) => {
    setNotificationSoundEnabled(next);
    setSoundEnabled(next);
    if (next) {
      void playNotificationChime(true);
    }
  }, []);

  // Subscribe to real-time SSE admin notifications while authenticated
  useEffect(() => {
    if (!adminToken) return;

    let cancelled = false;

    const loadInitialPending = async () => {
      try {
        const res = await fetch('/api/admin/requests', {
          headers: {Authorization: `Bearer ${adminToken}`},
        });
        if (res.status === 401) {
          if (!cancelled) handleAdminTokenChange(null);
          return;
        }
        if (!res.ok) return;
        const data = await readApiJson<{requests: AdminRequestItem[]}>(res);
        if (cancelled) return;
        const nextPending = new Set<string>();
        for (const r of data.requests || []) {
          seenRequestIdsRef.current.add(r.id);
          if (r.status === 'pending') {
            nextPending.add(r.id);
          }
        }
        setPendingIds(nextPending);
      } catch {
        // SSE will keep retrying if network hiccups
      }
    };

    void loadInitialPending();

    const source = new EventSource(`/api/admin/events?token=${encodeURIComponent(adminToken)}`);

    source.addEventListener('request:created', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {request?: AdminRequestItem};
        const reqItem = payload.request;
        if (!reqItem) return;

        const isNew = !seenRequestIdsRef.current.has(reqItem.id);
        seenRequestIdsRef.current.add(reqItem.id);

        if (reqItem.status === 'pending') {
          setPendingIds((prev) => {
            const next = new Set(prev);
            next.add(reqItem.id);
            return next;
          });
        }

        eventSeqRef.current += 1;
        setLiveEvent({type: 'created', request: reqItem, seq: eventSeqRef.current});

        if (isNew) {
          setLiveNotifications((prev) => {
            if (prev.some((n) => n.id === reqItem.id)) return prev;
            return [reqItem, ...prev].slice(0, 5);
          });
          void playNotificationChime();
          showBrowserNotification(
            `Nouvelle demande de téléchargement`,
            `${reqItem.requesterName} (${reqItem.requesterEmail}) souhaite télécharger l’archive.`,
            () => {
              setActiveView('admin');
              window.history.replaceState({}, '', '/?view=admin');
            },
          );
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    source.addEventListener('request:updated', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {request?: AdminRequestItem};
        const reqItem = payload.request;
        if (!reqItem) return;

        setPendingIds((prev) => {
          const next = new Set(prev);
          if (reqItem.status === 'pending') {
            next.add(reqItem.id);
          } else {
            next.delete(reqItem.id);
          }
          return next;
        });

        if (reqItem.status !== 'pending') {
          setLiveNotifications((prev) => prev.filter((n) => n.id !== reqItem.id));
        }

        eventSeqRef.current += 1;
        setLiveEvent({type: 'updated', request: reqItem, seq: eventSeqRef.current});
      } catch {
        // Ignore malformed SSE payload
      }
    });

    source.addEventListener('request:deleted', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {id?: string};
        if (!payload.id) return;
        const deletedId = payload.id;
        setPendingIds((prev) => {
          const next = new Set(prev);
          next.delete(deletedId);
          return next;
        });
        setLiveNotifications((prev) => prev.filter((n) => n.id !== deletedId));
        eventSeqRef.current += 1;
        setLiveEvent({type: 'deleted', id: deletedId, seq: eventSeqRef.current});
      } catch {
        // Ignore malformed SSE payload
      }
    });

    return () => {
      cancelled = true;
      source.close();
    };
  }, [adminToken, handleAdminTokenChange]);

  // Reflect pending request count in browser tab title when owner is logged in
  useEffect(() => {
    if (adminToken && pendingIds.size > 0) {
      document.title = `(${pendingIds.size}) ${baseTitleRef.current}`;
    } else {
      document.title = baseTitleRef.current;
    }
  }, [adminToken, pendingIds.size]);

  const handleToastDecide = async (id: string, decision: 'approved' | 'rejected') => {
    if (!adminToken) return;
    setToastDecidingId(id);
    try {
      const res = await fetch(`/api/admin/requests/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({decision}),
      });
      if (res.ok) {
        setLiveNotifications((prev) => prev.filter((n) => n.id !== id));
        void fetchPortal();
      }
    } finally {
      setToastDecidingId(null);
    }
  };

  const handleJumpToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    el?.scrollIntoView({behavior: 'smooth'});
  };

  const handleFinishEmailAction = (openAdmin = false) => {
    window.history.replaceState({}, '', openAdmin ? '/?view=admin' : '/');
    setEmailAction(null);
    setActiveView(openAdmin ? 'admin' : 'public');
    void fetchPortal();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-6">
        <p className="text-sm font-medium text-slate-600">Chargement du portail…</p>
      </div>
    );
  }

  if (loadError || !portal) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
          <p className="font-display text-lg font-semibold text-slate-900">
            Service temporairement indisponible
          </p>
          <p className="text-sm text-slate-600">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchPortal()}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        appName={portal.appInfo.appName}
        ownerName={portal.appInfo.ownerName}
        ownerTitle={portal.appInfo.ownerTitle}
        activeView={activeView}
        isAdminAuthenticated={Boolean(adminToken)}
        pendingRequestsCount={pendingIds.size}
        onNavigateView={(view) => {
          setEmailAction(null);
          setActiveView(view);
          window.history.replaceState({}, '', view === 'admin' ? '/?view=admin' : '/');
        }}
        onJumpToSection={handleJumpToSection}
      />

      {emailAction ? (
        <EmailDecisionPage
          action={emailAction.action}
          requestId={emailAction.requestId}
          token={emailAction.token}
          onFinish={handleFinishEmailAction}
        />
      ) : activeView === 'admin' ? (
        <OwnerConsole
          portal={portal}
          onPortalUpdated={fetchPortal}
          onAdminTokenChange={handleAdminTokenChange}
          liveEvent={liveEvent}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
        />
      ) : (
        <PublicPortal
          portal={portal}
          onOpenAdmin={() => {
            setActiveView('admin');
            window.history.replaceState({}, '', '/?view=admin');
          }}
        />
      )}

      {adminToken && (
        <AdminNotificationToast
          notifications={liveNotifications}
          decidingId={toastDecidingId}
          onAccept={(id) => void handleToastDecide(id, 'approved')}
          onReject={(id) => void handleToastDecide(id, 'rejected')}
          onOpenConsole={(id) => {
            setLiveNotifications((prev) => prev.filter((n) => n.id !== id));
            setEmailAction(null);
            setActiveView('admin');
            window.history.replaceState({}, '', '/?view=admin');
          }}
          onDismiss={(id) =>
            setLiveNotifications((prev) => prev.filter((n) => n.id !== id))
          }
        />
      )}
    </div>
  );
}
