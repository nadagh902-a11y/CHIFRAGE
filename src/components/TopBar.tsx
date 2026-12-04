import React from 'react';

interface TopBarProps {
  appName: string;
  activeView: 'public' | 'admin';
  onNavigateView: (view: 'public' | 'admin') => void;
  onJumpToSection: (sectionId: string) => void;
  isAdminAuthenticated?: boolean;
  pendingRequestsCount?: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  appName,
  activeView,
  onNavigateView,
  onJumpToSection,
  isAdminAuthenticated = false,
  pendingRequestsCount = 0,
}) => {
  const handleSectionLink = (e: React.MouseEvent<HTMLAnchorElement>, sectionId: string) => {
    e.preventDefault();
    if (activeView !== 'public') {
      onNavigateView('public');
      setTimeout(() => onJumpToSection(sectionId), 60);
    } else {
      onJumpToSection(sectionId);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onNavigateView('public');
            window.scrollTo({top: 0, behavior: 'smooth'});
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 truncate max-w-[220px]"
        >
          {appName}
        </a>

        <nav
          aria-label="Navigation principale"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <a
            href="#presentation"
            onClick={(e) => handleSectionLink(e, 'presentation')}
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Présentation
          </a>
          <a
            href="#archive"
            onClick={(e) => handleSectionLink(e, 'archive')}
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Contenu ZIP
          </a>
          <a
            href="#telechargement"
            onClick={(e) => handleSectionLink(e, 'telechargement')}
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Demander l’accès
          </a>
          <button
            type="button"
            onClick={() => onNavigateView(activeView === 'admin' ? 'public' : 'admin')}
            className={`inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4 cursor-pointer ${
              activeView === 'admin' ? 'text-blue-700 font-semibold' : 'hover:text-slate-900'
            }`}
          >
            <span>Espace Propriétaire</span>
            {isAdminAuthenticated && pendingRequestsCount > 0 && (
              <span
                aria-label={`${pendingRequestsCount} demande(s) en attente`}
                className="inline-flex min-w-[20px] items-center justify-center rounded-md bg-blue-700 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none text-white tabular-nums"
              >
                {pendingRequestsCount}
              </span>
            )}
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {isAdminAuthenticated && pendingRequestsCount > 0 && activeView !== 'admin' && (
            <button
              type="button"
              onClick={() => onNavigateView('admin')}
              className="md:hidden inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 cursor-pointer"
            >
              <span>Demandes</span>
              <span className="font-mono tabular-nums">{pendingRequestsCount}</span>
            </button>
          )}
          {activeView === 'public' ? (
            <button
              type="button"
              onClick={() => onJumpToSection('telechargement')}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Télécharger (.zip)
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigateView('public')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retour au site
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
