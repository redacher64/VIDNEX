import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy } from '../AdminIcons';
import type { ErrorByPlatformEntry } from '../dashboardWidgetLogic';
import {
  extractDynamicErrorCodes,
  formatDateTimeFr,
  formatNumberFr,
  formatPlatformDisplayName,
  type JournalStatusFilter,
  type UnifiedJournalRow,
} from '../adminMetricsLogic';

export interface JournalPanelProps {
  statsErrors: ReadonlyArray<{ code: string; count: number }>;
  errorsByPlatform30d: ReadonlyArray<ErrorByPlatformEntry>;
  canViewActivity: boolean;
  initialStatusFilter?: JournalStatusFilter;
  initialPlatformFilter?: string;
  initialErrorCodeFilter?: string;
  initialContentKindFilter?: string;
}

const PLATFORM_FILTER_OPTIONS = [
  { value: '', label: 'Toutes les plateformes' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'instagram_profile', label: 'Profil Instagram' },
  { value: 'x', label: 'X (Twitter)' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'linkedin', label: 'LinkedIn' },
];

const DEFAULT_CONTENT_KINDS = [
  'video',
  'audio',
  'image',
  'carousel',
  'story',
  'profile',
  'post',
];

const STATUS_OPTIONS: ReadonlyArray<{
  value: JournalStatusFilter;
  label: string;
  dotClass?: string;
}> = [
  { value: 'all', label: 'Tous' },
  { value: 'success', label: 'Succès', dotClass: 'bg-emerald-500' },
  { value: 'error', label: 'Erreurs', dotClass: 'bg-red-500' },
];

