/**
 * Route Cloudflare Pages Function : `GET /api/admin/success-log`
 * Journal paginé des téléchargements réussis (`success_log`) et vue fusionnée
 * `UNION ALL` avec les erreurs (`request_log`) pour le statut « Tous ».
 *
 * Protections identiques à `/api/admin/activity` :
 * - Session HMAC + permission RBAC `activity.view`
 * - `Cache-Control: no-store`
 * - Requêtes SQL strictement paramétrées
 * - Aucune IP ni URL dans les lignes de succès
 */

import { type AdminEnv, ensureD1Schema, getDb } from '../../_lib/db.ts';
import { requirePermission } from '../../_lib/auth.ts';

export interface PagesContext {
  request: Request;
  env?: AdminEnv;
}

export type SuccessLogStatusFilter = 'success' | 'error' | 'all';

interface RawUnifiedLogRow {
  id: number;
  ts: number;
  platform: string;
  status?: string;
  content_kind?: string | null;
  engine_fn?: string | null;
  engine_stage?: string | null;
  duration_ms: number;
  country?: string | null;
  error_code?: string | null;
  http_status?: number | null;
  error_message?: string | null;
  source_domain?: string | null;
  ip_hash?: string | null;
}

const VALID_PLATFORMS = new Set([
  'tiktok',
  'instagram',
  'instagram_profile',
  'x',
  'facebook',
  'linkedin',
  'unknown',
]);

function normalizeStatusParam(raw: string | null): SuccessLogStatusFilter {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'all') return 'all';
  if (clean === 'error') return 'error';
  return 'success';
}

function buildSuccessWhereClause(params: {
  sinceTs: number | null;
  platform: string;
  contentKind: string;
}): { whereSql: string; bindings: unknown[] } {
  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (params.sinceTs !== null) {
    conditions.push('ts >= ?');
    bindings.push(params.sinceTs);
  }
  if (params.platform && VALID_PLATFORMS.has(params.platform)) {
    if (params.platform === 'instagram') {
      conditions.push('platform IN (?, ?)');
      bindings.push('instagram', 'instagram_profile');
    } else {
      conditions.push('platform = ?');
      bindings.push(params.platform);
    }
  }
  if (params.contentKind) {
    conditions.push('content_kind = ?');
    bindings.push(params.contentKind);
  }

  return {
    whereSql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    bindings,
  };
}

function buildErrorWhereClause(params: {
  sinceTs: number | null;
  platform: string;
  contentKind: string;
  errorCode: string;
}): { whereSql: string; bindings: unknown[] } {
  const conditions: string[] = ["status = 'error'"];
  const bindings: unknown[] = [];

  if (params.sinceTs !== null) {
    conditions.push('ts >= ?');
    bindings.push(params.sinceTs);
  }
  if (params.platform && VALID_PLATFORMS.has(params.platform)) {
    if (params.platform === 'instagram') {
      conditions.push('platform IN (?, ?)');
      bindings.push('instagram', 'instagram_profile');
    } else {
      conditions.push('platform = ?');
      bindings.push(params.platform);
    }
  }
  if (params.contentKind) {
    conditions.push('content_kind = ?');
    bindings.push(params.contentKind);
  }
  if (params.errorCode) {
    conditions.push('error_code = ?');
    bindings.push(params.errorCode);
  }

  return {
    whereSql: `WHERE ${conditions.join(' AND ')}`,
    bindings,
  };
}

