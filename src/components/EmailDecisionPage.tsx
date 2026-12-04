import React, {useEffect, useState} from 'react';
import {CheckCircle2, MailCheck, ShieldAlert, XCircle} from 'lucide-react';
import type {RequestStatus} from '../shared/types';
import {readApiJson} from '../utils/api';
import {formatDateFr} from '../utils/format';

interface EmailDecisionPageProps {
  action: 'approve' | 'reject';
  requestId: string;
  token: string;
  onFinish: (openAdmin?: boolean) => void;
}

interface PreviewData {
  id: string;
  requesterName: string;
  requesterEmail: string;
  organization: string;
  reason: string;
  status: RequestStatus;
  createdAt: string;
  decidedAt: string | null;
  appName: string;
  packageFilename: string;
}

export const EmailDecisionPage: React.FC<EmailDecisionPageProps> = ({
  action,
  requestId,
  token,
  onFinish,
}) => {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [doneResult, setDoneResult] = useState<{
    status: RequestStatus;
    approvalEmailSent: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const loadPreview = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/requests/preview-token?requestId=${encodeURIComponent(requestId)}&token=${encodeURIComponent(token)}`,
        );
        const data = await readApiJson<PreviewData>(res);
        if (!res.ok) {
          throw new Error(data.error || 'Lien de validation invalide ou expiré.');
        }
        if (active) {
          setPreview(data);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Erreur de chargement.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadPreview();
    return () => {
      active = false;
    };
  }, [requestId, token]);

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/requests/decide-by-token', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({requestId, token, decision}),
      });
      const data = await readApiJson<{
        status: RequestStatus;
        approvalEmailSent: boolean;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Impossible d’enregistrer la décision.');
      }
      setDoneResult({
        status: data.status,
        approvalEmailSent: data.approvalEmailSent,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <div className="rounded-xl border border-slate-200 bg-white p-8">
        {loading && (
          <div className="py-8 text-center text-sm text-slate-600">
            Vérification du lien de validation en cours…
          </div>
        )}

        {!loading && error && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h1 className="font-display text-xl font-semibold">Lien non valide</h1>
            </div>
            <p className="text-sm text-slate-600">{error}</p>
            <button
              type="button"
              onClick={() => onFinish(false)}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Retourner au site
            </button>
          </div>
        )}

        {!loading && preview && !doneResult && (
          <div className="space-y-6">
            <div>
              <p className="text-xs font-medium text-blue-700">
                Validation propriétaire · {preview.appName}
              </p>
              <h1 className="mt-2 font-display text-2xl font-bold text-slate-900">
                {action === 'approve'
                  ? 'Accepter la demande de téléchargement'
                  : 'Refuser la demande de téléchargement'}
              </h1>
              <p className="mt-2 text-sm text-slate-600">
                Vérifiez les informations du demandeur avant de débloquer l’archive{' '}
                <span className="font-mono text-xs text-slate-800">{preview.packageFilename}</span>.
              </p>
            </div>

            <dl className="divide-y divide-slate-100 border-y border-slate-200 text-sm">
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-500">Demandeur</dt>
                <dd className="font-medium text-slate-900 text-right">{preview.requesterName}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-500">Adresse e-mail</dt>
                <dd className="font-medium text-slate-900 text-right">{preview.requesterEmail}</dd>
              </div>
              {preview.organization && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-slate-500">Organisation</dt>
                  <dd className="text-slate-900 text-right">{preview.organization}</dd>
                </div>
              )}
              {preview.reason && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-slate-500">Motif</dt>
                  <dd className="text-slate-900 text-right max-w-sm">{preview.reason}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-500">Date de demande</dt>
                <dd className="tabular-nums text-slate-700 text-right">
                  {formatDateFr(preview.createdAt)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-500">Statut actuel</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {preview.status === 'pending' && 'En attente'}
                  {preview.status === 'approved' && 'Déjà acceptée'}
                  {preview.status === 'rejected' && 'Refusée'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleDecision('approved')}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Traitement…' : 'Accepter et débloquer le .zip'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleDecision('rejected')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <XCircle className="h-4 w-4" aria-hidden="true" />
                Refuser la demande
              </button>
            </div>
          </div>
        )}

        {!loading && doneResult && (
          <div className="space-y-5">
            <div
              className={`flex items-center gap-3 ${
                doneResult.status === 'approved' ? 'text-emerald-700' : 'text-slate-800'
              }`}
            >
              {doneResult.status === 'approved' ? (
                <MailCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="h-6 w-6 shrink-0" aria-hidden="true" />
              )}
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {doneResult.status === 'approved'
                  ? 'Téléchargement accepté'
                  : 'Demande refusée'}
              </h1>
            </div>

            <p className="text-sm leading-relaxed text-slate-600">
              {doneResult.status === 'approved'
                ? doneResult.approvalEmailSent
                  ? 'Le visiteur a été notifié par e-mail avec son lien personnel, et sa page de téléchargement est désormais débloquée.'
                  : 'Le lien de téléchargement est désormais débloqué sur la page du visiteur (l’e-mail automatique au demandeur n’a pas pu partir car le SMTP n’est pas configuré).'
                : 'L’accès au fichier .zip reste bloqué pour cette demande.'}
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => onFinish(true)}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer"
              >
                Ouvrir l’Espace Propriétaire
              </button>
              <button
                type="button"
                onClick={() => onFinish(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Voir le site public
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