export const JournalPanel: React.FC<JournalPanelProps> = ({
  statsErrors,
  errorsByPlatform30d,
  canViewActivity,
  initialStatusFilter = 'all',
  initialPlatformFilter = '',
  initialErrorCodeFilter = '',
  initialContentKindFilter = '',
}) => {
  const [statusFilter, setStatusFilter] = useState<JournalStatusFilter>(initialStatusFilter);
  const [platformFilter, setPlatformFilter] = useState(initialPlatformFilter);
  const [contentKindFilter, setContentKindFilter] = useState(initialContentKindFilter);
  const [errorCodeFilter, setErrorCodeFilter] = useState(initialErrorCodeFilter);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<UnifiedJournalRow[]>([]);
  const [observedCodes, setObservedCodes] = useState<string[]>([]);
  const [observedKinds, setObservedKinds] = useState<string[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(canViewActivity);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
    setPlatformFilter(initialPlatformFilter);
    setErrorCodeFilter(initialErrorCodeFilter);
    setContentKindFilter(initialContentKindFilter);
    setPage(1);
  }, [
    initialStatusFilter,
    initialPlatformFilter,
    initialErrorCodeFilter,
    initialContentKindFilter,
  ]);

  const loadJournal = useCallback(
    async (
      targetPage: number,
      targetStatus: JournalStatusFilter,
      targetPlatform: string,
      targetKind: string,
      targetErrorCode: string
    ) => {
      if (!canViewActivity) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: '20',
          status: targetStatus,
          days: '30',
        });
        if (targetPlatform) params.set('platform', targetPlatform);
        if (targetKind) params.set('content_kind', targetKind);
        if (targetErrorCode && targetStatus !== 'success') {
          params.set('error_code', targetErrorCode);
        }

        const res = await fetch(`/api/admin/success-log?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.message || 'Erreur lors du chargement du journal.');
        }

        const fetchedItems: UnifiedJournalRow[] = Array.isArray(json.items)
          ? json.items
          : [];
        setItems(fetchedItems);
        setPage(json.page || 1);
        setTotalPages(json.totalPages || 1);
        setTotal(json.total || 0);

        setObservedCodes((prev) => {
          const set = new Set(prev);
          for (const row of fetchedItems) {
            if (row.error_code) set.add(row.error_code);
          }
          return Array.from(set);
        });
        setObservedKinds((prev) => {
          const set = new Set(prev);
          for (const row of fetchedItems) {
            if (row.content_kind) set.add(row.content_kind);
          }
          return Array.from(set);
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur réseau');
      } finally {
        setLoading(false);
      }
    },
    [canViewActivity]
  );

  useEffect(() => {
    loadJournal(page, statusFilter, platformFilter, contentKindFilter, errorCodeFilter);
  }, [loadJournal, page, statusFilter, platformFilter, contentKindFilter, errorCodeFilter]);

  const dynamicErrorCodes = useMemo(() => {
    const base = extractDynamicErrorCodes({
      statsErrors,
      errorsByPlatform: errorsByPlatform30d,
    });
    const merged = new Set([...base, ...observedCodes]);
    if (errorCodeFilter) merged.add(errorCodeFilter);
    return Array.from(merged);
  }, [statsErrors, errorsByPlatform30d, observedCodes, errorCodeFilter]);

  const contentKindOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_CONTENT_KINDS);
    for (const k of observedKinds) set.add(k);
    if (contentKindFilter) set.add(contentKindFilter);
    return Array.from(set);
  }, [observedKinds, contentKindFilter]);

  const handleCopyRowJson = (row: UnifiedJournalRow) => {
    const normalizedTs = row.ts < 10_000_000_000 ? row.ts * 1000 : row.ts;
    const payload =
      row.status === 'success'
        ? {
            id: row.id,
            status: 'success',
            date: new Date(normalizedTs).toISOString(),
            platform: row.platform,
            content_kind: row.content_kind || null,
            engine_fn: row.engine_fn || null,
            engine_stage: row.engine_stage || null,
            duration_ms: row.duration_ms,
            country: row.country || null,
          }
        : {
            id: row.id,
            status: 'error',
            date: new Date(normalizedTs).toISOString(),
            platform: row.platform,
            content_kind: row.content_kind || null,
            engine_fn: row.engine_fn || null,
            engine_stage: row.engine_stage || null,
            http_status: row.http_status ?? null,
            error_code: row.error_code || null,
            source_domain: row.source_domain || null,
            error_message: row.error_message || null,
            duration_ms: row.duration_ms,
            country: row.country || null,
            ip_hash_short: row.ip_hash_short || null,
          };
    const key = `${row.status}-${row.id}`;
    navigator.clipboard?.writeText(JSON.stringify(payload));
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const isSuccessOnlyView = statusFilter === 'success';
  const hasSecondaryFilters = Boolean(
    platformFilter || contentKindFilter || (errorCodeFilter && !isSuccessOnlyView)
  );
  const colCount = isSuccessOnlyView ? 6 : 8;

  if (!canViewActivity) {
    return (
      <section className="bg-admin-surface border border-admin-border rounded-lg p-6 text-center text-xs text-admin-text-muted">
        Vous ne disposez pas des droits nécessaires pour consulter le journal.
      </section>
    );
  }

  return (
    <section
      aria-label="Journal unifié des téléchargements et erreurs"
      data-testid="extractions-journal-panel"
      className="bg-admin-surface border border-admin-border rounded-lg overflow-hidden"
    >
      {/* Header & Filters */}
      <div className="px-4 py-3.5 border-b border-admin-border space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-admin-text">
              Journal (30j · {formatNumberFr(total)})
            </h2>
            <p className="text-xs text-admin-text-muted">
              {statusFilter === 'success'
                ? 'Téléchargements terminés (success_log) · sans IP ni URL · tests manuels exclus'
                : statusFilter === 'error'
                ? 'Erreurs d’extraction (request_log) · conservation 30 jours'
                : 'Flux unifié des téléchargements réussis et des erreurs trié par date (30j)'}
            </p>
          </div>

          {/* Status segmented control */}
          <div
            role="group"
            aria-label="Filtrer par statut"
            className="inline-flex items-center p-0.5 rounded-md bg-admin-muted border border-admin-border-strong self-start md:self-auto"
          >
            {STATUS_OPTIONS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`journal-status-${opt.value}`}
                  aria-pressed={active}
                  onClick={() => {
                    setStatusFilter(opt.value);
                    if (opt.value === 'success') {
                      setErrorCodeFilter('');
                    }
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-admin-surface text-admin-text shadow-sm'
                      : 'text-admin-text-secondary hover:text-admin-text'
                  }`}
                >
                  {opt.dotClass && (
                    <span
                      aria-hidden="true"
                      className={`inline-block w-2 h-2 rounded-full ${opt.dotClass}`}
                    />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Secondary filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer par plateforme"
            data-testid="journal-filter-platform"
            value={platformFilter}
            onChange={(e) => {
              setPlatformFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-md bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus:outline-none focus:border-admin-accent"
          >
            {PLATFORM_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrer par type de contenu"
            data-testid="journal-filter-kind"
            value={contentKindFilter}
            onChange={(e) => {
              setContentKindFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-md bg-admin-muted border border-admin-border-strong text-xs font-mono text-admin-text focus:outline-none focus:border-admin-accent"
          >
            <option value="">Tous les types</option>
            {contentKindOptions.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>

          {!isSuccessOnlyView && (
            <select
              aria-label="Filtrer par code d'erreur"
              data-testid="journal-filter-error-code"
              value={errorCodeFilter}
              onChange={(e) => {
                setErrorCodeFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-md bg-admin-muted border border-admin-border-strong text-xs font-mono text-admin-text focus:outline-none focus:border-admin-accent"
            >
              <option value="">
                {dynamicErrorCodes.length > 0
                  ? `Tous les codes (${dynamicErrorCodes.length})`
                  : 'Aucun code enregistré'}
              </option>
              {dynamicErrorCodes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          )}

          {hasSecondaryFilters && (
            <button
              type="button"
              onClick={() => {
                setPlatformFilter('');
                setContentKindFilter('');
                setErrorCodeFilter('');
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-md border border-admin-border-strong bg-admin-muted hover:bg-admin-hover text-xs font-semibold text-admin-text cursor-pointer"
            >
              Réinitialiser
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="m-4 p-3 rounded-md bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800/70 text-red-900 dark:text-red-200 text-xs"
        >
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-admin-border bg-admin-muted/60 font-semibold text-admin-text-secondary">
              <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Plateforme</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Type</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Moteur</th>
              {!isSuccessOnlyView && (
                <th className="py-2.5 px-3 whitespace-nowrap">Détail</th>
              )}
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Durée</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Pays</th>
              {!isSuccessOnlyView && (
                <th className="py-2.5 px-3 text-right whitespace-nowrap">JSON</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-admin-border/70">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="py-8 text-center text-admin-text-muted">
                  Chargement du journal…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="py-8 text-center text-admin-text-muted">
                  {statusFilter === 'success'
                    ? 'Aucun téléchargement réussi enregistré pour ces critères.'
                    : statusFilter === 'error'
                    ? 'Aucune erreur enregistrée pour ces critères.'
                    : 'Aucune entrée enregistrée pour ces critères.'}
                </td>
              </tr>
            ) : (
              items.map((row) => {
                const rowKey = `${row.status}-${row.id}`;
                const isSuccess = row.status === 'success';
                const engineSummary = [row.engine_fn, row.engine_stage]
                  .filter((v) => Boolean(v && String(v).trim()))
                  .join(' · ');

                return (
                  <tr
                    key={rowKey}
                    data-status={row.status}
                    className="hover:bg-admin-hover/40 transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono text-admin-text-secondary whitespace-nowrap tabular-nums">
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-label={isSuccess ? 'Succès' : 'Erreur'}
                          title={isSuccess ? 'Succès' : 'Erreur'}
                          className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                            isSuccess ? 'bg-emerald-500' : 'bg-red-500'
                          }`}
                        />
                        <span>{formatDateTimeFr(row.ts)}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-admin-text whitespace-nowrap">
                      {formatPlatformDisplayName(row.platform)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-admin-text-secondary whitespace-nowrap">
                      {row.content_kind || '—'}
                    </td>
                    <td
                      className="py-2.5 px-3 font-mono text-admin-text-secondary max-w-[200px] truncate"
                      title={engineSummary || undefined}
                    >
                      {engineSummary || '—'}
                    </td>
                    {!isSuccessOnlyView && (
                      <td className="py-2.5 px-3 max-w-[240px]">
                        {isSuccess ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                            Téléchargement terminé
                          </span>
                        ) : (
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-semibold text-amber-800 dark:text-amber-300">
                                {row.error_code || '—'}
                              </span>
                              {row.http_status != null && (
                                <span className="font-mono text-[11px] text-admin-text-muted">
                                  HTTP {row.http_status}
                                </span>
                              )}
                            </div>
                            {row.error_message && (
                              <span
                                className="text-[11px] text-admin-text-muted truncate"
                                title={row.error_message}
                              >
                                {row.error_message}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono text-admin-text-secondary tabular-nums whitespace-nowrap">
                      {row.duration_ms != null ? `${row.duration_ms} ms` : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-admin-text-secondary whitespace-nowrap">
                      {row.country || '—'}
                    </td>
                    {!isSuccessOnlyView && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {isSuccess ? (
                          <span className="text-admin-text-muted">—</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleCopyRowJson(row)}
                            aria-label={`Copier le JSON de l'erreur ${row.id}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-admin-border-strong bg-admin-muted hover:bg-admin-hover text-admin-text cursor-pointer"
                          >
                            {copiedKey === rowKey ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                <span>Copié</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-admin-text-muted" />
                                <span>Copier</span>
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="px-4 py-2.5 border-t border-admin-border flex items-center justify-between text-xs text-admin-text-secondary">
        <span className="tabular-nums">
          Page <span className="font-mono">{page}</span> /{' '}
          <span className="font-mono">{totalPages}</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 rounded border border-admin-border-strong bg-admin-muted hover:bg-admin-hover text-admin-text disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Préc.</span>
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 rounded border border-admin-border-strong bg-admin-muted hover:bg-admin-hover text-admin-text disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Suiv.</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
