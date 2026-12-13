import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  Download,
  FileArchive,
  FileText,
  Lock,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CreateRequestResponse,
  PublicPortalData,
  RequesterStatusResponse,
} from '../shared/types';
import {ApplicationsShowcase} from './ApplicationsShowcase';
import {readApiJson} from '../utils/api';
import {formatBytes, formatDateFr, shortSha256} from '../utils/format';
import {
  playDecisionSound,
  showBrowserNotification,
  unlockNotificationAudio,
} from '../utils/sound';

interface PublicPortalProps {
  portal: PublicPortalData;
  onOpenAdmin: () => void;
}

interface SavedTicket {
  requestId: string;
  requesterSecret: string;
  emailNotificationSent: boolean;
  ownerEmailMasked: string;
}

const STORAGE_KEY = 'appvault_download_ticket_v1';

export const PublicPortal: React.FC<PublicPortalProps> = ({portal, onOpenAdmin}) => {
  const {appInfo, currentPackage} = portal;
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [requesterName, setRequesterName] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [ticket, setTicket] = useState<SavedTicket | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as SavedTicket;
    } catch {
      return null;
    }
  });

  const [ticketStatus, setTicketStatus] = useState<RequesterStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [decisionAlert, setDecisionAlert] = useState<{
    status: 'approved' | 'rejected';
    downloadUrl: string | null;
    packageFilename: string;
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  const lastObservedStatusRef = useRef<string | null>(null);

  const applyIncomingStatus = useCallback((data: RequesterStatusResponse) => {
    const prevStatus = lastObservedStatusRef.current;
    lastObservedStatusRef.current = data.status;
    setTicketStatus(data);
    setStatusError(null);

    if (
      prevStatus === 'pending' &&
      (data.status === 'approved' || data.status === 'rejected')
    ) {
      setDecisionAlert({
        status: data.status,
        downloadUrl: data.downloadUrl,
        packageFilename: data.packageFilename,
      });
      void playDecisionSound(data.status);
      if (data.status === 'approved') {
        showBrowserNotification(
          'Téléchargement autorisé !',
          `Votre accès à ${data.packageFilename} vient d’être accepté par le propriétaire.`,
          () => {
            document.getElementById('telechargement')?.scrollIntoView({behavior: 'smooth'});
          },
        );
      } else {
        showBrowserNotification(
          'Demande de téléchargement refusée',
          `Le propriétaire n’a pas autorisé le téléchargement de ${data.packageFilename}.`,
        );
      }
    }
  }, []);

  const fetchTicketStatus = useCallback(
    async (currentTicket: SavedTicket) => {
      setCheckingStatus(true);
      try {
        const res = await fetch(
          `/api/requests/${encodeURIComponent(currentTicket.requestId)}/status?secret=${encodeURIComponent(currentTicket.requesterSecret)}`,
        );
        if (res.status === 404) {
          localStorage.removeItem(STORAGE_KEY);
          lastObservedStatusRef.current = null;
          setTicket(null);
          setTicketStatus(null);
          return;
        }
        const data = await readApiJson<RequesterStatusResponse>(res);
        if (!res.ok) {
          throw new Error(data.error || 'Impossible de vérifier le statut.');
        }
        applyIncomingStatus(data);
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Erreur réseau');
      } finally {
        setCheckingStatus(false);
      }
    },
    [applyIncomingStatus],
  );

  useEffect(() => {
    if (!ticket) return;
    void fetchTicketStatus(ticket);

    if (ticketStatus?.status === 'approved' || ticketStatus?.status === 'rejected') {
      return;
    }

    const source = new EventSource(
      `/api/requests/${encodeURIComponent(ticket.requestId)}/events?secret=${encodeURIComponent(ticket.requesterSecret)}`,
    );

    source.addEventListener('status:updated', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as RequesterStatusResponse;
        applyIncomingStatus(data);
      } catch {
        // Ignore malformed payload
      }
    });

    source.addEventListener('status:deleted', () => {
      localStorage.removeItem(STORAGE_KEY);
      lastObservedStatusRef.current = null;
      setTicket(null);
      setTicketStatus(null);
    });

    const fallbackTimer = window.setInterval(() => {
      void fetchTicketStatus(ticket);
    }, 10000);

    return () => {
      source.close();
      window.clearInterval(fallbackTimer);
    };
  }, [ticket, ticketStatus?.status, fetchTicketStatus, applyIncomingStatus]);

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
    } catch {
      // Ignore denied permission
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    void unlockNotificationAudio();

    if (requesterName.trim().length < 2) {
      setFormError('Veuillez entrer votre nom complet.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail.trim())) {
      setFormError('Veuillez entrer une adresse e-mail valide.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          requesterName: requesterName.trim(),
          requesterEmail: requesterEmail.trim(),
          organization: organization.trim(),
          reason: reason.trim(),
        }),
      });
      const data = await readApiJson<CreateRequestResponse>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Échec lors de l’envoi de la demande.');
      }

      const saved: SavedTicket = {
        requestId: data.requestId,
        requesterSecret: data.requesterSecret,
        emailNotificationSent: data.emailNotificationSent,
        ownerEmailMasked: data.ownerEmailMasked,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      lastObservedStatusRef.current = 'pending';
      setDecisionAlert(null);
      setTicket(saved);
      setTicketStatus(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la demande.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetTicket = () => {
    localStorage.removeItem(STORAGE_KEY);
    lastObservedStatusRef.current = null;
    setDecisionAlert(null);
    setTicket(null);
    setTicketStatus(null);
    setStatusError(null);
  };

  const scrollToDownload = () => {
    const el = document.getElementById('telechargement');
    el?.scrollIntoView({behavior: 'smooth'});
  };

  return (
    <main id="top" className="pb-20">
      {/* Hero Split */}
      <section className="mx-auto max-w-6xl px-6 pt-12 pb-10 lg:pt-16 lg:pb-12">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
          <div className="flex flex-col justify-center lg:col-span-6 min-w-0">
            {(appInfo.ownerName || appInfo.ownerTitle) && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                {appInfo.ownerName && (
                  <span className="font-display text-base font-bold text-slate-900">
                    {appInfo.ownerName}
                  </span>
                )}
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-medium text-slate-700">Fondateur d’Aafaaq</span>
                {appInfo.ownerTitle && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-medium text-blue-700">{appInfo.ownerTitle}</span>
                  </>
                )}
              </div>
            )}
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl leading-snug max-w-xl">
              {appInfo.tagline}
            </h1>
            <p className="mt-3 text-base text-slate-600 leading-relaxed max-w-xl">
              {appInfo.description}
            </p>
            {!currentPackage.isRemoved && currentPackage.softwareName && (
              <p className="mt-4 text-sm text-slate-700">
                Application actuellement disponible :{' '}
                <span className="font-display font-bold text-slate-900">
                  {currentPackage.softwareName}
                </span>
              </p>
            )}
            <div
              className={`${!currentPackage.isRemoved && currentPackage.softwareName ? 'mt-1.5' : 'mt-4'} flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500`}
            >
              <span>Version {appInfo.version}</span>
              <span aria-hidden="true">·</span>
              <span>Archive WinZip (.zip)</span>
              <span aria-hidden="true">·</span>
              <span>{appInfo.platform}</span>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={scrollToDownload}
                className="inline-flex items-center gap-2.5 rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Demander le téléchargement (.zip)
              </button>
              <a
                href="#archive"
                className="text-sm font-medium text-slate-700 hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Inspecter le contenu de l’archive
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[260px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/hero_software_release_1796376988315.jpg"
                  alt={`Environnement de travail et archive d'installation pour ${appInfo.appName}`}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 p-8 text-center">
                  <FileArchive className="h-12 w-12 text-blue-700" aria-hidden="true" />
                  <p className="mt-3 max-w-full font-display text-lg font-semibold text-slate-900 break-all">
                    {currentPackage.filename}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">{appInfo.platform}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-width 4-column summary strip below hero split */}
        <div className="mt-10 grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Application / Pack WinZip</p>
            {currentPackage.isRemoved ? (
              <p className="mt-1.5 font-mono text-sm font-medium text-slate-900 truncate">
                Aucune archive en ligne
              </p>
            ) : (
              <>
                {currentPackage.softwareName && (
                  <p className="mt-1 font-display text-sm font-bold text-slate-900 truncate">
                    {currentPackage.softwareName}
                  </p>
                )}
                <p
                  className={`${currentPackage.softwareName ? 'mt-0.5 text-xs text-slate-500' : 'mt-1.5 text-sm text-slate-900'} font-mono font-medium truncate`}
                  title={currentPackage.filename}
                >
                  {currentPackage.filename}
                </p>
              </>
            )}
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Taille de l’archive</p>
            <p className="mt-1.5 font-mono text-sm font-medium tabular-nums text-slate-900">
              {currentPackage.isRemoved ? '—' : formatBytes(currentPackage.sizeBytes)}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Téléchargements autorisés</p>
            <p className="mt-1.5 font-mono text-sm font-medium tabular-nums text-slate-900">
              {currentPackage.downloadCount}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Empreinte SHA-256</p>
            <p className="mt-1.5 font-mono text-sm font-medium tabular-nums text-slate-900" title={currentPackage.sha256}>
              {currentPackage.isRemoved ? '—' : shortSha256(currentPackage.sha256)}
            </p>
          </div>
        </div>
      </section>

      {/* Applications conçues par Aafaaq */}
      <ApplicationsShowcase />

      {/* Capabilities & Archive Inspector */}
      <section id="presentation" className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7 min-w-0 space-y-8">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Distribution maîtrisée de votre logiciel
              </h2>
              <p className="mt-3 text-base text-slate-600 leading-relaxed max-w-2xl">
                Chaque fichier d’installation est vérifié avant publication et reste protégé par une approbation explicite du propriétaire.
              </p>
            </div>

            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {appInfo.features.map((feat, index) => (
                <div key={index} className="py-5">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {feat.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {feat.description}
                  </p>
                </div>
              ))}
            </div>

            {appInfo.releaseNotes.length > 0 && (
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Notes de version ({appInfo.version})
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-slate-600 list-disc pl-5">
                  {appInfo.releaseNotes.map((note, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {note}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Archive Inspector */}
          <div id="archive" className="lg:col-span-5 min-w-0">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    {currentPackage.softwareName && !currentPackage.isRemoved
                      ? `Archive : ${currentPackage.softwareName}`
                      : 'Contenu de l’archive WinZip'}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Mis à jour le {formatDateFr(currentPackage.uploadedAt)}
                  </p>
                </div>
                <FileArchive className="h-5 w-5 text-blue-700 shrink-0" aria-hidden="true" />
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {currentPackage.isRemoved ? (
                  <p className="py-4 text-sm text-slate-500">
                    Aucune archive WinZip n’est actuellement publiée. Le propriétaire prépare une mise à jour.
                  </p>
                ) : currentPackage.contentsPreview.length === 0 ? (
                  <p className="py-4 text-sm text-slate-500">
                    Aucun aperçu de fichier disponible.
                  </p>
                ) : (
                  currentPackage.contentsPreview.map((entry, idx) => (
                    <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="font-mono text-xs text-slate-800 truncate" title={entry.name}>
                          {entry.name}
                        </span>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                        {formatBytes(entry.size)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {currentPackage.isDefaultSample && (
                <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 leading-relaxed">
                  Pack de démarrage actif. Vous êtes le propriétaire ?{' '}
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Importez ou exportez votre propre fichier .zip ici
                  </button>
                  .
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Conversion / Gated Download Section */}
      <section id="telechargement" className="mx-auto max-w-6xl px-6 pt-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 lg:p-10">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5 min-w-0 space-y-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Accès contrôlé par le propriétaire</span>
              </div>
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl break-words">
                {!currentPackage.isRemoved && currentPackage.softwareName
                  ? `Télécharger ${currentPackage.softwareName}`
                  : 'Télécharger l’archive'}
                <span className="mt-1.5 block font-mono text-sm sm:text-base font-medium text-slate-700 break-all">
                  {currentPackage.filename}
                </span>
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Pour protéger cette distribution, le téléchargement de l’archive d’installation nécessite la validation du propriétaire.
              </p>

              <ol className="space-y-3.5 pt-2 text-sm text-slate-700">
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5 tabular-nums">
                    01.
                  </span>
                  <span>Renseignez votre nom et votre adresse e-mail dans le formulaire ci-contre.</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5 tabular-nums">
                    02.
                  </span>
                  <span>Un message est transmis au propriétaire pour qu’il accepte votre demande.</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5 tabular-nums">
                    03.
                  </span>
                  <span>Dès son accord, le bouton de téléchargement du fichier .zip s’active ici et par e-mail.</span>
                </li>
              </ol>
            </div>

            <div className="lg:col-span-7 min-w-0">
              {currentPackage.isRemoved && !ticket ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 space-y-2">
                  <p className="font-display text-base font-semibold text-slate-900">
                    Archive en cours de remplacement
                  </p>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Le propriétaire a retiré l’ancienne archive WinZip pour publier une nouvelle version. Réessayez dans quelques instants.
                  </p>
                </div>
              ) : !ticket ? (
                <form onSubmit={handleSubmitRequest} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="req-name" className="block text-sm font-medium text-slate-800">
                        Nom complet <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="req-name"
                        type="text"
                        required
                        maxLength={100}
                        value={requesterName}
                        onChange={(e) => setRequesterName(e.target.value)}
                        placeholder="Ex. Karim Benali"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                      />
                    </div>
                    <div>
                      <label htmlFor="req-email" className="block text-sm font-medium text-slate-800">
                        Adresse e-mail <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="req-email"
                        type="email"
                        required
                        maxLength={160}
                        value={requesterEmail}
                        onChange={(e) => setRequesterEmail(e.target.value)}
                        placeholder="nom@exemple.com"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="req-org" className="block text-sm font-medium text-slate-800">
                      Entreprise / Poste (optionnel)
                    </label>
                    <input
                      id="req-org"
                      type="text"
                      maxLength={120}
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="Ex. Cabinet Atlas / Poste Windows"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                    />
                  </div>

                  <div>
                    <label htmlFor="req-reason" className="block text-sm font-medium text-slate-800">
                      Message pour le propriétaire (optionnel)
                    </label>
                    <textarea
                      id="req-reason"
                      rows={3}
                      maxLength={500}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Précisez brièvement sur quel poste vous souhaitez installer l'application…"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                    />
                  </div>

                  {formError && (
                    <p role="alert" className="text-sm font-medium text-red-700">
                      {formError}
                    </p>
                  )}

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 cursor-pointer"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      {submitting ? 'Envoi en cours…' : 'Demander l’autorisation de téléchargement'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 space-y-5">
                  {(!ticketStatus || ticketStatus.status === 'pending') && (
                    <>
                      <div className="flex items-start gap-3">
                        <Clock className="h-5 w-5 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
                        <div>
                          <h3 className="font-display text-lg font-semibold text-slate-900">
                            Demande enregistrée · En attente d’acceptation
                          </h3>
                          <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                            {ticket.emailNotificationSent
                              ? `Un e-mail de validation vient d'être envoyé à l'administrateur (${ticket.ownerEmailMasked}). Cette page se mettra à jour automatiquement dès qu'il acceptera.`
                              : `Votre demande est enregistrée dans l'Espace Propriétaire (${ticket.ownerEmailMasked}) pour validation. Cette page vérifie l'autorisation automatiquement.`}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span className="font-mono">Réf. {ticket.requestId}</span>
                        <span aria-hidden="true">·</span>
                        <span>Actualisation automatique active</span>
                      </div>

                      {statusError && (
                        <p className="text-xs text-red-700">{statusError}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          disabled={checkingStatus}
                          onClick={() => void fetchTicketStatus(ticket)}
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <RefreshCw
                            className={`h-4 w-4 ${checkingStatus ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          Vérifier maintenant
                        </button>
                        {notifPermission === 'default' && (
                          <button
                            type="button"
                            onClick={() => void handleRequestBrowserNotifications()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-medium text-blue-800 hover:bg-blue-100 transition-colors cursor-pointer"
                          >
                            <Bell className="h-4 w-4" aria-hidden="true" />
                            Activer l’alerte bureau
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleResetTicket}
                          className="text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                        >
                          Nouvelle demande
                        </button>
                      </div>
                    </>
                  )}

                  {ticketStatus?.status === 'approved' && ticketStatus.downloadUrl && (
                    <>
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="h-6 w-6 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                        <div>
                          <h3 className="font-display text-lg font-semibold text-slate-900">
                            Demande acceptée — Téléchargement autorisé
                          </h3>
                          <p className="mt-1 text-sm text-slate-600">
                            Le propriétaire a validé votre accès pour{' '}
                            <span className="font-medium text-slate-900">
                              {ticketStatus.requesterName}
                            </span>
                            .
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 pt-1">
                        <a
                          href={ticketStatus.downloadUrl}
                          className="inline-flex max-w-full items-center gap-2.5 rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        >
                          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="break-all">Télécharger {ticketStatus.packageFilename}</span>
                        </a>
                        <button
                          type="button"
                          onClick={handleResetTicket}
                          className="text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                        >
                          Autre demande
                        </button>
                      </div>
                    </>
                  )}

                  {ticketStatus?.status === 'rejected' && (
                    <>
                      <div className="flex items-start gap-3">
                        <XCircle className="h-5 w-5 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
                        <div>
                          <h3 className="font-display text-lg font-semibold text-slate-900">
                            Demande refusée
                          </h3>
                          <p className="mt-1 text-sm text-slate-600">
                            Le propriétaire n’a pas autorisé le téléchargement pour cette demande.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleResetTicket}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        Soumettre une nouvelle demande
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="mx-auto mt-16 max-w-6xl border-t border-slate-200 px-6 pt-8 text-sm text-slate-500">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <img
              src="/assets/aistudio/Logo_77aef7d4.jpg"
              alt="Logo Aafaaq Software Development"
              className="h-9 w-9 rounded-lg object-contain border border-slate-200 bg-[#0b172a] shrink-0"
            />
            <span className="font-display font-bold text-slate-900">Aafaaq</span>
            {appInfo.appName && appInfo.appName.trim().toLowerCase() !== 'aafaaq' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-display font-semibold text-slate-800">{appInfo.appName}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Version {appInfo.version}</span>
            {(appInfo.ownerName || appInfo.ownerTitle) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-700">
                  {[appInfo.ownerName, 'Fondateur d’Aafaaq', appInfo.ownerTitle]
                    .filter(Boolean)
                    .join(' — ')}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-slate-400" aria-hidden="true" />
              Distribution contrôlée
            </span>
          </div>
          <div className="flex items-center gap-6">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="h-4 w-4 text-slate-400" aria-hidden="true" />
              {appInfo.ownerEmail}
            </span>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="font-medium text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
            >
              Espace Propriétaire
            </button>
          </div>
        </div>
      </footer>

      {decisionAlert && (
        <aside
          aria-live="assertive"
          aria-label="Notification de réponse à votre demande"
          className="fixed bottom-5 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-md"
        >
          <div
            role="alert"
            className={`rounded-xl border bg-white p-4 shadow-xl ring-1 ring-slate-900/5 ${
              decisionAlert.status === 'approved' ? 'border-emerald-300' : 'border-red-200'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                {decisionAlert.status === 'approved' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="h-5 w-5 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
                )}
                <div className="space-y-1">
                  <p className="font-display text-sm font-bold text-slate-900">
                    {decisionAlert.status === 'approved'
                      ? 'Accès accepté — Téléchargement prêt'
                      : 'Demande refusée'}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {decisionAlert.status === 'approved'
                      ? `Le propriétaire a autorisé le téléchargement de ${decisionAlert.packageFilename}.`
                      : 'Le propriétaire n’a pas autorisé le téléchargement pour cette demande.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDecisionAlert(null)}
                aria-label="Fermer la notification"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {decisionAlert.status === 'approved' && decisionAlert.downloadUrl && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a
                  href={decisionAlert.downloadUrl}
                  onClick={() => setDecisionAlert(null)}
                  className="inline-flex max-w-full items-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 transition-colors"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="break-all">Télécharger {decisionAlert.packageFilename}</span>
                </a>
              </div>
            )}
          </div>
        </aside>
      )}
    </main>
  );
};
