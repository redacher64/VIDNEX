import React, { useMemo } from 'react';
import type { ErrorByPlatformEntry } from '../dashboardWidgetLogic';
import {
  formatNumberFr,
  formatPlatformDisplayName,
  formatSafePercent,
  type JournalStatusFilter,
} from '../adminMetricsLogic';

export interface ErrorsLogPanelProps {
  statsErrors: ReadonlyArray<{ code: string; count: number }>;
  errorsByPlatform30d: ReadonlyArray<ErrorByPlatformEntry>;
  canViewActivity: boolean;
  initialPlatformFilter?: string;
  initialErrorCodeFilter?: string;
  onOpenJournal?: (filter: {
    status: JournalStatusFilter;
    platform?: string;
    errorCode?: string;
  }) => void;
}

export const ErrorsLogPanel: React.FC<ErrorsLogPanelProps> = ({
  statsErrors,
  errorsByPlatform30d,
  canViewActivity,
  initialPlatformFilter = '',
  initialErrorCodeFilter = '',
  onOpenJournal,
}) => {
  const allBreakdownRows = useMemo(() => {
    if (errorsByPlatform30d.length > 0) {
      return [...errorsByPlatform30d].sort((a, b) => b.count - a.count);
    }
    return statsErrors.map((e) => ({
      error_code: e.code,
      platform: '',
      count: e.count,
    }));
  }, [errorsByPlatform30d, statsErrors]);

  const breakdownRows = useMemo(() => allBreakdownRows.slice(0, 18), [allBreakdownRows]);

  const totalBreakdownErrors = useMemo(
    () => allBreakdownRows.reduce((acc, r) => acc + Math.max(0, Number(r.count || 0)), 0),
    [allBreakdownRows]
  );

  const handleClickBreakdown = (code: string, platform: string) => {
    if (onOpenJournal) {
      onOpenJournal({
        status: 'error',
        platform: platform || '',
        errorCode: code,
      });
    }
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Répartition des erreurs sur 30 jours"
        className="bg-admin-surface border border-admin-border rounded-lg p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-bold text-admin-text">
              Répartition des erreurs (30j · {formatNumberFr(totalBreakdownErrors)})
            </h2>
            <p className="text-xs text-admin-text-muted">
              Journal détaillé request_log (erreurs 30j UTC) · cliquez sur une erreur pour ouvrir le Journal filtré
            </p>
          </div>
          {canViewActivity && onOpenJournal && (
            <button
              type="button"
              onClick={() =>
                onOpenJournal({
                  status: 'error',
                  platform: initialPlatformFilter || '',
                  errorCode: initialErrorCodeFilter || '',
                })
              }
              className="px-3 py-1.5 rounded-md border border-admin-border-strong bg-admin-muted hover:bg-admin-hover text-xs font-semibold text-admin-text cursor-pointer transition-colors"
            >
              Ouvrir le Journal (Erreurs) →
            </button>
          )}
        </div>

        {breakdownRows.length === 0 ? (
          <p className="text-xs text-admin-text-muted py-6 text-center">
            Aucune erreur enregistrée sur les 30 derniers jours.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {breakdownRows.map((row) => {
              const isHighlighted =
                initialErrorCodeFilter === row.error_code &&
                (!row.platform || initialPlatformFilter === row.platform);
              return (
                <button
                  key={`${row.error_code}-${row.platform || 'all'}`}
                  type="button"
                  disabled={!onOpenJournal}
                  onClick={() => handleClickBreakdown(row.error_code, row.platform)}
                  className={`text-left p-2.5 rounded-md border transition-colors flex items-center justify-between gap-2 text-xs ${
                    onOpenJournal ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isHighlighted
                      ? 'border-admin-accent bg-admin-accent-bg'
                      : 'border-admin-border hover:border-admin-border-strong hover:bg-admin-hover/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-admin-text break-all">
                      {row.error_code}
                    </div>
                    {row.platform && (
                      <div className="text-[11px] text-admin-text-muted">
                        {formatPlatformDisplayName(row.platform)}
                      </div>
                    )}
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-bold text-red-700 dark:text-red-400">
                      {formatNumberFr(row.count)}
                    </div>
                    <div className="text-[11px] text-admin-text-muted">
                      {formatSafePercent(row.count, totalBreakdownErrors)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
