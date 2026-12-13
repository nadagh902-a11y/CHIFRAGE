import React from 'react';

interface TopBarProps {
  appName: string;
  ownerName?: string;
  ownerTitle?: string;
  activeView: 'public' | 'admin';
  onNavigateView: (view: 'public' | 'admin') => void;
  onJumpToSection: (sectionId: string) => void;
  isAdminAuthenticated?: boolean;
  pendingRequestsCount?: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  appName,
  ownerName = 'Elouad Mohammed',
  ownerTitle = 'Software & Web Developer',
  activeView,
  onNavigateView,
  onJumpToSection,
  isAdminAuthenticated = false,
  pendingRequestsCount = 0,
}) => {
  const displayOwnerName = ownerName.trim() || 'Elouad Mohammed';
  const displayOwnerTitle = ownerTitle.trim() || 'Software & Web Developer';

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
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-2.5 lg:gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onNavigateView('public');
            window.scrollTo({top: 0, behavior: 'smooth'});
          }}
          className="inline-flex items-center gap-3 shrink-0 min-w-0 max-w-[320px] group"
        >
          <span className="h-14 w-14 sm:h-16 sm:w-16 rounded-xl overflow-hidden border border-slate-200 bg-[#0b172a] shadow-xs shrink-0">
            <img
              src="/assets/aistudio/Logo_77aef7d4.jpg"
              alt="Logo Aafaaq Software Development"
              className="h-full w-full object-contain"
            />
          </span>
          <span className="flex flex-col min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap leading-tight">
              Aafaaq
            </span>
            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap leading-tight">
              Software Development
            </span>
          </span>
        </a>

        <nav
          aria-label="Navigation principale"
          className="hidden lg:flex items-center gap-5 xl:gap-6 text-sm font-medium text-slate-600"
        >
          <a
            href="#applications"
            onClick={(e) => handleSectionLink(e, 'applications')}
            className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Applications
          </a>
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
              className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 cursor-pointer"
            >
              <span>Demandes</span>
              <span className="font-mono tabular-nums">{pendingRequestsCount}</span>
            </button>
          )}
          {activeView === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigateView('public')}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retour au site
            </button>
          )}
          <div className="flex flex-col items-center text-center">
            <div className="h-11 w-11 sm:h-12 sm:w-12 rounded-full overflow-hidden border border-slate-300 bg-slate-100 shadow-xs">
              <img
                src="/assets/aistudio/IMG_20230126_134656_065523_6f37929d.jpg"
                alt={displayOwnerName}
                className="h-full w-full object-cover object-[50%_54%] scale-[1.35]"
              />
            </div>
            <span className="mt-1 font-display text-xs font-bold leading-tight text-slate-900 whitespace-nowrap">
              {displayOwnerName}
            </span>
            <span className="text-[10px] font-semibold leading-tight text-slate-600 whitespace-nowrap">
              Fondateur — Aafaaq
            </span>
            <span className="text-[11px] font-medium leading-tight text-blue-700 whitespace-nowrap">
              {displayOwnerTitle}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
