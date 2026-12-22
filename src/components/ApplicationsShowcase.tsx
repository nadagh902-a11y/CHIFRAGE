import React, {useEffect, useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, Expand, ImageOff, X} from 'lucide-react';

interface AppScreenshot {
  src: string;
  title: string;
  caption: string;
  orientation?: 'landscape' | 'portrait';
}

interface AafaaqApplication {
  id: 'chiffrage' | 'tesbih' | 'boustane' | 'lignetopo';
  index: string;
  name: string;
  subtitle?: string;
  category: string;
  summary: string;
  gridClass: string;
  highlights?: string[];
  screenshots: AppScreenshot[];
}

const AAFAAQ_APPLICATIONS: AafaaqApplication[] = [
  {
    id: 'lignetopo',
    index: '01',
    name: 'LigneTopo',
    category: 'Application mobile de topographie & relevé de lignes',
    summary:
      'Application mobile de relevé terrain sur fond cartographique satellite permettant d’implanter les supports (P1, P2…), de calculer automatiquement les distances entre points et d’exploiter les vues Carte, Schéma et Tableau.',
    gridClass: 'grid-cols-1',
    highlights: [
      'Fond satellite / hybride avec suivi GPS en temps réel et précision affichée.',
      'Placement des supports (P1 à P9…) et mesure automatique des portées en mètres.',
      'Modes de travail Carte, Schéma et Tableau avec tracé de zone et export terrain.',
    ],
    screenshots: [
      {
        src: '/assets/aistudio/WhatsApp_Image_2026-12-22_at_14.38.06_e5ecb97d.jpeg',
        title: 'LigneTopo — Relevé cartographique & supports',
        caption:
          'Vue satellite hybride montrant le positionnement des supports P1 à P8, les distances entre appuis et les commandes terrain (Marcher, + Support, Placer).',
        orientation: 'portrait',
      },
    ],
  },
  {
    id: 'chiffrage',
    index: '02',
    name: 'Chiffrage Elec',
    category: 'Gestion des affaires & devis électriques',
    summary:
      'Suivi complet des chantiers électriques : portefeuille des affaires, consistances physiques, devis HTA/MTA, feuilles d’attachement, délais (AFT/DGD), export CSV et impression A4.',
    gridClass: 'grid-cols-1 md:grid-cols-2',
    screenshots: [
      {
        src: '/assets/aistudio/application_chiffrage2_5d7516f0.JPG',
        title: 'Portefeuille des Affaires',
        caption:
          'Vue d’ensemble des chantiers suivis, dossiers en cours, affaires clôturées et avancement moyen.',
      },
      {
        src: '/assets/aistudio/application_chiffrage_d6fdc6da.JPG',
        title: 'Consistances & Devis HTA/MTA',
        caption:
          'Saisie détaillée des ouvrages depuis la bibliothèque, calcul du linéaire, impression A4 et export Excel.',
      },
    ],
  },
  {
    id: 'tesbih',
    index: '03',
    name: 'Tesbih',
    category: 'Compteur Tasbih, Adhkar, Adhan & Rappels',
    summary:
      'Compagnon spirituel bilingue arabe/français réunissant le chapelet interactif Tasbih, les invocations (Hisn al-Muslim), l’horloge et la date hégirienne, 10 Adhans ainsi que les rappels vocaux pour Al-Jumu’a, les Jours Blancs et la Hijama.',
    gridClass: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
    screenshots: [
      {
        src: '/assets/aistudio/Application_Tesbih..._8ab456e4.JPG',
        title: 'Chapelet & Compteur Tasbih',
        caption:
          'Compteur tactile interactif en cercle de perles avec dhikr arabe, phonétique et traduction française.',
      },
      {
        src: '/assets/aistudio/Application_Tesbih.._d9158bc5.JPG',
        title: 'Adhkar du Matin (Arabe + FR)',
        caption:
          'Lecture confortable du Verset du Trône et des invocations avec suivi de progression quotidienne.',
      },
      {
        src: '/assets/aistudio/Application_Tesbih._72747597.JPG',
        title: 'Horloge & Date Hégirienne',
        caption:
          'Affichage synchronisé des dates grégorienne et hégirienne avec cadran horaire et sélection de la ville.',
      },
      {
        src: '/assets/aistudio/Application_Tesbih_33c44041.JPG',
        title: 'Réveil & Appel (Adhan)',
        caption:
          'Bibliothèque audio intégrée de 10 Adhans de mosquées emblématiques avec réveil personnalisable.',
      },
      {
        src: '/assets/aistudio/Application_Tesbih...._ae5857fe.JPG',
        title: 'Rappel de prière Al-Jumu’a',
        caption:
          'Rappel vocal hebdomadaire configurable avant Dhuhr pour se préparer au vendredi et à la sourate Al-Kahf.',
      },
      {
        src: '/assets/aistudio/Application_Tesbih....._ce973850.JPG',
        title: 'Rappel Jours Blancs & Hijama',
        caption:
          'Notification audio la veille des Jours Blancs (13·14·15) et des jours recommandés de Hijama (17·19·21).',
      },
    ],
  },
  {
    id: 'boustane',
    index: '04',
    name: 'بُستان الحروف (Boustane Al-Hourouf)',
    category: 'Plateforme éducative interactive',
    summary:
      'Application pédagogique multimatières conçue pour l’apprentissage des enfants : lecture arabe, mathématiques, éducation islamique et sciences avec écoute vocale et découpage syllabique.',
    gridClass: 'grid-cols-1 md:grid-cols-2',
    screenshots: [
      {
        src: '/assets/aistudio/___________________1bd8a5dd.JPG',
        title: 'Accueil illustré & navigation vocale',
        caption:
          'Interface chaleureuse donnant accès aux lettres, mots, tableau d’écriture et jeu des étoiles.',
      },
      {
        src: '/assets/aistudio/____________.._64c0a289.JPG',
        title: 'Mathématiques & Langue Arabe',
        caption:
          'Modules dédiés au calcul, au comptage visuel (0–99), aux lettres et à la lecture guidée.',
      },
      {
        src: '/assets/aistudio/____________._ad534cc6.JPG',
        title: 'Éducation Islamique & Sciences',
        caption:
          'Découverte des valeurs civiques et islamiques, des plantes, du monde animal et des expériences visuelles.',
      },
      {
        src: '/assets/aistudio/_____________21e6aa3b.JPG',
        title: 'Cartes de mots & syllabation',
        caption:
          'Cartes interactives avec prononciation audio (« استمع »), décomposition en syllabes et phrases d’exemple.',
      },
    ],
  },
];