function formatJournalRow(row: RawUnifiedLogRow, defaultStatus: 'success' | 'error') {
  const rowStatus = row.status === 'error' ? 'error' : row.status === 'success' ? 'success' : defaultStatus;
  if (rowStatus === 'success') {
    return {
      id: Number(row.id),
      ts: Number(row.ts),
      platform: String(row.platform || 'unknown'),
      status: 'success' as const,
      content_kind: row.content_kind ?? null,
      engine_fn: row.engine_fn ?? null,
      engine_stage: row.engine_stage ?? null,
      duration_ms: Number(row.duration_ms ?? 0),
      country: row.country ?? null,
      error_code: null,
      http_status: null,
      error_message: null,
      source_domain: null,
      ip_hash_short: null,
    };
  }
  return {
    id: Number(row.id),
    ts: Number(row.ts),
    platform: String(row.platform || 'unknown'),
    status: 'error' as const,
    content_kind: row.content_kind ?? null,
    engine_fn: row.engine_fn ?? null,
    engine_stage: row.engine_stage ?? null,
    duration_ms: Number(row.duration_ms ?? 0),
    country: row.country && row.country !== 'XX' ? row.country : null,
    error_code: row.error_code ?? null,
    http_status: row.http_status ?? null,
    error_message: row.error_message ?? null,
    source_domain: row.source_domain ?? null,
    ip_hash_short: row.ip_hash ? String(row.ip_hash).slice(0, 8) : null,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, 'activity.view');
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const limit = Math.min(
    500,
    Math.max(1, Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20)
  );
  const offset = (page - 1) * limit;

  const status = normalizeStatusParam(url.searchParams.get('status'));
  const platform = (url.searchParams.get('platform') || '').trim().toLowerCase();
  const contentKind = (url.searchParams.get('content_kind') || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 64);
  const errorCode = (url.searchParams.get('error_code') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 64);

  const daysRaw = Number.parseInt(url.searchParams.get('days') || '', 10);
  const days =
    Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(30, Math.max(1, daysRaw)) : 0;
  const sinceTs = days > 0 ? Date.now() - days * 24 * 60 * 60 * 1000 : null;

  const db = getDb(env);
  if (!db) {
    return new Response(
      JSON.stringify({
        ok: true,
        dbConnected: false,
        page,
        limit,
        total: 0,
        totalPages: 1,
        status,
        items: [],
        logs: [],
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  try {
    await ensureD1Schema(db);

    let total = 0;
    let formatted: ReturnType<typeof formatJournalRow>[] = [];

    // When status === 'all' and error_code is specified, only errors can match error_code
    const effectiveMode: SuccessLogStatusFilter =
      status === 'all' && errorCode ? 'error' : status;

    if (effectiveMode === 'success') {
      const { whereSql, bindings } = buildSuccessWhereClause({
        sinceTs,
        platform,
        contentKind,
      });

      const countRow = await db
        .prepare(`SELECT COUNT(*) as total FROM success_log ${whereSql}`)
        .bind(...bindings)
        .first<{ total: number }>();
      total = Number(countRow?.total || 0);

      const listRes = await db
        .prepare(
          `SELECT id, ts, platform, content_kind, engine_fn, engine_stage, duration_ms, country
           FROM success_log
           ${whereSql}
           ORDER BY ts DESC, id DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...bindings, limit, offset)
        .all<RawUnifiedLogRow>();

      formatted = (listRes.results || []).map((row) =>
        formatJournalRow(row, 'success')
      );
    } else if (effectiveMode === 'error') {
      const { whereSql, bindings } = buildErrorWhereClause({
        sinceTs,
        platform,
        contentKind,
        errorCode,
      });

      const countRow = await db
        .prepare(`SELECT COUNT(*) as total FROM request_log ${whereSql}`)
        .bind(...bindings)
        .first<{ total: number }>();
      total = Number(countRow?.total || 0);

      const listRes = await db
        .prepare(
          `SELECT id, ts, platform, status, error_code, duration_ms, ip_hash, engine_stage, http_status, content_kind, engine_fn, error_message, source_domain, country
           FROM request_log
           ${whereSql}
           ORDER BY ts DESC, id DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...bindings, limit, offset)
        .all<RawUnifiedLogRow>();

      formatted = (listRes.results || []).map((row) =>
        formatJournalRow(row, 'error')
      );
    } else {
      // status === 'all': merge success_log and request_log via UNION ALL sorted by date
      const sWhere = buildSuccessWhereClause({
        sinceTs,
        platform,
        contentKind,
      });
      const eWhere = buildErrorWhereClause({
        sinceTs,
        platform,
        contentKind,
        errorCode: '',
      });
      const unionSql = `
        SELECT id, ts, platform, 'success' AS status, content_kind, engine_fn, engine_stage,
               duration_ms, country, NULL AS error_code, NULL AS http_status,
               NULL AS error_message, NULL AS source_domain, '' AS ip_hash
        FROM success_log
        ${sWhere.whereSql}
        UNION ALL
        SELECT id, ts, platform, 'error' AS status, content_kind, engine_fn, engine_stage,
               duration_ms, country, error_code, http_status,
               error_message, source_domain, ip_hash
        FROM request_log
        ${eWhere.whereSql}
      `;
      const unionBindings = [...sWhere.bindings, ...eWhere.bindings];

      const countRow = await db
        .prepare(`SELECT COUNT(*) as total FROM (${unionSql}) AS combined`)
        .bind(...unionBindings)
        .first<{ total: number }>();
      total = Number(countRow?.total || 0);

      const listRes = await db
        .prepare(
          `SELECT id, ts, platform, status, content_kind, engine_fn, engine_stage,
                  duration_ms, country, error_code, http_status, error_message, source_domain, ip_hash
           FROM (${unionSql}) AS combined
           ORDER BY ts DESC, id DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...unionBindings, limit, offset)
        .all<RawUnifiedLogRow>();

      formatted = (listRes.results || []).map((row) =>
        formatJournalRow(row, row.status === 'error' ? 'error' : 'success')
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        dbConnected: true,
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        status,
        items: formatted,
        logs: formatted,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({
        ok: false,
        message: 'Erreur lors de la lecture du journal dans D1.',
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
