import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  computeDailyUsageSummary,
  buildDailyUsageCsv,
} from './dashboardWidgetLogic';
import { VisitorsMap, type VisitorsMapProps } from './VisitorsMap';
import { AdminPageHeader } from './AdminPageHeader';
import {
  buildActionRequiredItems,
  buildPlatformTableRows,
  formatDateTimeFr,
  formatPlatformDisplayName,
  type AdminEngineStatusRow,
  type AdminNavigationTarget,
  type AdminOverviewPeriod,
  type AdminPlatformKey,
  type AdminStatsData,
  type UnifiedJournalRow,
} from './adminMetricsLogic';
import { OverviewKpiRow } from './overview/OverviewKpiRow';
import { DailySuccessChart } from './overview/DailySuccessChart';
import { ActionRequiredPanel } from './overview/ActionRequiredPanel';
import { OverviewMiniLists } from './overview/OverviewMiniLists';

export { VisitorsMap, type VisitorsMapProps, buildDailyUsageCsv };

export interface DashboardProps {
  onNavigate?: (target: AdminNavigationTarget) => void;
  onNavigateTab?: (tab: 'health' | 'activity' | 'controls' | 'visitors') => void;
  canViewHealth?: boolean;
  canViewActivity?: boolean;
}

const OVERVIEW_PERIOD_OPTIONS = [
  { id: 'today', label: "Aujourd'hui" },
  { id: '7d', label: '7j' },
  { id: '30d', label: '30j' },
] as const;