type FilterId = 'all' | AafaaqApplication['id'];

interface LightboxState {
  appName: string;
  index: number;
  items: AppScreenshot[];
}

export const ApplicationsShowcase: React.FC = () => {
  const [activeFilter, setActiveFilter] = useState<FilterId>('all');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  const visibleApps = useMemo(() => {
    if (activeFilter === 'all') return AAFAAQ_APPLICATIONS;
    return AAFAAQ_APPLICATIONS.filter((app) => app.id === activeFilter);
  }, [activeFilter]);

  useEffect(() => {
    if (!lightbox) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightbox(null);
      } else if (e.key === 'ArrowRight') {
        setLightbox((prev) =>
          prev ? {...prev, index: (prev.index + 1) % prev.items.length} : null,
        );
      } else if (e.key === 'ArrowLeft') {
        setLightbox((prev) =>
          prev
            ? {...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length}
            : null,
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightbox]);

  const totalScreenshots = useMemo(
    () => AAFAAQ_APPLICATIONS.reduce((acc, app) => acc + app.screenshots.length, 0),
    [],
  );

  const activeLightboxItem = lightbox ? lightbox.items[lightbox.index] : null;

  return (
    <section id="applications" className="mx-auto max-w-6xl px-6 py-12">
      <div className="flex flex-col gap-6 border-b border-slate-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-wide text-blue-700">
            Réalisations Aafaaq · {AAFAAQ_APPLICATIONS.length} applications ·{' '}
            <span className="tabular-nums">{totalScreenshots}</span> captures d’écran
          </p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Applications conçues par Aafaaq
          </h2>
          <p className="mt-2.5 text-base text-slate-600 leading-relaxed">
            Aperçu des logiciels et applications développés par notre société. Cliquez sur une capture pour l’afficher en plein écran.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filtrer par application"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 self-start lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'all'}
            onClick={() => setActiveFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Toutes (<span className="tabular-nums">{AAFAAQ_APPLICATIONS.length}</span>)
          </button>
          {AAFAAQ_APPLICATIONS.map((app) => (
            <button
              key={app.id}
              type="button"
              role="tab"
              aria-selected={activeFilter === app.id}
              onClick={() => setActiveFilter(app.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFilter === app.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {app.id === 'boustane' ? 'بُستان الحروف' : app.name}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-10 space-y-14">
        {visibleApps.map((app) => (
          <article key={app.id} className="space-y-5">
            <header className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
              <div className="space-y-1.5 max-w-3xl">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                    {app.index}.
                  </span>
                  <h3 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    {app.name}
                  </h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{app.summary}</p>
              </div>
              <p className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
                {app.category} · <span className="tabular-nums">{app.screenshots.length}</span>{' '}
                {app.screenshots.length > 1 ? 'captures' : 'capture'}
              </p>
            </header>

            {app.screenshots.length === 1 && app.screenshots[0].orientation === 'portrait' ? (
              (() => {
                const shot = app.screenshots[0];
                const isBroken = Boolean(failedImages[shot.src]);
                return (
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({
                        appName: app.name,
                        index: 0,
                        items: app.screenshots,
                      })
                    }
                    className="group grid w-full grid-cols-1 overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 md:grid-cols-12 cursor-pointer"
                  >
                    <div className="relative flex items-center justify-center bg-slate-900 p-6 sm:p-8 md:col-span-5">
                      {!isBroken ? (
                        <div className="relative overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-lg">
                          <img
                            src={shot.src}
                            alt={`${app.name} — ${shot.title}`}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({...prev, [shot.src]: true}))
                            }
                            className="max-h-[460px] w-auto object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        </div>
                      ) : (
                        <div className="flex h-64 w-48 flex-col items-center justify-center gap-2 rounded-xl bg-slate-800 p-6 text-center text-slate-300">
                          <ImageOff className="h-7 w-7 text-slate-400" aria-hidden="true" />
                          <span className="text-xs font-medium">{shot.title}</span>
                        </div>
                      )}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                      >
                        <Expand className="h-4 w-4" />
                      </span>
                    </div>

                    <div className="flex flex-col justify-center gap-5 border-t border-slate-100 p-6 sm:p-8 md:col-span-7 md:border-l md:border-t-0">
                      <div>
                        <p className="font-display text-lg font-bold text-slate-900">
                          {shot.title}
                        </p>
                        <p className="mt-2 text-sm leading-relaxed text-slate-600">
                          {shot.caption}
                        </p>
                      </div>

                      {app.highlights && app.highlights.length > 0 && (
                        <ul className="space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700 list-disc pl-5">
                          {app.highlights.map((item, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {item}
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="pt-1">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 group-hover:underline">
                          <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                          Afficher la capture en plein écran
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })()
            ) : (
              <div className={`grid gap-6 ${app.gridClass}`}>
                {app.screenshots.map((shot, idx) => {
                  const isBroken = Boolean(failedImages[shot.src]);
                  const isPortrait = shot.orientation === 'portrait';
                  return (
                    <button
                      key={shot.src}
                      type="button"
                      onClick={() =>
                        setLightbox({
                          appName: app.name,
                          index: idx,
                          items: app.screenshots,
                        })
                      }
                      className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 cursor-pointer"
                    >
                      <div
                        className={`relative aspect-[16/10] w-full overflow-hidden ${
                          isPortrait ? 'bg-slate-900' : 'bg-slate-100'
                        }`}
                      >
                        {!isBroken ? (
                          <img
                            src={shot.src}
                            alt={`${app.name} — ${shot.title}`}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({...prev, [shot.src]: true}))
                            }
                            className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.02] ${
                              isPortrait ? 'object-contain' : 'object-cover object-top'
                            }`}
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 p-6 text-center text-slate-500">
                            <ImageOff className="h-7 w-7 text-slate-400" aria-hidden="true" />
                            <span className="text-xs font-medium">{shot.title}</span>
                          </div>
                        )}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900/75 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                        >
                          <Expand className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="flex-1 border-t border-slate-100 px-4 py-3.5">
                        <p className="font-display text-sm font-semibold text-slate-900">
                          {shot.title}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          {shot.caption}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </article>
        ))}
      </div>

      {lightbox && activeLightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Aperçu plein écran — ${lightbox.appName}`}
          className="fixed inset-0 z-50 flex flex-col justify-between bg-slate-950/92 p-4 sm:p-6"
          onClick={() => setLightbox(null)}
        >
          <div
            className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-300">
                {lightbox.appName} ·{' '}
                <span className="tabular-nums">
                  {lightbox.index + 1} / {lightbox.items.length}
                </span>
              </p>
              <p className="font-display text-base font-semibold text-white truncate">
                {activeLightboxItem.title}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              aria-label="Fermer l’aperçu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div
            className="mx-auto my-4 flex w-full max-w-6xl flex-1 items-center justify-center gap-3 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {lightbox.items.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightbox((prev) =>
                    prev
                      ? {...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length}
                      : null,
                  )
                }
                aria-label="Capture précédente"
                className="hidden sm:inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700 bg-slate-900/90 text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            <div className="flex max-h-full max-w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <img
                src={activeLightboxItem.src}
                alt={`${lightbox.appName} — ${activeLightboxItem.title}`}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] w-auto max-w-full object-contain"
              />
            </div>

            {lightbox.items.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightbox((prev) =>
                    prev ? {...prev, index: (prev.index + 1) % prev.items.length} : null,
                  )
                }
                aria-label="Capture suivante"
                className="hidden sm:inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700 bg-slate-900/90 text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            className="mx-auto flex w-full max-w-4xl flex-col items-center gap-3 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm text-slate-300 leading-relaxed">
              {activeLightboxItem.caption}
            </p>
            {lightbox.items.length > 1 && (
              <div className="flex sm:hidden items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) =>
                      prev
                        ? {...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length}
                        : null,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-white cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Précédent
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) =>
                      prev ? {...prev, index: (prev.index + 1) % prev.items.length} : null,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-white cursor-pointer"
                >
                  Suivant
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
