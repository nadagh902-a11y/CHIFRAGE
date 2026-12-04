/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useState} from 'react';
import {EmailDecisionPage} from './components/EmailDecisionPage';
import {OwnerConsole} from './components/OwnerConsole';
import {PublicPortal} from './components/PublicPortal';
import {TopBar} from './components/TopBar';
import type {PublicPortalData} from './shared/types';
import {readApiJson} from './utils/api';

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
        activeView={activeView}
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
        <OwnerConsole portal={portal} onPortalUpdated={fetchPortal} />
      ) : (
        <PublicPortal
          portal={portal}
          onOpenAdmin={() => {
            setActiveView('admin');
            window.history.replaceState({}, '', '/?view=admin');
          }}
        />
      )}
    </div>
  );
}
