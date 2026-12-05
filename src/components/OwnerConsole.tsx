import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FolderUp,
  KeyRound,
  LogOut,
  Mail,
  PackagePlus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import JSZip from 'jszip';
import type {AdminLiveEvent} from '../App';
import type {
  AdminRequestItem,
  AppFeature,
  AuthStatusResponse,
  PublicPortalData,
  RequestStatus,
} from '../shared/types';
import {readApiJson} from '../utils/api';
import {formatBytes, formatDateFr, shortSha256} from '../utils/format';
import {playNotificationChime} from '../utils/sound';

interface OwnerConsoleProps {
  portal: PublicPortalData;
  onPortalUpdated: () => Promise<void>;
  onAdminTokenChange: (token: string | null) => void;
  liveEvent: AdminLiveEvent | null;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
}

type AdminTab = 'requests' | 'package' | 'settings';
type RequestFilter = 'all' | RequestStatus;

const ADMIN_TOKEN_KEY = 'appvault_admin_token_v1';

interface SelectedBuilderFile {
  file: File;
  relativePath: string;
}

export const OwnerConsole: React.FC<OwnerConsoleProps> = ({
  portal,
  onPortalUpdated,
  onAdminTokenChange,
  liveEvent,
  soundEnabled,
  onToggleSound,
}) => {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(ADMIN_TOKEN_KEY));
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  const [passwordInput, setPasswordInput] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('requests');

  // Requests state
  const [requests, setRequests] = useState<AdminRequestItem[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestFilter, setRequestFilter] = useState<RequestFilter>('all');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [approvedLinks, setApprovedLinks] = useState<Record<string, string>>({});

  // Package upload state
  const [zipFileToUpload, setZipFileToUpload] = useState<File | null>(null);
  const [uploadSoftwareName, setUploadSoftwareName] = useState(
    portal.currentPackage.softwareName || '',
  );
  const [uploadingZip, setUploadingZip] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [deletingPackage, setDeletingPackage] = useState(false);
  const [confirmDeletePackage, setConfirmDeletePackage] = useState(false);
  const [packageFeedback, setPackageFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // WinZip builder state
  const [builderFiles, setBuilderFiles] = useState<SelectedBuilderFile[]>([]);
  const [builderSoftwareName, setBuilderSoftwareName] = useState(
    portal.currentPackage.softwareName || '',
  );
  const [builderPackageName, setBuilderPackageName] = useState(
    `${portal.appInfo.appName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Setup_v${portal.appInfo.version}.zip`,
  );
  const [builderVersion, setBuilderVersion] = useState(portal.appInfo.version);
  const [includeInstaller, setIncludeInstaller] = useState(true);
  const [installNotes, setInstallNotes] = useState('');
  const [buildingZip, setBuildingZip] = useState(false);
  const [buildProgress, setBuildProgress] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // App info form state
  const [appName, setAppName] = useState(portal.appInfo.appName);
  const [softwareName, setSoftwareName] = useState(portal.currentPackage.softwareName || '');
  const [tagline, setTagline] = useState(portal.appInfo.tagline);
  const [description, setDescription] = useState(portal.appInfo.description);
  const [version, setVersion] = useState(portal.appInfo.version);
  const [platform, setPlatform] = useState(portal.appInfo.platform);
  const [ownerName, setOwnerName] = useState(portal.appInfo.ownerName || '');
  const [ownerTitle, setOwnerTitle] = useState(portal.appInfo.ownerTitle || '');
  const [ownerEmail, setOwnerEmail] = useState(portal.appInfo.ownerEmail);
  const [releaseNotesText, setReleaseNotesText] = useState(portal.appInfo.releaseNotes.join('\n'));
  const [features, setFeatures] = useState<AppFeature[]>(portal.appInfo.features);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setAppName(portal.appInfo.appName);
    setSoftwareName(portal.currentPackage.softwareName || '');
    setTagline(portal.appInfo.tagline);
    setDescription(portal.appInfo.description);
    setVersion(portal.appInfo.version);
    setPlatform(portal.appInfo.platform);
    setOwnerName(portal.appInfo.ownerName || '');
    setOwnerTitle(portal.appInfo.ownerTitle || '');
    setOwnerEmail(portal.appInfo.ownerEmail);
    setReleaseNotesText(portal.appInfo.releaseNotes.join('\n'));
    setFeatures(portal.appInfo.features);
  }, [portal.appInfo, portal.currentPackage.softwareName]);

  const checkAuth = useCallback(async (currentToken: string | null) => {
    setAuthLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (currentToken) headers.Authorization = `Bearer ${currentToken}`;
      const res = await fetch('/api/auth/status', {headers});
      const data = await readApiJson<AuthStatusResponse>(res);
      setAuthStatus(data);
      if (!data.authenticated && currentToken) {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        setToken(null);
        onAdminTokenChange(null);
      }
    } catch {
      setAuthStatus(null);
    } finally {
      setAuthLoading(false);
    }
  }, [onAdminTokenChange]);

  useEffect(() => {
    void checkAuth(token);
  }, [checkAuth, token]);

  const loadRequests = useCallback(async () => {
    if (!token) return;
    setRequestsLoading(true);
    try {
      const res = await fetch('/api/admin/requests', {
        headers: {Authorization: `Bearer ${token}`},
      });
      if (res.status === 401) {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        setToken(null);
        onAdminTokenChange(null);
        return;
      }
      const data = await readApiJson<{requests: AdminRequestItem[]}>(res);
      setRequests(data.requests || []);
    } finally {
      setRequestsLoading(false);
    }
  }, [token, onAdminTokenChange]);

  useEffect(() => {
    if (authStatus?.authenticated && token) {
      void loadRequests();
    }
  }, [authStatus?.authenticated, token, loadRequests]);

  // Apply real-time SSE request events idempotently
  useEffect(() => {
    if (!liveEvent) return;
    if (liveEvent.type === 'created' && liveEvent.request) {
      const incoming = liveEvent.request;
      setRequests((prev) => {
        if (prev.some((r) => r.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
    } else if (liveEvent.type === 'updated' && liveEvent.request) {
      const updated = liveEvent.request;
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } else if (liveEvent.type === 'deleted' && liveEvent.id) {
      const deletedId = liveEvent.id;
      setRequests((prev) => prev.filter((r) => r.id !== deletedId));
    }
  }, [liveEvent]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!authStatus?.configured && passwordInput !== passwordConfirm) {
      setAuthError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (passwordInput.length < 6) {
      setAuthError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = authStatus?.configured ? '/api/auth/login' : '/api/auth/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({password: passwordInput}),
      });
      const data = await readApiJson<{token?: string}>(res);
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Authentification impossible.');
      }
      sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
      setToken(data.token);
      onAdminTokenChange(data.token);
      setPasswordInput('');
      setPasswordConfirm('');
      await checkAuth(data.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erreur serveur.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken(null);
    onAdminTokenChange(null);
    setRequests([]);
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
    } catch {
      // Ignore permission rejection
    }
  };

  const handleDecide = async (id: string, decision: 'approved' | 'rejected') => {
    if (!token) return;
    setDecidingId(id);
    try {
      const res = await fetch(`/api/admin/requests/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({decision}),
      });
      const data = await readApiJson<{
        request?: AdminRequestItem;
        downloadUrl?: string | null;
      }>(res);
      if (res.ok && data.request) {
        setRequests((prev) => prev.map((r) => (r.id === id ? data.request! : r)));
        if (data.downloadUrl) {
          setApprovedLinks((prev) => ({...prev, [id]: data.downloadUrl!}));
        }
        await onPortalUpdated();
      }
    } finally {
      setDecidingId(null);
    }
  };

  const handleDeleteRequest = async (id: string) => {
    if (!token) return;
    const res = await fetch(`/api/admin/requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${token}`},
    });
    if (res.ok) {
      setRequests((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleCopyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      // Clipboard fallback not needed
    }
  };

  const handleDownloadActiveZip = async () => {
    if (!token) return;
    setPackageFeedback(null);
    try {
      const res = await fetch('/api/admin/package/download', {
        headers: {Authorization: `Bearer ${token}`},
      });
      if (!res.ok) {
        throw new Error('Impossible de télécharger l’archive.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = portal.currentPackage.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPackageFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur de téléchargement.',
      });
    }
  };

  const handleDeleteActivePackage = async () => {
    if (!token) return;
    setDeletingPackage(true);
    setPackageFeedback(null);
    try {
      const res = await fetch('/api/admin/package', {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${token}`},
      });
      const data = await readApiJson<{ok?: boolean}>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Impossible de supprimer cette archive.');
      }
      setConfirmDeletePackage(false);
      setPackageFeedback({
        type: 'success',
        text: 'Archive WinZip supprimée. Vous pouvez maintenant importer ou générer un nouveau fichier .zip.',
      });
      await onPortalUpdated();
    } catch (err) {
      setPackageFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la suppression.',
      });
    } finally {
      setDeletingPackage(false);
    }
  };

  const uploadBlobInChunks = async (
    blob: Blob,
    filename: string,
    optionalVersion: string | undefined,
    optionalSoftwareName: string | undefined,
    onProgress: (label: string) => void,
  ) => {
    if (!token) throw new Error('Session expirée, veuillez vous reconnecter.');
    const CHUNK_SIZE = 4 * 1024 * 1024;
    const totalChunks = Math.max(1, Math.ceil(blob.size / CHUNK_SIZE));

    onProgress('Initialisation de l’envoi…');
    const initRes = await fetch('/api/admin/package/chunk-init', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({totalSize: blob.size, totalChunks}),
    });
    const initData = await readApiJson<{uploadId?: string}>(initRes);
    if (!initRes.ok || !initData.uploadId) {
      throw new Error(initData.error || 'Impossible de démarrer l’envoi du fichier.');
    }

    for (let i = 0; i < totalChunks; i += 1) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(blob.size, start + CHUNK_SIZE);
      const slice = blob.slice(start, end);
      const pct = Math.round(((i + 1) / totalChunks) * 100);
      onProgress(`Envoi de l’archive (${pct} %)…`);

      const partRes = await fetch(
        `/api/admin/package/chunk-part?uploadId=${encodeURIComponent(initData.uploadId)}&chunkIndex=${i}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            Authorization: `Bearer ${token}`,
          },
          body: slice,
        },
      );
      const partData = await readApiJson<{ok?: boolean}>(partRes);
      if (!partRes.ok) {
        throw new Error(partData.error || `Échec lors de l’envoi du bloc ${i + 1}.`);
      }
    }

    onProgress('Vérification et publication du .zip…');
    const completeRes = await fetch('/api/admin/package/chunk-complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        uploadId: initData.uploadId,
        totalChunks,
        filename,
        version: optionalVersion,
        softwareName: optionalSoftwareName,
      }),
    });
    const completeData = await readApiJson<{ok?: boolean}>(completeRes);
    if (!completeRes.ok) {
      throw new Error(completeData.error || 'Échec de la validation finale du fichier .zip.');
    }
  };

  const handleUploadZip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !zipFileToUpload) return;
    setUploadingZip(true);
    setUploadProgress(null);
    setPackageFeedback(null);
    try {
      await uploadBlobInChunks(
        zipFileToUpload,
        zipFileToUpload.name,
        undefined,
        uploadSoftwareName.trim() || undefined,
        (msg) => setUploadProgress(msg),
      );
      setZipFileToUpload(null);
      setPackageFeedback({
        type: 'success',
        text: 'Votre archive WinZip (.zip) est maintenant publiée sur le site.',
      });
      await onPortalUpdated();
    } catch (err) {
      setPackageFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de l’upload.',
      });
    } finally {
      setUploadingZip(false);
      setUploadProgress(null);
    }
  };

  const addBuilderFileList = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming: SelectedBuilderFile[] = [];
    for (let i = 0; i < fileList.length; i += 1) {
      const file = fileList[i];
      const rel =
        (file as File & {webkitRelativePath?: string}).webkitRelativePath || file.name;
      incoming.push({file, relativePath: rel});
    }
    setBuilderFiles((prev) => [...prev, ...incoming]);
  };

  const handleBuildAndExportZip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || builderFiles.length === 0) return;
    setBuildingZip(true);
    setBuildProgress('Compression des fichiers au format WinZip…');
    setPackageFeedback(null);
    try {
      const zip = new JSZip();
      for (const item of builderFiles) {
        const cleanPath = item.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
        zip.file(cleanPath || item.file.name, item.file);
      }

      const trimmedNotes = installNotes.trim();
      zip.file(
        'LisezMoi_Installation.txt',
        trimmedNotes ||
          [
            `${portal.appInfo.appName} — Version ${builderVersion}`,
            '=========================================',
            '1. Extrayez tout le contenu de cette archive WinZip (.zip) dans un dossier.',
            '2. Lancez le fichier exécutable principal ou Installer.bat.',
            `Support : ${portal.appInfo.ownerEmail}`,
          ].join('\r\n'),
      );

      if (includeInstaller) {
        const exeCandidate = builderFiles.find((f) =>
          f.file.name.toLowerCase().endsWith('.exe'),
        );
        const launchLine = exeCandidate
          ? `start "" "%~dp0${exeCandidate.file.name}"`
          : 'echo Consultez LisezMoi_Installation.txt pour demarrer l application.';
        zip.file(
          'Installer.bat',
          [
            '@echo off',
            `title Installation de ${portal.appInfo.appName} (${builderVersion})`,
            'echo Installation et lancement en cours...',
            launchLine,
            '',
          ].join('\r\n'),
        );
      }

      const zipBlob = await zip.generateAsync(
        {
          type: 'blob',
          compression: 'DEFLATE',
          compressionOptions: {level: 6},
        },
        (meta) => {
          setBuildProgress(`Compression WinZip (${Math.round(meta.percent)} %)…`);
        },
      );

      const finalName = builderPackageName.trim().toLowerCase().endsWith('.zip')
        ? builderPackageName.trim()
        : `${builderPackageName.trim() || 'Application_Setup'}.zip`;

      await uploadBlobInChunks(
        zipBlob,
        finalName,
        builderVersion,
        builderSoftwareName.trim() || undefined,
        (msg) => setBuildProgress(msg),
      );

      setBuilderFiles([]);
      await onPortalUpdated();
      setPackageFeedback({
        type: 'success',
        text: 'Pack WinZip (.zip) créé et publié sur votre site. Vous pouvez également le télécharger sur votre PC ci-dessus.',
      });
    } catch (err) {
      setPackageFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la création du ZIP.',
      });
    } finally {
      setBuildingZip(false);
      setBuildProgress(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    setSettingsFeedback(null);
    try {
      const res = await fetch('/api/admin/app-info', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          appName,
          softwareName,
          tagline,
          description,
          version,
          platform,
          ownerName,
          ownerTitle,
          ownerEmail,
          releaseNotes: releaseNotesText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
          features,
        }),
      });
      const data = await readApiJson<{ok?: boolean}>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Échec de l’enregistrement.');
      }
      await onPortalUpdated();
      setSettingsFeedback({
        type: 'success',
        text: 'Les informations du site ont été mises à jour.',
      });
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur serveur.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  if (authLoading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-16">
        <p className="text-sm text-slate-600">Vérification de la session propriétaire…</p>
      </main>
    );
  }

  if (!authStatus?.authenticated) {
    return (
      <main className="mx-auto max-w-md px-6 py-16">
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <div className="flex items-center gap-2.5 text-blue-700">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-semibold">Espace Propriétaire</span>
          </div>
          <h1 className="mt-3 font-display text-2xl font-bold text-slate-900">
            {authStatus?.configured
              ? 'Connexion administrateur'
              : 'Créer votre mot de passe propriétaire'}
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {authStatus?.configured
              ? 'Connectez-vous pour publier votre archive WinZip (.zip) et accepter ou refuser les demandes de téléchargement.'
              : 'Première ouverture : définissez un mot de passe pour protéger l’export WinZip et la validation des demandes.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-pass" className="block text-sm font-medium text-slate-800">
                Mot de passe
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                minLength={6}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Minimum 6 caractères"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              />
            </div>

            {!authStatus?.configured && (
              <div>
                <label
                  htmlFor="admin-pass-confirm"
                  className="block text-sm font-medium text-slate-800"
                >
                  Confirmer le mot de passe
                </label>
                <input
                  id="admin-pass-confirm"
                  type="password"
                  required
                  minLength={6}
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
            )}

            {authError && (
              <p role="alert" className="text-sm font-medium text-red-700">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {authSubmitting
                ? 'Vérification…'
                : authStatus?.configured
                  ? 'Se connecter'
                  : 'Enregistrer et ouvrir la console'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const filteredRequests =
    requestFilter === 'all' ? requests : requests.filter((r) => r.status === requestFilter);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10 pb-20">
      <div className="flex flex-col gap-6 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Console Propriétaire
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Notifications adressées à <span className="font-medium text-slate-900">{portal.appInfo.ownerEmail}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('requests')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'requests'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Demandes ({pendingCount} en attente)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('package')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'package'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              WinZip Setup (.zip)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Présentation du site
            </button>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Déconnexion
          </button>
        </div>
      </div>

      {/* Tab 1: Requests Inbox */}
      {activeTab === 'requests' && (
        <section className="mt-8 space-y-6">
          {!authStatus.smtpConfigured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
              <div className="flex items-start gap-3">
                <Mail className="h-5 w-5 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Envoi automatique d’e-mails en attente de configuration SMTP
                  </p>
                  <p className="text-xs leading-relaxed text-amber-900">
                    Toutes les demandes s’affichent déjà ici en temps réel pour validation immédiate. Pour recevoir aussi un e-mail automatique sur <span className="font-medium">{portal.appInfo.ownerEmail}</span> avec lien d’acceptation en un clic, ajoutez <span className="font-mono">SMTP_USER</span> et <span className="font-mono">SMTP_PASS</span> (mot de passe d’application Gmail) dans les Secrets du projet.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  {key: 'all', label: 'Toutes'},
                  {key: 'pending', label: 'En attente'},
                  {key: 'approved', label: 'Acceptées'},
                  {key: 'rejected', label: 'Refusées'},
                ] as {key: RequestFilter; label: string}[]
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRequestFilter(tab.key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    requestFilter === tab.key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleSound(!soundEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  soundEnabled
                    ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {soundEnabled ? 'Son activé' : 'Son coupé'}
              </button>

              <button
                type="button"
                onClick={() => void playNotificationChime(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Tester le son
              </button>

              {notifPermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleRequestBrowserNotifications()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Notifications bureau
                </button>
              )}

              <button
                type="button"
                onClick={() => void loadRequests()}
                disabled={requestsLoading}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${requestsLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Actualiser
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredRequests.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Aucune demande dans cette catégorie pour le moment.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredRequests.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-display font-semibold text-slate-900">
                          {reqItem.requesterName}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-700">{reqItem.requesterEmail}</span>
                        {reqItem.organization && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-500">{reqItem.organization}</span>
                          </>
                        )}
                      </div>

                      {reqItem.reason && (
                        <p className="text-sm text-slate-600 leading-relaxed">{reqItem.reason}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span className="tabular-nums">{formatDateFr(reqItem.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium">
                          {reqItem.status === 'pending' && (
                            <>
                              <AlertCircle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                              <span className="text-amber-800">En attente d’accord</span>
                            </>
                          )}
                          {reqItem.status === 'approved' && (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                              <span className="text-emerald-800">
                                Acceptée ({reqItem.downloadCount} téléchargement
                                {reqItem.downloadCount > 1 ? 's' : ''})
                              </span>
                            </>
                          )}
                          {reqItem.status === 'rejected' && (
                            <>
                              <XCircle className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />
                              <span className="text-red-800">Refusée</span>
                            </>
                          )}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {reqItem.emailNotificationSent
                            ? 'Alerte e-mail envoyée'
                            : authStatus.smtpConfigured && reqItem.emailNotificationError
                              ? `Échec e-mail : ${reqItem.emailNotificationError}`
                              : 'File locale (SMTP non configuré)'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {reqItem.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={decidingId === reqItem.id}
                          onClick={() => void handleDecide(reqItem.id, 'approved')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Accepter
                        </button>
                      )}
                      {reqItem.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={decidingId === reqItem.id}
                          onClick={() => void handleDecide(reqItem.id, 'rejected')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {reqItem.status === 'approved' ? 'Révoquer' : 'Refuser'}
                        </button>
                      )}
                      {approvedLinks[reqItem.id] && (
                        <button
                          type="button"
                          onClick={() => void handleCopyLink(reqItem.id, approvedLinks[reqItem.id])}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          {copiedId === reqItem.id ? 'Lien copié' : 'Copier le lien'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteRequest(reqItem.id)}
                        title="Supprimer cette demande"
                        className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tab 2: WinZip Package Upload & Builder/Exporter */}
      {activeTab === 'package' && (
        <section className="mt-8 space-y-8">
          {/* Current published package */}
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-medium text-slate-500">Archive WinZip actuellement en ligne</p>
              {portal.currentPackage.isRemoved || portal.currentPackage.sizeBytes <= 0 ? (
                <>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <FileArchive className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="font-display text-base font-semibold text-slate-700">
                      Aucune archive WinZip publiée
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Importez un nouveau fichier .zip ou générez-en un ci-dessous pour le mettre en ligne.
                  </p>
                </>
              ) : (
                <>
                  {portal.currentPackage.softwareName && (
                    <p className="font-display text-base font-bold text-slate-900">
                      {portal.currentPackage.softwareName}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2.5">
                    {!confirmDeletePackage ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePackage(true)}
                        disabled={deletingPackage}
                        title="Supprimer ce fichier WinZip pour le remplacer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Supprimer
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={deletingPackage}
                          onClick={() => void handleDeleteActivePackage()}
                          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          {deletingPackage ? 'Suppression…' : 'Confirmer'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingPackage}
                          onClick={() => setConfirmDeletePackage(false)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          Annuler
                        </button>
                      </span>
                    )}
                    <FileArchive className="h-5 w-5 text-blue-700 shrink-0" aria-hidden="true" />
                    <span className="font-mono text-sm font-semibold text-slate-800 break-all">
                      {portal.currentPackage.filename}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatBytes(portal.currentPackage.sizeBytes)} · SHA-256{' '}
                    <span className="font-mono">{shortSha256(portal.currentPackage.sha256)}</span> ·{' '}
                    {portal.currentPackage.contentsPreview.length} fichier(s)
                  </p>
                </>
              )}
            </div>
            {!portal.currentPackage.isRemoved && portal.currentPackage.sizeBytes > 0 && (
              <button
                type="button"
                onClick={() => void handleDownloadActiveZip()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Exporter / Télécharger ce .zip
              </button>
            )}
          </div>

          {packageFeedback && (
            <div
              role="status"
              className={`rounded-xl border p-4 text-sm font-medium ${
                packageFeedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              {packageFeedback.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Option A: Upload existing WinZip .zip */}
            <form
              onSubmit={handleUploadZip}
              className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5"
            >
              <div className="flex items-center gap-2.5">
                <Upload className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Importer un fichier WinZip (.zip)
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Vous avez déjà compressé votre application avec WinZip sur votre PC ? Importez directement le fichier <span className="font-mono text-xs">.zip</span> ici.
              </p>

              <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-blue-600 hover:bg-blue-50/30 transition-colors cursor-pointer">
                <FileArchive className="h-8 w-8 text-slate-400" aria-hidden="true" />
                <span className="mt-2 text-sm font-medium text-slate-800">
                  {zipFileToUpload ? zipFileToUpload.name : 'Choisir une archive .zip'}
                </span>
                <span className="mt-1 text-xs text-slate-500 tabular-nums">
                  {zipFileToUpload
                    ? formatBytes(zipFileToUpload.size)
                    : 'Format .zip uniquement (jusqu’à 250 Mo)'}
                </span>
                <input
                  type="file"
                  accept=".zip,application/zip"
                  onChange={(e) => setZipFileToUpload(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>

              <div>
                <label htmlFor="upload-soft-name" className="block text-sm font-medium text-slate-800">
                  Nom de l’application importée
                </label>
                <input
                  id="upload-soft-name"
                  type="text"
                  maxLength={80}
                  value={uploadSoftwareName}
                  onChange={(e) => setUploadSoftwareName(e.target.value)}
                  placeholder="Ex. Chiffrage elec"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>

              <button
                type="submit"
                disabled={!zipFileToUpload || uploadingZip}
                className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {uploadingZip ? uploadProgress || 'Envoi et vérification…' : 'Publier ce .zip sur le site'}
              </button>
            </form>

            {/* Option B: Build & Export WinZip Setup directly */}
            <form
              onSubmit={handleBuildAndExportZip}
              className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-5"
            >
              <div className="flex items-center gap-2.5">
                <PackagePlus className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Créer et exporter un WinZip Setup (.zip)
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sélectionnez les fichiers ou le dossier complet de votre application sur votre PC : le site génère automatiquement l’archive d’installation WinZip (.zip) avec assistant <span className="font-mono text-xs">Installer.bat</span> et la met en ligne.
              </p>

              <div className="flex flex-wrap gap-3">
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Ajouter des fichiers
                  <input
                    type="file"
                    multiple
                    onChange={(e) => addBuilderFileList(e.target.files)}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <FolderUp className="h-4 w-4" aria-hidden="true" />
                  Ajouter un dossier complet
                </button>
                <input
                  ref={(el) => {
                    folderInputRef.current = el;
                    if (el) {
                      el.setAttribute('webkitdirectory', '');
                      el.setAttribute('directory', '');
                    }
                  }}
                  type="file"
                  multiple
                  onChange={(e) => addBuilderFileList(e.target.files)}
                  className="sr-only"
                />

                {builderFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBuilderFiles([])}
                    className="text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer"
                  >
                    Vider la sélection ({builderFiles.length})
                  </button>
                )}
              </div>

              {builderFiles.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200/70 px-3">
                  {builderFiles.map((item, idx) => (
                    <div
                      key={`${item.relativePath}-${idx}`}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <span className="font-mono text-slate-800 truncate">{item.relativePath}</span>
                      <span className="font-mono tabular-nums text-slate-500 shrink-0">
                        {formatBytes(item.file.size)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label htmlFor="builder-soft-name" className="block text-sm font-medium text-slate-800">
                  Nom de l’application
                </label>
                <input
                  id="builder-soft-name"
                  type="text"
                  maxLength={80}
                  value={builderSoftwareName}
                  onChange={(e) => setBuilderSoftwareName(e.target.value)}
                  placeholder="Ex. Chiffrage elec"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="builder-name" className="block text-sm font-medium text-slate-800">
                    Nom de l’archive .zip
                  </label>
                  <input
                    id="builder-name"
                    type="text"
                    required
                    value={builderPackageName}
                    onChange={(e) => setBuilderPackageName(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                  />
                </div>
                <div>
                  <label htmlFor="builder-ver" className="block text-sm font-medium text-slate-800">
                    Numéro de version
                  </label>
                  <input
                    id="builder-ver"
                    type="text"
                    required
                    value={builderVersion}
                    onChange={(e) => setBuilderVersion(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInstaller}
                  onChange={(e) => setIncludeInstaller(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                Inclure un script de lancement rapide <span className="font-mono text-xs">Installer.bat</span>
              </label>

              <div>
                <label htmlFor="builder-notes" className="block text-sm font-medium text-slate-800">
                  Instructions LisezMoi_Installation.txt (optionnel)
                </label>
                <textarea
                  id="builder-notes"
                  rows={2}
                  value={installNotes}
                  onChange={(e) => setInstallNotes(e.target.value)}
                  placeholder="Instructions d'installation personnalisées incluses dans l'archive…"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>

              <button
                type="submit"
                disabled={builderFiles.length === 0 || buildingZip}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <PackagePlus className="h-4 w-4" aria-hidden="true" />
                {buildingZip
                  ? buildProgress || 'Compression WinZip en cours…'
                  : 'Générer, exporter et publier le Setup (.zip)'}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* Tab 3: Public Site Presentation & Owner Email */}
      {activeTab === 'settings' && (
        <section className="mt-8">
          <form
            onSubmit={handleSaveSettings}
            className="rounded-xl border border-slate-200 bg-white p-6 lg:p-8 space-y-6"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Informations affichées sur le site et e-mail de réception
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Personnalisez le nom de votre logiciel, la description et l’adresse e-mail qui reçoit les demandes d’autorisation.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="cfg-name" className="block text-sm font-medium text-slate-800">
                  Titre principal du portail
                </label>
                <input
                  id="cfg-name"
                  type="text"
                  required
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
              <div>
                <label htmlFor="cfg-software-name" className="block text-sm font-medium text-slate-800">
                  Nom de l’application importée
                </label>
                <input
                  id="cfg-software-name"
                  type="text"
                  maxLength={80}
                  value={softwareName}
                  onChange={(e) => setSoftwareName(e.target.value)}
                  placeholder="Ex. Chiffrage elec"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
              <div>
                <label htmlFor="cfg-email" className="block text-sm font-medium text-slate-800">
                  Votre e-mail pour accepter les téléchargements
                </label>
                <input
                  id="cfg-email"
                  type="email"
                  required
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
              <div>
                <label htmlFor="cfg-ver" className="block text-sm font-medium text-slate-800">
                  Version affichée
                </label>
                <input
                  id="cfg-ver"
                  type="text"
                  required
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
              <div>
                <label htmlFor="cfg-platform" className="block text-sm font-medium text-slate-800">
                  Système requis
                </label>
                <input
                  id="cfg-platform"
                  type="text"
                  required
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
              <div>
                <label htmlFor="cfg-owner-name" className="block text-sm font-medium text-slate-800">
                  Nom et prénom du créateur
                </label>
                <input
                  id="cfg-owner-name"
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Ex. Elouad Mohammed"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
              <div>
                <label htmlFor="cfg-owner-title" className="block text-sm font-medium text-slate-800">
                  Titre / Fonction
                </label>
                <input
                  id="cfg-owner-title"
                  type="text"
                  value={ownerTitle}
                  onChange={(e) => setOwnerTitle(e.target.value)}
                  placeholder="Ex. Software & Web Developer"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cfg-tagline" className="block text-sm font-medium text-slate-800">
                Phrase d’accroche
              </label>
              <input
                id="cfg-tagline"
                type="text"
                required
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-desc" className="block text-sm font-medium text-slate-800">
                Description principale
              </label>
              <textarea
                id="cfg-desc"
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-notes" className="block text-sm font-medium text-slate-800">
                Notes de version (une ligne par point)
              </label>
              <textarea
                id="cfg-notes"
                rows={3}
                value={releaseNotesText}
                onChange={(e) => setReleaseNotesText(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              />
            </div>

            {settingsFeedback && (
              <p
                role="status"
                className={`text-sm font-medium ${
                  settingsFeedback.type === 'success' ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {settingsFeedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {savingSettings ? 'Enregistrement…' : 'Enregistrer les modifications'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
};