export const Dashboard: React.FC<DashboardProps> = ({
  onNavigate,
  onNavigateTab,
  canViewHealth = true,
  canViewActivity = true,
}) => {
  const [data, setData] = useState<AdminStatsData | null>(null);
  const [engines, setEngines] = useState<
    Partial<Record<AdminPlatformKey, AdminEngineStatusRow>>
  >({});
  const [recentDownloads, setRecentDownloads] = useState<UnifiedJournalRow[]>([]);
  const [period, setPeriod] = useState<AdminOverviewPeriod>('7d');
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const statsPromise = fetch('/api/admin/stats', {
        headers: { Accept: 'application/json' },
      });
      const healthPromise = canViewHealth
        ? fetch('/api/admin/health', { headers: { Accept: 'application/json' } }).catch(
            () => null
          )
        : Promise.resolve(null);
      const recentDownloadsPromise = canViewActivity
        ? fetch('/api/admin/success-log?status=success&limit=5&page=1', {
            headers: { Accept: 'application/json' },
          }).catch(() => null)
        : Promise.resolve(null);

      const [statsRes, healthRes, recentDownloadsRes] = await Promise.all([
        statsPromise,
        healthPromise,
        recentDownloadsPromise,
      ]);
      const statsJson = await statsRes.json();
      if (!statsRes.ok || !statsJson.ok) {
        throw new Error(statsJson.message || 'Erreur lors du chargement des métriques.');
      }
      setData(statsJson);
      setFetchedAt(Date.now());

      if (healthRes && healthRes.ok) {
        const healthJson = await healthRes.json().catch(() => null);
        if (healthJson?.ok && healthJson.engines) {
          setEngines(healthJson.engines);
        }
      }

      if (recentDownloadsRes && recentDownloadsRes.ok) {
        const recentJson = await recentDownloadsRes.json().catch(() => null);
        if (recentJson?.ok && Array.isArray(recentJson.items)) {
          setRecentDownloads(recentJson.items.slice(0, 5));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, [canViewHealth, canViewActivity]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const handleExportExcel = async () => {
    if (exporting || !data) return;
    setExporting(true);
    setError(null);
    try {
      const { downloadAdminStatsExcel } = await import('./excelExport');
      await downloadAdminStatsExcel(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Erreur lors de l’export Excel : ${err.message}`
          : 'Erreur lors de l’export Excel.'
      );
    } finally {
      setExporting(false);
    }
  };

  const handleNavigate = (target: AdminNavigationTarget) => {
    if (onNavigate) {
      onNavigate(target);
      return;
    }
    if (onNavigateTab) {
      if (target.tab === 'visitors') onNavigateTab('visitors');
      else if (target.tab === 'controls') onNavigateTab('controls');
      else if (target.subTab === 'erreurs') onNavigateTab('activity');
      else onNavigateTab('health');
    }
  };

  const summary = useMemo(() => computeDailyUsageSummary(data), [data]);

  const periodMetrics = useMemo(() => {
    if (period === 'today') {
      return {
        total: summary.today.total,
        success: summary.today.success,
        error: summary.today.error,
        previousTotal: summary.yesterday.total,
        previousSuccessRate:
          summary.yesterday.total > 0 ? summary.yesterday.successRate : null,
      };
    }
    if (period === '7d') {
      return {
        total: summary.last7d.total,
        success: summary.last7d.success,
        error: summary.last7d.error,
        previousTotal: null,
        previousSuccessRate: null,
      };
    }
    return {
      total: summary.last30d.total,
      success: summary.last30d.success,
      error: summary.last30d.error,
      previousTotal: null,
      previousSuccessRate: null,
    };
  }, [period, summary]);

  const chartRange: '7d' | '30d' = period === '30d' ? '30d' : '7d';
  const periodLabel =
    period === 'today' ? "Aujourd'hui" : period === '7d' ? '7j' : '30j';

  const geoPeriod = data?.geo?.periods?.[period];
  const humanVisits = Math.max(0, Number(geoPeriod?.humanVisits || 0));
  const botVisits = Math.max(0, Number(geoPeriod?.botVisits || 0));

  const platformRows = useMemo(
    () => buildPlatformTableRows(data, engines),
    [data, engines]
  );

  const actionItems = useMemo(
    () => buildActionRequiredItems(data, engines),
    [data, engines]
  );

  const miniCountries = useMemo(
    () =>
      (geoPeriod?.countries || []).map((c) => ({
        countryCode: c.countryCode,
        humanVisits: Number(c.humanVisits || 0),
        extractions: Number(c.extractions || 0),
      })),
    [geoPeriod?.countries]
  );

  const miniSources = useMemo(
    () =>
      (geoPeriod?.sources?.categories || []).map((s) => ({
        category: s.category,
        label: s.label,
        visits: Number(s.visits || 0),
      })),
    [geoPeriod?.sources?.categories]
  );

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Vue d'ensemble"
        subtitle="Synthèse opérationnelle en temps réel · Cloudflare D1"
        fetchedAt={fetchedAt}
        loading={loading}
        onRefresh={loadStats}
        onExport={handleExportExcel}
        exporting={exporting}
        exportDisabled={!data || loading}
        periodOptions={OVERVIEW_PERIOD_OPTIONS}
        selectedPeriod={period}
        onSelectPeriod={setPeriod}
        periodAriaLabel="Période de la vue d'ensemble"
      />

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800/70 text-red-900 dark:text-red-200 text-xs"
        >
          {error}
        </div>
      )}

      {/* 4 KPI cards with click-to-detail */}
      <OverviewKpiRow
        period={period}
        extractionsTotal={periodMetrics.total}
        extractionsSuccess={periodMetrics.success}
        extractionsError={periodMetrics.error}
        previousExtractionsTotal={periodMetrics.previousTotal}
        previousSuccessRate={periodMetrics.previousSuccessRate}
        humanVisits={humanVisits}
        botVisits={botVisits}
        loading={loading}
        onNavigate={handleNavigate}
      />

      {/* Daily chart (follows page period) + Automatic "À traiter (30j)" panel */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-8">
          <DailySuccessChart daily={data?.daily} range={chartRange} />
        </div>
        <div className="md:col-span-4">
          <ActionRequiredPanel items={actionItems} onNavigate={handleNavigate} />
        </div>
      </div>

      {/* 3 Mini-lists: Top plateformes (30j), Top 5 pays (humains), Sources de trafic */}
      <OverviewMiniLists
        platforms={platformRows}
        countries={miniCountries}
        sources={miniSources}
        period={period}
        periodLabel={periodLabel}
        onNavigate={handleNavigate}
      />

      {/* Derniers téléchargements (5 lignes) + lien vers le Journal */}
      {canViewActivity && (
        <section
          aria-label="Derniers téléchargements"
          data-testid="overview-recent-downloads"
          className="bg-admin-surface border border-admin-border rounded-lg overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-admin-border flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-admin-text">
                Derniers téléchargements
              </h2>
              <p className="text-xs text-admin-text-muted">
                5 derniers fichiers terminés · sans IP ni URL
              </p>
            </div>
            <button
              type="button"
              data-testid="overview-open-journal-btn"
              onClick={() =>
                handleNavigate({
                  tab: 'extractions',
                  subTab: 'journal',
                  journalStatus: 'success',
                })
              }
              className="text-xs font-semibold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Voir le journal →
            </button>
          </div>

          {recentDownloads.length === 0 ? (
            <p className="px-4 py-6 text-xs text-admin-text-muted text-center">
              {loading
                ? 'Chargement des derniers téléchargements…'
                : 'Aucun téléchargement enregistré pour le moment.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-admin-border bg-admin-muted/60 font-semibold text-admin-text-secondary">
                    <th className="py-2 px-3 whitespace-nowrap">Date</th>
                    <th className="py-2 px-3 whitespace-nowrap">Plateforme</th>
                    <th className="py-2 px-3 whitespace-nowrap">Type</th>
                    <th className="py-2 px-3 whitespace-nowrap">Moteur</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Durée</th>
                    <th className="py-2 px-3 whitespace-nowrap">Pays</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border/70">
                  {recentDownloads.map((row) => {
                    const engineSummary = [row.engine_fn, row.engine_stage]
                      .filter((v) => Boolean(v && String(v).trim()))
                      .join(' · ');
                    return (
                      <tr
                        key={`recent-${row.id}`}
                        className="hover:bg-admin-hover/40 transition-colors"
                      >
                        <td className="py-2 px-3 font-mono text-admin-text-secondary whitespace-nowrap tabular-nums">
                          <span className="inline-flex items-center gap-2">
                            <span
                              aria-label="Succès"
                              className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                            />
                            <span>{formatDateTimeFr(row.ts)}</span>
                          </span>
                        </td>
                        <td className="py-2 px-3 font-semibold text-admin-text whitespace-nowrap">
                          {formatPlatformDisplayName(row.platform)}
                        </td>
                        <td className="py-2 px-3 font-mono text-admin-text-secondary whitespace-nowrap">
                          {row.content_kind || '—'}
                        </td>
                        <td className="py-2 px-3 font-mono text-admin-text-secondary max-w-[180px] truncate">
                          {engineSummary || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-admin-text-secondary tabular-nums whitespace-nowrap">
                          {row.duration_ms != null ? `${row.duration_ms} ms` : '—'}
                        </td>
                        <td className="py-2 px-3 font-mono text-admin-text-secondary whitespace-nowrap">
                          {row.country || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export const DashboardWidget = Dashboard;
export type DashboardWidgetProps = DashboardProps;

