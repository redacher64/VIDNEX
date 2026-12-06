import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryD1Database } from '../functions/_lib/db.ts';
import {
  logDownloadSuccess,
  logExtractionEvent,
  purgeOldLogs,
} from '../functions/_lib/logger.ts';
import { buildSignedDownloadUrl } from '../functions/_lib/downloadToken.ts';
import { onRequestGet as downloadGet } from '../functions/api/download.ts';
import {
  isBotUserAgent,
  extractReferrerHost,
  categorizeReferrerHost,
  normalizeEntryPage,
  extractSafeDomain,
  sanitizeShortErrorMessage,
  extractRequestCountry,
} from '../functions/_lib/visitAnalytics.ts';
import { onRequestPost as visitPost } from '../functions/api/visit.ts';
import { onRequestGet as statsGet } from '../functions/api/admin/stats.ts';
import { onRequestGet as activityGet } from '../functions/api/admin/activity.ts';
import { onRequestGet as successLogGet } from '../functions/api/admin/success-log.ts';
import { onRequestPost as healthPost } from '../functions/api/admin/health.ts';
import { onRequestPost as loginPost } from '../functions/api/admin/login.ts';
import { onRequestPost as usersPost } from '../functions/api/admin/users.ts';
import {
  WORLD_COUNTRIES_GEOJSON,
  WORLD_COUNTRY_SHAPES,
  projectGeoLonLat,
} from '../src/pages/admin/worldCountriesGeo.ts';
import {
  buildD1VisitorsMapSummary,
  getChoroplethLevel,
} from '../src/pages/admin/visitorsMapLogic.ts';
import {
  formatSafePercent,
  formatSafeRateValue,
  formatTimeHHMM,
  formatDeltaPercent,
  computeCombinedPlatformStatus,
  buildPlatformTableRows,
  sortPlatformTableRows,
  buildActionRequiredItems,
  buildDailyChartSeries,
  computeNiceYAxis,
  extractDynamicErrorCodes,
  getVisibleErrorLogColumns,
  rankD1HumanCountries,
} from '../src/pages/admin/adminMetricsLogic.ts';
import {
  isTabAuthorizedForUser,
  getAuthorizedExtractionsSubTabs,
  normalizeLegacyAdminTab,
} from '../src/pages/admin/blogAdminLogic.ts';

test('visitAnalytics pure helpers: bot detection, referrer categorization, entry page filtering, safe domain & error sanitization', () => {
  // Bot detection
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isBotUserAgent('curl/8.4.0'), true);
  assert.equal(isBotUserAgent(''), true);
  assert.equal(
    isBotUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'),
    false
  );

  // Referrer extraction & categorization
  assert.equal(extractReferrerHost('https://www.google.fr/search?q=vidnex', ['vidnex.pro']), 'google.fr');
  assert.equal(extractReferrerHost('https://vidnex.pro/blog', ['vidnex.pro']), null);
  assert.equal(categorizeReferrerHost(null), 'direct');
  assert.equal(categorizeReferrerHost('google.fr'), 'search');
  assert.equal(categorizeReferrerHost('bing.com'), 'search');
  assert.equal(categorizeReferrerHost('t.co'), 'social');
  assert.equal(categorizeReferrerHost('www.reddit.com'), 'social');
  assert.equal(categorizeReferrerHost('news.ycombinator.com'), 'other');

  // Entry page normalization (rejects /admin, /api, static assets)
  assert.equal(normalizeEntryPage('/telecharger-video-tiktok?utm_source=google'), '/telecharger-video-tiktok');
  assert.equal(normalizeEntryPage('/'), '/');
  assert.equal(normalizeEntryPage('/admin'), null);
  assert.equal(normalizeEntryPage('/admin/stats'), null);
  assert.equal(normalizeEntryPage('/api/extract'), null);
  assert.equal(normalizeEntryPage('/assets/index.js'), null);

  // Safe domain extraction (hostname only, never path/query)
  assert.equal(extractSafeDomain('https://www.tiktok.com/@creator/video/123456?token=secret'), 'www.tiktok.com');
  assert.equal(extractSafeDomain('not-a-url'), null);

  // Error message sanitization
  assert.equal(
    sanitizeShortErrorMessage('  LinkedIn bloque\n   l’accès  pour le moment  '),
    'LinkedIn bloque l’accès pour le moment'
  );
  assert.equal(sanitizeShortErrorMessage('   '), null);

  // Country extraction from Cloudflare headers
  const reqWithHeader = new Request('https://vidnex.pro/api/visit', {
    headers: { 'CF-IPCountry': 'fr' },
  });
  assert.equal(extractRequestCountry(reqWithHeader), 'FR');
  const reqNoHeader = new Request('https://vidnex.pro/api/visit');
  assert.equal(extractRequestCountry(reqNoHeader), 'XX');
});

test('End-to-end D1 admin analytics: errors by platform, 20 recent failures, consistent counts, global conversion, real visits + bots + sources + top 10 entry pages', async () => {
  const db = createMemoryD1Database();
  const env = {
    DB: db,
    ADMIN_PASSWORD: 'test-secret-password-123',
    SESSION_SECRET: 'test-session-secret-xyz',
  };

  // 1. Authenticate as admin to get session cookie
  const loginRes = await loginPost({
    request: new Request('https://vidnex.pro/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.pro',
      },
      body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
    }),
    env,
  });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('Set-Cookie') || '';
  const cookieHeader = setCookie.split(';')[0];
  assert.ok(cookieHeader.includes('vidnex_admin_session='));

  // 2. Log real extractions (3 success + 5 failures across platforms & countries)
  await logExtractionEvent(env, {
    platform: 'tiktok',
    status: 'success',
    durationMs: 210,
    country: 'FR',
    sourceDomain: 'www.tiktok.com',
  });
  await logExtractionEvent(env, {
    platform: 'instagram',
    status: 'success',
    durationMs: 320,
    country: 'FR',
    sourceDomain: 'www.instagram.com',
  });
  await logExtractionEvent(env, {
    platform: 'facebook',
    status: 'success',
    durationMs: 410,
    country: 'MA',
    sourceDomain: 'www.facebook.com',
  });

  // Failures
  await logExtractionEvent(env, {
    platform: 'linkedin',
    status: 'error',
    errorCode: 'BLOCKED_BY_PLATFORM',
    httpStatus: 999,
    errorMessage: 'LinkedIn bloque l’accès à cette photo pour le moment.',
    sourceDomain: 'www.linkedin.com',
    country: 'FR',
    durationMs: 180,
  });
  await logExtractionEvent(env, {
    platform: 'linkedin',
    status: 'error',
    errorCode: 'BLOCKED_BY_PLATFORM',
    httpStatus: 403,
    errorMessage: 'Mur de connexion LinkedIn détecté.',
    sourceDomain: 'www.linkedin.com',
    country: 'MA',
    durationMs: 240,
  });
  await logExtractionEvent(env, {
    platform: 'instagram',
    status: 'error',
    errorCode: 'BLOCKED_BY_PLATFORM',
    httpStatus: 429,
    errorMessage: 'Rate limit Instagram atteint.',
    sourceDomain: 'www.instagram.com',
    country: 'US',
    durationMs: 510,
  });
  await logExtractionEvent(env, {
    platform: 'tiktok',
    status: 'error',
    errorCode: 'MEDIA_NOT_FOUND',
    httpStatus: 404,
    errorMessage: 'Vidéo supprimée ou privée.',
    sourceDomain: 'vm.tiktok.com',
    country: 'FR',
    durationMs: 190,
  });
  await logExtractionEvent(env, {
    platform: 'x',
    status: 'error',
    errorCode: 'TIMEOUT',
    httpStatus: 504,
    errorMessage: 'Délai dépassé sur syndication X.',
    sourceDomain: 'x.com',
    country: 'US',
    durationMs: 12000,
  });

  // 3. Fire real cookie-free visit beacons (humans + bots + /admin ignored)
  const fireVisit = async (opts: {
    path: string;
    referrer?: string;
    country: string;
    ua: string;
  }) => {
    const res = await visitPost({
      request: new Request('https://vidnex.pro/api/visit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-IPCountry': opts.country,
          'User-Agent': opts.ua,
        },
        body: JSON.stringify({ path: opts.path, referrer: opts.referrer || '' }),
      }),
      env,
    });
    assert.equal(res.status, 204);
  };

  const humanUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
  const botUa = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

  await fireVisit({ path: '/', referrer: 'https://www.google.fr/search?q=telecharger+tiktok', country: 'FR', ua: humanUa });
  await fireVisit({ path: '/telecharger-video-tiktok', referrer: 'https://www.google.com/', country: 'FR', ua: humanUa });
  await fireVisit({ path: '/telecharger-video-tiktok', referrer: '', country: 'MA', ua: humanUa });
  await fireVisit({ path: '/en/instagram-reels-downloader', referrer: 'https://t.co/abc', country: 'US', ua: humanUa });
  await fireVisit({ path: '/tools/split-image', referrer: 'https://someblog.example/article', country: 'FR', ua: humanUa });
  await fireVisit({ path: '/', referrer: '', country: 'DE', ua: botUa });
  await fireVisit({ path: '/telecharger-video-facebook', referrer: '', country: 'US', ua: botUa });
  // Must be ignored (admin route)
  await fireVisit({ path: '/admin', referrer: '', country: 'FR', ua: humanUa });

  // 4. Fetch /api/admin/stats
  const statsRes = await statsGet({
    request: new Request('https://vidnex.pro/api/admin/stats', {
      headers: { Cookie: cookieHeader },
    }),
    env,
  });
  assert.equal(statsRes.status, 200);
  const stats = (await statsRes.json()) as any;
  assert.equal(stats.ok, true);

  // Consistency check: total extractions = 8 everywhere (today = 7d = 30d = 8)
  assert.equal(stats.counts.today, 8);
  assert.equal(stats.counts.last7d, 8);
  assert.equal(stats.counts.last30d, 8);
  assert.equal(stats.funnel.extract_started, 8);
  assert.equal(stats.funnel.extract_success, 3);
  assert.equal(stats.funnel.extract_error, 5);
  // Global conversion = extract_success / extract_started = 3 / 8 = 37.5% (NOT 100%)
  assert.equal(stats.funnel.extractSuccessRate, 37.5);
  assert.equal(stats.funnel.globalConversionRate, 37.5);

  // Errors by platform table check
  const errToday = stats.errorsByPlatform.today;
  assert.ok(Array.isArray(errToday));
  const linkedinBlocked = errToday.find(
    (r: any) => r.error_code === 'BLOCKED_BY_PLATFORM' && r.platform === 'linkedin'
  );
  assert.equal(linkedinBlocked?.count, 2);
  const igBlocked = errToday.find(
    (r: any) => r.error_code === 'BLOCKED_BY_PLATFORM' && r.platform === 'instagram'
  );
  assert.equal(igBlocked?.count, 1);

  // Recent 20 failures check (full code, http_status, domain, short message)
  assert.equal(stats.recentFailures.length, 5);
  const linkedinFail = stats.recentFailures.find((f: any) => f.platform === 'linkedin');
  assert.equal(linkedinFail.error_code, 'BLOCKED_BY_PLATFORM');
  assert.equal(linkedinFail.source_domain, 'www.linkedin.com');
  assert.ok(linkedinFail.http_status === 403 || linkedinFail.http_status === 999);
  assert.ok(typeof linkedinFail.error_message === 'string' && linkedinFail.error_message.length > 0);

  // Geo consistency check (map extractions = 8, globalSuccessRate = 37.5, FR extractions = 4)
  const geoToday = stats.geo.periods.today;
  assert.equal(geoToday.humanVisits, 5);
  assert.equal(geoToday.botVisits, 2);
  assert.equal(geoToday.totalVisits, 7);
  assert.equal(geoToday.totalExtractions, 8);
  assert.equal(geoToday.globalSuccessRate, 37.5);

  const frGeo = geoToday.countries.find((c: any) => c.countryCode === 'FR');
  assert.equal(frGeo.humanVisits, 3);
  assert.equal(frGeo.extractions, 4);
  assert.equal(frGeo.extractSuccess, 2);
  assert.equal(frGeo.successRate, 50);

  // Sum of country extractions equals total D1 extractions (8)
  const sumCountryExtractions = geoToday.countries.reduce(
    (acc: number, c: any) => acc + c.extractions,
    0
  );
  assert.equal(sumCountryExtractions, stats.counts.today);

  // Visitor sources categories (human only: 2 search, 1 direct, 1 social, 1 other)
  const catMap = new Map(geoToday.sources.categories.map((c: any) => [c.category, c.visits]));
  assert.equal(catMap.get('search'), 2);
  assert.equal(catMap.get('direct'), 1);
  assert.equal(catMap.get('social'), 1);
  assert.equal(catMap.get('other'), 1);

  // Top entry pages (/admin excluded)
  const topPages = geoToday.sources.topEntryPages;
  assert.equal(topPages[0].page, '/telecharger-video-tiktok');
  assert.equal(topPages[0].visits, 2);
  assert.equal(topPages.some((p: any) => p.page.startsWith('/admin')), false);

  // Frontend summary helper stays 100% consistent with D1 payload
  const uiSummary = buildD1VisitorsMapSummary('today', stats);
  assert.equal(uiSummary.totalExtractions, stats.counts.today);
  assert.equal(uiSummary.humanVisits, 5);
  assert.equal(uiSummary.botVisits, 2);
  assert.equal(uiSummary.globalSuccessRate, 37.5);
  assert.equal(getChoroplethLevel(3, 3), 5);
  assert.equal(getChoroplethLevel(0, 3), 0);
});

test('Embedded World Countries GeoJSON: self-contained, valid polygons, and bounded SVG projection', () => {
  assert.equal(WORLD_COUNTRIES_GEOJSON.type, 'FeatureCollection');
  assert.ok(WORLD_COUNTRY_SHAPES.length >= 90);

  const codes = new Set(WORLD_COUNTRY_SHAPES.map((s) => s.code));
  for (const required of ['FR', 'US', 'MA', 'DZ', 'DE', 'GB', 'BR', 'JP', 'AU', 'IN']) {
    assert.ok(codes.has(required), `Missing country polygon for ${required}`);
  }

  for (const shape of WORLD_COUNTRY_SHAPES) {
    assert.ok(shape.d.startsWith('M'), `Invalid SVG path for ${shape.code}`);
    assert.ok(shape.d.endsWith('Z'), `Unclosed SVG path for ${shape.code}`);
    assert.ok(shape.centroidX >= 0 && shape.centroidX <= 1000);
    assert.ok(shape.centroidY >= 0 && shape.centroidY <= 500);
  }

  const [x0, y0] = projectGeoLonLat(0, 0);
  assert.equal(x0, 500);
  assert.ok(y0 > 200 && y0 < 350);
});

test('Multi-sheet Excel (.xlsx) export: 7 sheets, 30 full days, 720 hourly rows (UTC + Morocco), real types, bold headers, frozen top row, filters, and empty fallback', async () => {
  const { unzipSync, strFromU8 } = await import('fflate');
  const xlsxMod = await import('xlsx');
  const XLSX = ((xlsxMod as any).default || xlsxMod) as typeof xlsxMod;
  const {
    generateAdminStatsXlsxBuffer,
    getMoroccoHourForUtc,
    isoDayToExcelSerial,
  } = await import('../src/pages/admin/excelExport.ts');

  // Seed real D1 database across multiple hours & platforms
  const db = createMemoryD1Database();
  const env = {
    DB: db,
    ADMIN_PASSWORD: 'excel-test-password-123',
    SESSION_SECRET: 'excel-test-session-secret',
  };

  const loginRes = await loginPost({
    request: new Request('https://vidnex.pro/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.pro',
      },
      body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
    }),
    env,
  });
  const cookieHeader = (loginRes.headers.get('Set-Cookie') || '').split(';')[0];

  const todayIso = new Date().toISOString().slice(0, 10);
  const tsHour09 = Date.parse(`${todayIso}T09:15:00.000Z`);
  const tsHour14 = Date.parse(`${todayIso}T14:30:00.000Z`);

  await logExtractionEvent(env, {
    platform: 'tiktok',
    status: 'success',
    stage: 'direct',
    durationMs: 180,
    country: 'MA',
    ts: tsHour09,
  });
  await logExtractionEvent(env, {
    platform: 'instagram',
    status: 'success',
    stage: 'tiers',
    durationMs: 250,
    country: 'FR',
    ts: tsHour14,
  });
  await logExtractionEvent(env, {
    platform: 'linkedin',
    status: 'error',
    errorCode: 'BLOCKED_BY_PLATFORM',
    httpStatus: 999,
    errorMessage: 'LinkedIn bloque l’accès pour le moment.',
    sourceDomain: 'www.linkedin.com',
    country: 'FR',
    durationMs: 220,
    ts: tsHour14 + 1000,
  });

  await visitPost({
    request: new Request('https://vidnex.pro/api/visit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-IPCountry': 'MA',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        path: '/telecharger-video-tiktok',
        referrer: 'https://www.google.com/search?q=vidnex',
      }),
    }),
    env,
  });
  await visitPost({
    request: new Request('https://vidnex.pro/api/visit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-IPCountry': 'FR',
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)',
      },
      body: JSON.stringify({ path: '/', referrer: '' }),
    }),
    env,
  });

  const statsRes = await statsGet({
    request: new Request('https://vidnex.pro/api/admin/stats', {
      headers: { Cookie: cookieHeader },
    }),
    env,
  });
  assert.equal(statsRes.status, 200);
  const stats = (await statsRes.json()) as any;

  // Verify hourly buckets returned from D1
  assert.ok(Array.isArray(stats.hourly));
  const h09 = stats.hourly.find((h: any) => h.day === todayIso && h.hour === 9);
  const h14 = stats.hourly.find((h: any) => h.day === todayIso && h.hour === 14);
  assert.equal(h09?.success, 1);
  assert.equal(h09?.error, 0);
  assert.equal(h14?.success, 1);
  assert.equal(h14?.error, 1);
  assert.equal(h14?.total, 2);

  // Generate Excel file (with a sample success log row)
  const { filename, bytes } = await generateAdminStatsXlsxBuffer(stats, undefined, [
    {
      ts: Date.parse(`${todayIso}T14:00:00.000Z`),
      platform: 'tiktok',
      content_kind: 'video',
      engine_fn: 'tiktok.video',
      engine_stage: 'direct',
      duration_ms: 420,
      country: 'FR',
    },
  ]);
  assert.equal(filename, `vidnex-stats-${todayIso}.xlsx`);
  assert.ok(bytes.byteLength > 2000);

  // Re-open with SheetJS to verify workbook integrity & separate columns
  const wb = XLSX.read(bytes, { type: 'array', cellStyles: true });
  assert.deepEqual(wb.SheetNames, [
    'Résumé',
    'Par jour',
    'Par heure',
    'Erreurs',
    'Pays',
    'Sources de trafic',
    'Funnel',
    'Journal succès',
  ]);

  // 1. Résumé
  const wsResume = wb.Sheets['Résumé'];
  assert.equal(wsResume['A1']?.v, 'Indicateur');
  assert.equal(wsResume['B2']?.t, 'n');
  assert.equal(wsResume['B2']?.v, 3); // 3 total calls
  assert.equal(wsResume['B5']?.t, 'n'); // Taux de succès as real numeric ratio
  assert.ok(Math.abs(Number(wsResume['B5']?.v) - 2 / 3) < 0.001);

  // 2. Par jour (always 30 full days, real Excel date serial + real numbers + percentage)
  const wsDaily = wb.Sheets['Par jour'];
  const dailyAoa = XLSX.utils.sheet_to_json(wsDaily, { header: 1 }) as unknown[][];
  assert.equal(dailyAoa.length, 31); // 1 header + 30 full days
  assert.equal(wsDaily['A2']?.t, 'n'); // real Excel date serial, not text
  assert.equal(wsDaily['A2']?.z, 'yyyy-mm-dd');
  assert.equal(wsDaily['A31']?.v, isoDayToExcelSerial(todayIso));
  assert.equal(wsDaily['B31']?.t, 'n');
  assert.equal(wsDaily['B31']?.v, 3);
  assert.equal(wsDaily['F31']?.t, 'n');
  assert.equal(wsDaily['F31']?.z, '0.0%');

  // 3. Par heure (30 days × 24 hours = 720 rows, including hours at 0, UTC + Morocco time)
  const wsHourly = wb.Sheets['Par heure'];
  const hourlyAoa = XLSX.utils.sheet_to_json(wsHourly, { header: 1 }) as unknown[][];
  assert.equal(hourlyAoa.length, 1 + 30 * 24); // 721 rows total
  // Find today's 14:00 UTC row (last day index = 29 -> 1-based row = 1 + 29*24 + 14 + 1 = 712)
  const row14 = 1 + 29 * 24 + 14 + 1;
  assert.equal(wsHourly[`A${row14}`]?.v, isoDayToExcelSerial(todayIso));
  assert.equal(wsHourly[`B${row14}`]?.t, 'n');
  assert.equal(wsHourly[`B${row14}`]?.z, 'hh:mm');
  assert.ok(Math.abs(Number(wsHourly[`B${row14}`]?.v) - 14 / 24) < 1e-6);
  const expectedMorocco14 = getMoroccoHourForUtc(todayIso, 14);
  assert.equal(expectedMorocco14, 15);
  assert.ok(Math.abs(Number(wsHourly[`C${row14}`]?.v) - expectedMorocco14 / 24) < 1e-6);
  assert.equal(wsHourly[`D${row14}`]?.v, 2); // 2 calls at 14h UTC
  assert.equal(wsHourly[`E${row14}`]?.v, 1); // 1 success
  assert.equal(wsHourly[`F${row14}`]?.v, 1); // 1 error
  assert.ok(Math.abs(Number(wsHourly[`G${row14}`]?.v) - 0.5) < 1e-6);
  // Hour with 0 calls exists too (00:00 UTC today)
  const row00 = 1 + 29 * 24 + 1;
  assert.equal(wsHourly[`D${row00}`]?.v, 0);

  // 4. Erreurs (full code + recent failures with real Excel datetime)
  const wsErrors = wb.Sheets['Erreurs'];
  assert.equal(wsErrors['A2']?.v, 'BLOCKED_BY_PLATFORM');
  assert.equal(wsErrors['B2']?.v, 'LinkedIn');
  assert.equal(wsErrors['C2']?.v, 1);
  // Recent failure row is at row 6 (row 1 header, row 2 agg, row 3 blank, row 4 title, row 5 header, row 6 data)
  assert.equal(wsErrors['A6']?.t, 'n');
  assert.equal(wsErrors['A6']?.z, 'yyyy-mm-dd hh:mm:ss');
  assert.equal(wsErrors['C6']?.v, 'BLOCKED_BY_PLATFORM');
  assert.equal(wsErrors['E6']?.v, 'www.linkedin.com');

  // 5. Pays
  const wsPays = wb.Sheets['Pays'];
  assert.equal(wsPays['A1']?.v, 'Pays');
  assert.ok(String(wsPays['A2']?.v || '').includes('(MA)'));
  assert.equal(wsPays['B2']?.v, 1);
  assert.equal(wsPays['C2']?.v, 1);
  assert.equal(wsPays['D2']?.v, 1);

  // 6. Sources de trafic
  const wsSources = wb.Sheets['Sources de trafic'];
  assert.equal(wsSources['A1']?.v, 'Catégorie');
  assert.equal(wsSources['A2']?.v, 'Recherche');
  assert.equal(wsSources['B2']?.v, 'google.com');
  assert.equal(wsSources['C2']?.v, 1);

  // 7. Funnel
  const wsFunnel = wb.Sheets['Funnel'];
  assert.equal(wsFunnel['B2']?.v, 'extract_started');
  assert.equal(wsFunnel['C2']?.v, 3);
  assert.equal(wsFunnel['B3']?.v, 'extract_success');
  assert.equal(wsFunnel['C3']?.v, 2);

  // 8. Journal succès
  const wsSuccessLog = wb.Sheets['Journal succès'];
  assert.equal(wsSuccessLog['A1']?.v, 'Date (UTC)');
  assert.equal(wsSuccessLog['A2']?.t, 'n');
  assert.equal(wsSuccessLog['A2']?.z, 'yyyy-mm-dd hh:mm:ss');
  assert.equal(wsSuccessLog['B2']?.v, 'TikTok');
  assert.equal(wsSuccessLog['C2']?.v, 'video');
  assert.equal(wsSuccessLog['D2']?.v, 'tiktok.video');
  assert.equal(wsSuccessLog['E2']?.v, 'direct');
  assert.equal(wsSuccessLog['F2']?.v, 420);
  assert.equal(wsSuccessLog['G2']?.v, 'FR');

  // Verify raw OOXML formatting: bold font in styles.xml + frozen pane + autoFilter + cols on all 8 sheets
  const unzipped = unzipSync(bytes);
  const stylesXml = strFromU8(unzipped['xl/styles.xml']);
  assert.ok(stylesXml.includes('<b/>'), 'xl/styles.xml must define a bold font');
  assert.ok(stylesXml.includes('applyFont="1"'), 'xl/styles.xml must define a bold header cellXf');

  for (let i = 1; i <= 8; i++) {
    const sheetXml = strFromU8(unzipped[`xl/worksheets/sheet${i}.xml`]);
    assert.ok(
      sheetXml.includes('ySplit="1"') && sheetXml.includes('state="frozen"'),
      `sheet${i}.xml must freeze row 1`
    );
    assert.ok(sheetXml.includes('<autoFilter '), `sheet${i}.xml must have active autoFilter`);
    assert.ok(sheetXml.includes('<cols>'), `sheet${i}.xml must define adjusted column widths`);
    assert.ok(/<row r="1"[^>]*>.*?s="\d+"/.test(sheetXml), `sheet${i}.xml row 1 must apply bold header style`);
  }

  // Empty dataset check: keeps headers + "Aucune donnée" row on every empty sheet
  const { bytes: emptyBytes } = await generateAdminStatsXlsxBuffer({
    ok: true,
    dbConnected: true,
    daily: [],
    hourly: [],
    errorsByPlatform: { today: [], '7d': [], '30d': [] },
    recentFailures: [],
    geo: {
      periods: {
        '30d': {
          humanVisits: 0,
          botVisits: 0,
          countries: [],
          sources: { categories: [], topReferrerHosts: [], topEntryPages: [] },
        },
      },
    },
  });
  const emptyWb = XLSX.read(emptyBytes, { type: 'array' });
  assert.equal(emptyWb.SheetNames.length, 8);
  for (const sheetName of [
    'Par jour',
    'Par heure',
    'Erreurs',
    'Pays',
    'Sources de trafic',
    'Funnel',
    'Journal succès',
  ]) {
    const s = emptyWb.Sheets[sheetName];
    assert.equal(s['A2']?.v, 'Aucune donnée', `Empty sheet "${sheetName}" must show "Aucune donnée"`);
  }
});

test('Cookie consent: versioned localStorage persistence, default opt-out gating, 10-language copy, and legal Privacy coverage', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { SUPPORTED_LOCALES } = await import('../src/i18n/config.ts');
  const {
    COOKIE_CONSENT_STORAGE_KEY,
    COOKIE_CONSENT_VERSION,
    COOKIE_CONSENT_COPY,
    parseCookieConsent,
    readCookieConsent,
    saveCookieConsent,
    hasAdvertisingConsent,
    hasAnalyticsConsent,
    subscribeCookieConsent,
    resetCookieConsentCacheForTests,
  } = await import('../src/utils/cookieConsent.ts');

  // 1. Versioned key & parser validation
  assert.equal(COOKIE_CONSENT_STORAGE_KEY, 'vidnex_cookie_consent_v1');
  assert.equal(COOKIE_CONSENT_VERSION, 1);
  assert.equal(parseCookieConsent(null), null);
  assert.equal(parseCookieConsent('not-json'), null);
  assert.equal(
    parseCookieConsent(JSON.stringify({ version: 99, essential: true, analytics: true, advertising: true })),
    null
  );
  assert.equal(
    parseCookieConsent(JSON.stringify({ version: 1, essential: true, analytics: 'yes', advertising: true })),
    null
  );

  const parsed = parseCookieConsent(
    JSON.stringify({
      version: 1,
      essential: true,
      analytics: false,
      advertising: true,
      updatedAt: '2026-11-26T12:00:00.000Z',
    })
  );
  assert.ok(parsed);
  assert.equal(parsed?.essential, true);
  assert.equal(parsed?.analytics, false);
  assert.equal(parsed?.advertising, true);

  // 2. Simulated browser window/localStorage lifecycle
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  const originalWindow = (globalThis as any).window;
  (globalThis as any).window = { localStorage: mockLocalStorage };
  resetCookieConsentCacheForTests();

  try {
    // Default (no choice stored): advertising & analytics MUST be false (strict opt-in)
    assert.equal(readCookieConsent(), null);
    assert.equal(hasAdvertisingConsent(), false);
    assert.equal(hasAnalyticsConsent(), false);

    const events: Array<{ analytics: boolean; advertising: boolean } | null> = [];
    const unsub = subscribeCookieConsent((c) => {
      events.push(c ? { analytics: c.analytics, advertising: c.advertising } : null);
    });

    // Reject all
    saveCookieConsent({ analytics: false, advertising: false });
    assert.equal(hasAdvertisingConsent(), false);
    assert.equal(hasAnalyticsConsent(), false);
    assert.ok(store.has(COOKIE_CONSENT_STORAGE_KEY));

    // Customize: analytics only -> ads remain blocked
    saveCookieConsent({ analytics: true, advertising: false });
    assert.equal(hasAnalyticsConsent(), true);
    assert.equal(hasAdvertisingConsent(), false);

    // Accept all -> both enabled
    saveCookieConsent({ analytics: true, advertising: true });
    assert.equal(hasAnalyticsConsent(), true);
    assert.equal(hasAdvertisingConsent(), true);

    // Revoke advertising -> immediately false
    saveCookieConsent({ analytics: true, advertising: false });
    assert.equal(hasAdvertisingConsent(), false);

    unsub();
    assert.equal(events.length, 4);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    resetCookieConsentCacheForTests();
  }

  // 3. All 10 supported locales have complete cookie banner & modal translations
  for (const locale of SUPPORTED_LOCALES) {
    const copy = COOKIE_CONSENT_COPY[locale];
    assert.ok(copy, `Missing COOKIE_CONSENT_COPY for ${locale}`);
    assert.ok(copy.acceptAll.length > 0);
    assert.ok(copy.rejectAll.length > 0);
    assert.ok(copy.customize.length > 0);
    assert.ok(copy.saveChoices.length > 0);
    assert.ok(copy.footerLinkLabel.length > 0);
    assert.ok(copy.categories.essential.title.length > 0);
    assert.ok(copy.categories.analytics.title.length > 0);
    assert.ok(copy.categories.advertising.title.length > 0);

    // 4. All 10 legal Privacy JSON files document vidnex_cookie_consent_v1 & Adsterra
    const legalPath = path.resolve(process.cwd(), 'src/i18n/legal', `${locale}.json`);
    const legalData = JSON.parse(fs.readFileSync(legalPath, 'utf8'));
    const privacyText = (legalData.privacy?.sections || [])
      .flatMap((s: any) => [s.heading || '', ...(s.paragraphs || [])])
      .join('\n');
    assert.ok(
      privacyText.includes('vidnex_cookie_consent_v1'),
      `Privacy page for ${locale} must document vidnex_cookie_consent_v1`
    );
    assert.ok(
      privacyText.includes('Adsterra'),
      `Privacy page for ${locale} must describe Adsterra advertising partner`
    );
  }
});

test('adminMetricsLogic: zero denominator always renders "—" and never 0% or 100%', () => {
  assert.equal(formatSafePercent(0, 0), '—');
  assert.equal(formatSafePercent(10, 0), '—');
  assert.equal(formatSafePercent(5, -3), '—');
  assert.equal(formatSafePercent(null, 0), '—');
  assert.equal(formatSafePercent(1, 4), '25 %');
  assert.equal(formatSafePercent(4, 4), '100 %');

  assert.equal(formatSafeRateValue(0, 0), '—');
  assert.equal(formatSafeRateValue(100, 0), '—');
  assert.equal(formatSafeRateValue(92.4, 25), '92,4 %');

  assert.equal(formatDeltaPercent(10, 0), null);
  assert.deepEqual(formatDeltaPercent(120, 100), { label: '+20 %', direction: 'up' });
  assert.deepEqual(formatDeltaPercent(80, 100), { label: '-20 %', direction: 'down' });
  assert.deepEqual(formatDeltaPercent(50, 50), { label: '0 %', direction: 'flat' });

  assert.equal(formatTimeHHMM(null), '—');
  assert.match(formatTimeHHMM(new Date(2026, 10, 26, 9, 5)), /^09:05$/);
});

test('adminMetricsLogic: combined platform status never shows OK on 0% real traffic or failed probe', () => {
  // Never green at 0% with real traffic
  assert.equal(
    computeCombinedPlatformStatus({ total: 1, successRate: 0, lastTestOk: 1, lastTestTs: 1700000000 }),
    'critical'
  );
  // < 50% with >= 5 requests => critical even if probe passed
  assert.equal(
    computeCombinedPlatformStatus({ total: 10, successRate: 40, lastTestOk: 1, lastTestTs: 1700000000 }),
    'critical'
  );
  // Failed probe => critical even with high past success
  assert.equal(
    computeCombinedPlatformStatus({ total: 50, successRate: 98, lastTestOk: 0, lastTestTs: 1700000000 }),
    'critical'
  );
  // 50-84% => degraded
  assert.equal(
    computeCombinedPlatformStatus({ total: 10, successRate: 70, lastTestOk: 1, lastTestTs: 1700000000 }),
    'degraded'
  );
  // >= 85% and healthy => ok
  assert.equal(
    computeCombinedPlatformStatus({ total: 20, successRate: 95, lastTestOk: 1, lastTestTs: 1700000000 }),
    'ok'
  );
  // 0 traffic and no probe => idle ("Sans trafic")
  assert.equal(
    computeCombinedPlatformStatus({ total: 0, successRate: null, lastTestOk: null, lastTestTs: null }),
    'idle'
  );
});

test('adminMetricsLogic: buildActionRequiredItems flags <50% (>=5 req), down engine, and dominant error', () => {
  const stats: any = {
    platforms: {
      tiktok: { total: 40, success: 38, error: 2, successRate: 95 },
      instagram: { total: 12, success: 4, error: 8, successRate: 33.3 }, // <50% & >=5 => flagged
      facebook: { total: 3, success: 0, error: 3, successRate: 0 }, // <5 req => not low-rate flagged
      linkedin: { total: 10, success: 9, error: 1, successRate: 90 },
    },
    errors: [
      { code: 'BLOCKED_BY_PLATFORM', count: 9 },
      { code: 'TIMEOUT', count: 3 },
    ],
    errorsByPlatform: {
      '30d': [
        { platform: 'instagram', error_code: 'BLOCKED_BY_PLATFORM', count: 8 },
      ],
    },
  };
  const engines: any = {
    tiktok: { platform: 'tiktok', last_test_ok: 1, last_test_ts: 1700000000, last_success_ts: 1700000000, last_error_code: null },
    instagram: { platform: 'instagram', last_test_ok: 0, last_test_ts: 1700000000, last_success_ts: null, last_error_code: 'BLOCKED_BY_PLATFORM' },
    linkedin: { platform: 'linkedin', last_test_ok: 0, last_test_ts: 1700000000, last_success_ts: null, last_error_code: 'LOGIN_REQUIRED' },
  };

  const rows = buildPlatformTableRows(stats, engines);
  assert.equal(rows.length, 6);
  const sortedByTotal = sortPlatformTableRows(rows, 'total', 'desc');
  assert.equal(sortedByTotal[0].key, 'tiktok');
  const igRow = rows.find((r) => r.key === 'instagram')!;
  assert.equal(igRow.status, 'critical');
  assert.equal(igRow.topError, 'BLOCKED_BY_PLATFORM');

  const actions = buildActionRequiredItems(stats, engines);
  const ids = actions.map((a) => a.id);
  assert.ok(ids.includes('low-rate-instagram'));
  assert.ok(!ids.includes('low-rate-facebook'), 'must ignore platforms with < 5 requests');
  assert.ok(ids.includes('engine-down-linkedin'));
  assert.ok(!ids.includes('engine-down-instagram'), 'must not duplicate already-flagged low-rate platform');
  assert.ok(ids.includes('dominant-error-BLOCKED_BY_PLATFORM'));
});

test('adminMetricsLogic: buildDailyChartSeries fills dense 7d and 30d series even when sparse or empty', () => {
  const empty7 = buildDailyChartSeries([], '7d', '2026-11-26');
  assert.equal(empty7.points.length, 7);
  assert.equal(empty7.points[0].day, '2026-11-20');
  assert.equal(empty7.points[6].day, '2026-11-26');
  assert.equal(empty7.maxTotal, 0);

  const sparse30 = buildDailyChartSeries(
    [
      { day: '2026-11-25', total: 10, success: 8, error: 2, download_success: 6 },
      { day: '2026-11-26', total: 15, success: 12, error: 3, download_success: 10 },
    ],
    '30d',
    '2026-11-26'
  );
  assert.equal(sparse30.points.length, 30);
  assert.equal(sparse30.maxTotal, 15);
  assert.equal(sparse30.totalCalls, 25);
  assert.equal(sparse30.totalSuccess, 20);
  assert.equal(sparse30.totalError, 5);
  assert.equal(sparse30.points[29].successRate, 80);
  assert.equal(sparse30.points[0].successRate, null);
});

test('adminMetricsLogic: dynamic error codes & auto-hiding empty log columns', () => {
  const codes = extractDynamicErrorCodes({
    statsErrors: [
      { code: 'TIMEOUT', count: 3 },
      { code: 'BLOCKED_BY_PLATFORM', count: 14 },
    ],
    errorsByPlatform: [{ platform: 'x', error_code: 'MEDIA_NOT_FOUND', count: 2 }],
    activityItems: [{ error_code: 'LOGIN_REQUIRED' }, { error_code: null }],
  });
  assert.deepEqual(codes, ['BLOCKED_BY_PLATFORM', 'TIMEOUT', 'MEDIA_NOT_FOUND', 'LOGIN_REQUIRED']);

  const colsAllEmpty = getVisibleErrorLogColumns([
    {
      id: 1,
      ts: 1700000000,
      platform: 'tiktok',
      status: 'error',
      error_code: 'TIMEOUT',
      http_status: 504,
      duration_ms: 1200,
      source_domain: null,
      error_message: '',
      content_kind: null,
      ip_hash_short: 'anonyme',
    },
  ]);
  assert.equal(colsAllEmpty.httpStatus, true);
  assert.equal(colsAllEmpty.duration, true);
  assert.equal(colsAllEmpty.sourceDomain, false);
  assert.equal(colsAllEmpty.errorMessage, false);
  assert.equal(colsAllEmpty.contentKind, false);
  assert.equal(colsAllEmpty.ip, false);

  const colsWithData = getVisibleErrorLogColumns([
    {
      id: 2,
      ts: 1700000001,
      platform: 'instagram',
      status: 'error',
      error_code: 'BLOCKED_BY_PLATFORM',
      http_status: 403,
      duration_ms: 840,
      source_domain: 'www.instagram.com',
      error_message: 'HTTP 403',
      content_kind: 'reel',
      ip_hash_short: 'a1b2c3d4',
    },
  ]);
  assert.equal(colsWithData.sourceDomain, true);
  assert.equal(colsWithData.errorMessage, true);
  assert.equal(colsWithData.contentKind, true);
  assert.equal(colsWithData.ip, true);
});

test('blogAdminLogic: Extractions RBAC permissions & legacy tab normalization', () => {
  const owner: any = { id: 'owner', username: 'admin', isOwner: true, permissions: [] };
  assert.equal(isTabAuthorizedForUser('extractions', owner), true);
  assert.deepEqual(getAuthorizedExtractionsSubTabs(owner), [
    'plateformes',
    'erreurs',
    'journal',
    'entonnoir',
  ]);

  const healthOnly: any = { id: 'u1', username: 'ops', isOwner: false, permissions: ['health.view'] };
  assert.equal(isTabAuthorizedForUser('extractions', healthOnly), true);
  assert.deepEqual(getAuthorizedExtractionsSubTabs(healthOnly), ['plateformes']);

  const activityOnly: any = { id: 'u2', username: 'support', isOwner: false, permissions: ['activity.view'] };
  assert.equal(isTabAuthorizedForUser('extractions', activityOnly), true);
  assert.deepEqual(getAuthorizedExtractionsSubTabs(activityOnly), ['erreurs', 'journal']);

  const blogOnly: any = { id: 'u3', username: 'editor', isOwner: false, permissions: ['blog.write'] };
  assert.equal(isTabAuthorizedForUser('extractions', blogOnly), false);
  assert.deepEqual(getAuthorizedExtractionsSubTabs(blogOnly), []);

  assert.deepEqual(normalizeLegacyAdminTab('health'), { tab: 'extractions', subTab: 'plateformes' });
  assert.deepEqual(normalizeLegacyAdminTab('activity'), { tab: 'extractions', subTab: 'erreurs' });
  assert.deepEqual(normalizeLegacyAdminTab('dashboard'), { tab: 'dashboard' });
});

test('adminMetricsLogic: computeNiceYAxis returns clean round integer graduations', () => {
  assert.deepEqual(computeNiceYAxis(0), { max: 10, ticks: [0, 5, 10] });
  assert.deepEqual(computeNiceYAxis(2), { max: 2, ticks: [0, 1, 2] });
  assert.deepEqual(computeNiceYAxis(7), { max: 10, ticks: [0, 5, 10] });
  assert.deepEqual(computeNiceYAxis(13), { max: 20, ticks: [0, 10, 20] });
  assert.deepEqual(computeNiceYAxis(18), { max: 20, ticks: [0, 10, 20] });
  assert.deepEqual(computeNiceYAxis(37), { max: 40, ticks: [0, 10, 20, 30, 40] });
  assert.deepEqual(computeNiceYAxis(125), { max: 150, ticks: [0, 50, 100, 150] });
});

test('admin activity?status=error&days=30 aligns 1:1 with stats 30d error breakdown and excludes legacy success/expired rows', async () => {
  const db = createMemoryD1Database();
  const env: any = {
    DB: db,
    ADMIN_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'test-session-secret',
  };

  const loginRes = await loginPost({
    request: new Request('https://vidnex.pro/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.pro',
      },
      body: JSON.stringify({ login: 'admin', password: 'test-admin-password' }),
    }),
    env,
  } as any);
  assert.equal(loginRes.status, 200);
  const cookie = (loginRes.headers.get('Set-Cookie') || '').split(';')[0];
  assert.ok(cookie);

  const nowMs = Date.now();
  const oldMs = nowMs - 40 * 86_400_000;
  const insertSql = `INSERT INTO request_log (ts, platform, status, error_code, duration_ms, ip_hash, engine_stage, http_status, content_kind, engine_fn, error_message, source_domain, country) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  await db
    .prepare(insertSql)
    .bind(nowMs - 60_000, 'tiktok', 'error', 'BLOCKED_BY_PLATFORM', 120, 'abc123', 'direct', 403, 'video', 'extractTikTok', 'HTTP 403', 'www.tiktok.com', 'FR')
    .run();
  await db
    .prepare(insertSql)
    .bind(nowMs - 120_000, 'instagram_profile', 'error', 'NOT_FOUND', 90, 'def456', 'direct', 404, 'profile', 'extractInstagram', 'HTTP 404', 'www.instagram.com', 'MA')
    .run();
  await db
    .prepare(insertSql)
    .bind(nowMs - 180_000, 'tiktok', 'success', null, 80, 'ghi789', 'direct', 200, 'video', 'extractTikTok', null, 'www.tiktok.com', 'FR')
    .run();
  await db
    .prepare(insertSql)
    .bind(oldMs, 'facebook', 'error', 'TIMEOUT', 5000, 'jkl012', 'direct', 504, 'video', 'extractFacebook', 'Timeout', 'www.facebook.com', 'US')
    .run();

  const statsRes = await statsGet({
    request: new Request('https://vidnex.pro/api/admin/stats', {
      headers: { Cookie: cookie },
    }),
    env,
  } as any);
  const statsJson: any = await statsRes.json();
  assert.equal(statsJson.ok, true);
  const breakdownTotal = (statsJson.errorsByPlatform?.['30d'] || []).reduce(
    (acc: number, row: any) => acc + Number(row.count || 0),
    0
  );
  assert.equal(breakdownTotal, 2);

  const actFilteredRes = await activityGet({
    request: new Request('https://vidnex.pro/api/admin/activity?page=1&limit=20&status=error&days=30', {
      headers: { Cookie: cookie },
    }),
    env,
  } as any);
  const actFilteredJson: any = await actFilteredRes.json();
  assert.equal(actFilteredJson.ok, true);
  assert.equal(actFilteredJson.total, breakdownTotal);
  assert.equal(actFilteredJson.items.length, 2);
  assert.ok(actFilteredJson.items.every((row: any) => row.status === 'error'));
});

test('admin health manual test_engine updates engine_status without polluting daily_metrics or request_log', async () => {
  const db = createMemoryD1Database();
  const env: any = {
    DB: db,
    ADMIN_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'test-session-secret',
  };

  const loginRes = await loginPost({
    request: new Request('https://vidnex.pro/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.pro',
      },
      body: JSON.stringify({ login: 'admin', password: 'test-admin-password' }),
    }),
    env,
  } as any);
  assert.equal(loginRes.status, 200);
  const cookie = (loginRes.headers.get('Set-Cookie') || '').split(';')[0];

  const testRes = await healthPost({
    request: new Request('https://vidnex.pro/api/admin/health', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.pro',
        Cookie: cookie,
      },
      body: JSON.stringify({
        action: 'test_engine',
        platform: 'tiktok',
        url: 'https://example.invalid/not-a-tiktok-video',
      }),
    }),
    env,
  } as any);
  assert.equal(testRes.status, 200);
  const testJson: any = await testRes.json();
  assert.equal(testJson.testOk, false);
  assert.equal(testJson.errorCode, 'UNSUPPORTED_URL');

  const engineRow: any = await db
    .prepare('SELECT platform, last_test_ok, last_test_ts FROM engine_status WHERE platform = ?')
    .bind('tiktok')
    .first();
  assert.ok(engineRow);
  assert.equal(engineRow.last_test_ok, 0);
  assert.ok(Number(engineRow.last_test_ts) > 0);

  // Verify zero pollution in both activity (request_log) and stats (daily_metrics)
  const actRes = await activityGet({
    request: new Request('https://vidnex.pro/api/admin/activity?page=1&limit=20', {
      headers: { Cookie: cookie },
    }),
    env,
  } as any);
  const actJson: any = await actRes.json();
  assert.equal(actJson.total, 0);

  const statsRes = await statsGet({
    request: new Request('https://vidnex.pro/api/admin/stats', {
      headers: { Cookie: cookie },
    }),
    env,
  } as any);
  const statsJson: any = await statsRes.json();
  assert.equal(statsJson.funnel.extract_started, 0);
  assert.equal(statsJson.funnel.extract_error, 0);
});

test('adminMetricsLogic: rankD1HumanCountries strictly ranks human visits identically for Overview and Audience', () => {
  const ranked = rankD1HumanCountries([
    { countryCode: 'us', humanVisits: 0 },
    { countryCode: 'ma', humanVisits: 10 },
    { countryCode: 'fr', humanVisits: 30 },
    { countryCode: 'de', humanVisits: 10 },
  ]);
  assert.deepEqual(ranked, [
    { countryCode: 'FR', humanVisits: 30, percentage: 60 },
    { countryCode: 'DE', humanVisits: 10, percentage: 20 },
    { countryCode: 'MA', humanVisits: 10, percentage: 20 },
  ]);
  assert.deepEqual(rankD1HumanCountries([]), []);
});

test('success_log: /api/download writes 1 row per finished file matching funnel download_success, captures cf-ipcountry, excludes manual tests, and swallows DB errors', async () => {
  const db = createMemoryD1Database();
  const env: any = {
    DB: db,
    ADMIN_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'test-session-secret',
    DOWNLOAD_TOKEN_SECRET: 'test-dl-secret',
  };

  const originalFetch = globalThis.fetch;
  const fakeMp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
  globalThis.fetch = (async () =>
    new Response(fakeMp4, {
      status: 200,
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': String(fakeMp4.byteLength),
      },
    })) as typeof fetch;

  try {
    const signed1 = await buildSignedDownloadUrl(
      {
        url: 'https://v16-webapp-prime.tiktokcdn.com/video/12345.mp4',
        filename: 'tiktok_demo_1.mp4',
        contentKind: 'video',
        engineFn: 'tiktok.video',
        engineStage: 'direct',
      },
      env
    );
    const signedInline = await buildSignedDownloadUrl(
      {
        url: 'https://v16-webapp-prime.tiktokcdn.com/video/thumb.jpg',
        filename: 'tiktok_demo_thumb.jpg',
        inline: true,
      },
      env
    );
    const signed2 = await buildSignedDownloadUrl(
      {
        url: 'https://scontent.cdninstagram.com/v/reel_99.mp4',
        filename: 'VIDNEX_instagram_demo_1.mp4',
        contentKind: 'reel',
        engineFn: 'instagram.post',
        engineStage: 'graphql',
      },
      env
    );

    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) };

    // 1. Real TikTok download with cf-ipcountry: MA
    const res1 = await downloadGet({
      request: new Request(`https://vidnex.space${signed1}`, {
        headers: { 'cf-ipcountry': 'MA', 'CF-Connecting-IP': '198.51.100.10' },
      }),
      env,
      ctx,
    });
    assert.equal(res1.status, 200);
    await res1.arrayBuffer();

    // 2. Inline preview (must NOT log into success_log or download_success)
    const resInline = await downloadGet({
      request: new Request(`https://vidnex.space${signedInline}`, {
        headers: { 'cf-ipcountry': 'MA', 'CF-Connecting-IP': '198.51.100.10' },
      }),
      env,
      ctx,
    });
    assert.equal(resInline.status, 200);
    await resInline.arrayBuffer();

    // 3. Manual test download (must NOT log into success_log)
    const resManual = await downloadGet({
      request: new Request(`https://vidnex.space${signed2}&test=1`, {
        headers: { 'cf-ipcountry': 'FR', 'CF-Connecting-IP': '198.51.100.11' },
      }),
      env,
      ctx,
    });
    assert.equal(resManual.status, 200);
    await resManual.arrayBuffer();

    // 4. Real Instagram download with cf-ipcountry: FR
    const res2 = await downloadGet({
      request: new Request(`https://vidnex.space${signed2}`, {
        headers: { 'cf-ipcountry': 'FR', 'CF-Connecting-IP': '198.51.100.12' },
      }),
      env,
      ctx,
    });
    assert.equal(res2.status, 200);
    await res2.arrayBuffer();

    await Promise.allSettled(pending);

    // Login as owner and verify /api/admin/success-log matches funnel.download_success
    const loginRes = await loginPost({
      request: new Request('https://vidnex.space/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://vidnex.space' },
        body: JSON.stringify({ login: 'admin', password: 'test-admin-password' }),
      }),
      env,
    } as any);
    const cookie = (loginRes.headers.get('Set-Cookie') || '').split(';')[0];

    const statsRes = await statsGet({
      request: new Request('https://vidnex.space/api/admin/stats', {
        headers: { Cookie: cookie },
      }),
      env,
    } as any);
    const statsJson: any = await statsRes.json();
    assert.equal(statsJson.funnel.download_success, 2);

    const logRes = await successLogGet({
      request: new Request('https://vidnex.space/api/admin/success-log?status=success&limit=20&page=1', {
        headers: { Cookie: cookie },
      }),
      env,
    });
    assert.equal(logRes.status, 200);
    const logJson: any = await logRes.json();
    assert.equal(logJson.total, statsJson.funnel.download_success);
    assert.equal(logJson.items.length, 2);

    // Verify no IP or URL in any success row
    for (const row of logJson.items) {
      assert.equal(row.status, 'success');
      assert.equal(row.ip_hash_short, null);
      assert.equal('ip_hash' in row, false);
      assert.equal('url' in row, false);
    }

    const tiktokRow = logJson.items.find((r: any) => r.platform === 'tiktok');
    assert.ok(tiktokRow);
    assert.equal(tiktokRow.content_kind, 'video');
    assert.equal(tiktokRow.engine_fn, 'tiktok.video');
    assert.equal(tiktokRow.engine_stage, 'direct');
    assert.equal(tiktokRow.country, 'MA');

    // 5. Silent error tolerance: a throwing DB must NEVER fail a download
    const brokenDb: any = {
      prepare: () => ({
        bind: () => ({
          run: async () => {
            throw new Error('D1 write error simulated');
          },
          first: async () => {
            throw new Error('D1 read error simulated');
          },
          all: async () => {
            throw new Error('D1 read error simulated');
          },
        }),
      }),
      batch: async () => {
        throw new Error('D1 batch error simulated');
      },
      exec: async () => {
        throw new Error('D1 exec error simulated');
      },
    };
    await assert.doesNotReject(() =>
      logDownloadSuccess({ DB: brokenDb }, { platform: 'tiktok', durationMs: 120, country: 'FR' })
    );

    const signedBroken = await buildSignedDownloadUrl(
      {
        url: 'https://v16-webapp-prime.tiktok.com/video/999.mp4',
        filename: 'VIDNEX_tiktok_broken.mp4',
      },
      { DOWNLOAD_TOKEN_SECRET: 'test-dl-secret' }
    );
    const resBroken = await downloadGet({
      request: new Request(`https://vidnex.space${signedBroken}`, {
        headers: { 'cf-ipcountry': 'DE' },
      }),
      env: { DB: brokenDb, DOWNLOAD_TOKEN_SECRET: 'test-dl-secret' },
      ctx,
    });
    assert.equal(resBroken.status, 200);
    const bufBroken = await resBroken.arrayBuffer();
    assert.equal(bufBroken.byteLength, fakeMp4.byteLength);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('success_log API: RBAC protections, platform/content_kind filters, UNION ALL merged sorting, pagination, and 30d purge', async () => {
  const db = createMemoryD1Database();
  const env: any = {
    DB: db,
    ADMIN_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'test-session-secret',
  };

  // Unauthenticated request -> 401
  const unauthRes = await successLogGet({
    request: new Request('https://vidnex.space/api/admin/success-log'),
    env,
  });
  assert.equal(unauthRes.status, 401);

  // Login as owner
  const ownerLogin = await loginPost({
    request: new Request('https://vidnex.space/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://vidnex.space' },
      body: JSON.stringify({ login: 'admin', password: 'test-admin-password' }),
    }),
    env,
  } as any);
  const ownerCookie = (ownerLogin.headers.get('Set-Cookie') || '').split(';')[0];

  // Create a health-only sub-user (NO activity.view) and verify 403
  const createRes = await usersPost({
    request: new Request('https://vidnex.space/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        Cookie: ownerCookie,
      },
      body: JSON.stringify({
        action: 'create',
        login: 'ops_no_activity',
        displayName: 'Ops Only',
        roleLabel: 'Ops',
        password: 'StrongPassword123!',
        permissions: ['health.view'],
      }),
    }),
    env,
  } as any);
  assert.equal(createRes.status, 201);

  const createJson: any = await createRes.json();
  const tempPassword = String(createJson.temporaryPassword || 'StrongPassword123!');

  const subLogin = await loginPost({
    request: new Request('https://vidnex.space/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://vidnex.space' },
      body: JSON.stringify({ login: 'ops_no_activity', password: tempPassword }),
    }),
    env,
  } as any);
  assert.equal(subLogin.status, 200);
  const subCookie = (subLogin.headers.get('Set-Cookie') || '').split(';')[0];

  const forbiddenRes = await successLogGet({
    request: new Request('https://vidnex.space/api/admin/success-log', {
      headers: { Cookie: subCookie },
    }),
    env,
  });
  assert.equal(forbiddenRes.status, 403);

  const now = Date.now();
  const expiredTs = now - 35 * 24 * 60 * 60 * 1000;

  // Seed success_log (1 expired + 3 recent) and request_log (2 recent errors)
  await logDownloadSuccess(env, {
    platform: 'tiktok',
    contentKind: 'video',
    engineFn: 'tiktok.video',
    engineStage: 'direct',
    durationMs: 210,
    country: 'FR',
    ts: expiredTs,
  });
  await logDownloadSuccess(env, {
    platform: 'tiktok',
    contentKind: 'video',
    engineFn: 'tiktok.video',
    engineStage: 'direct',
    durationMs: 310,
    country: 'MA',
    ts: now - 5_000,
  });
  await logDownloadSuccess(env, {
    platform: 'instagram_profile',
    contentKind: 'profile',
    engineFn: 'instagram.profile',
    engineStage: 'web_profile_info',
    durationMs: 180,
    country: 'US',
    ts: now - 3_000,
  });
  await logDownloadSuccess(env, {
    platform: 'x',
    contentKind: 'video',
    engineFn: 'x.tweet',
    engineStage: 'syndication',
    durationMs: 450,
    country: null,
    ts: now - 1_000,
  });

  await logExtractionEvent(env, {
    platform: 'instagram',
    status: 'error',
    errorCode: 'PRIVATE_OR_LOGIN_REQUIRED',
    errorMessage: 'Private account',
    durationMs: 900,
    contentKind: 'reel',
    engineFn: 'instagram.post',
    engineStage: 'graphql',
    httpStatus: 403,
    country: 'FR',
    ts: now - 4_000,
  });
  await logExtractionEvent(env, {
    platform: 'tiktok',
    status: 'error',
    errorCode: 'TIMEOUT',
    errorMessage: 'Upstream timeout',
    durationMs: 8000,
    contentKind: 'video',
    engineFn: 'tiktok.video',
    engineStage: 'tikwm',
    country: 'DE',
    ts: now - 2_000,
  });

  // Purge > 30d rows and verify expired success_log row is removed
  await purgeOldLogs(env, now);

  // 1. status=success (3 recent rows remain)
  const sRes = await successLogGet({
    request: new Request('https://vidnex.space/api/admin/success-log?status=success&page=1&limit=20', {
      headers: { Cookie: ownerCookie },
    }),
    env,
  });
  const sJson: any = await sRes.json();
  assert.equal(sJson.ok, true);
  assert.equal(sJson.total, 3);
  assert.equal(sJson.items[0].platform, 'x');
  assert.equal(sJson.items[0].country, null);

  // 2. Filter platform=instagram (includes instagram_profile) & content_kind=profile
  const igRes = await successLogGet({
    request: new Request('https://vidnex.space/api/admin/success-log?status=success&platform=instagram&content_kind=profile', {
      headers: { Cookie: ownerCookie },
    }),
    env,
  });
  const igJson: any = await igRes.json();
  assert.equal(igJson.total, 1);
  assert.equal(igJson.items[0].platform, 'instagram_profile');

  // 3. status=all -> UNION ALL of 3 successes + 2 errors = 5 rows sorted strictly by ts DESC
  const allRes = await successLogGet({
    request: new Request('https://vidnex.space/api/admin/success-log?status=all&page=1&limit=20', {
      headers: { Cookie: ownerCookie },
    }),
    env,
  });
  const allJson: any = await allRes.json();
  assert.equal(allJson.total, 5);
  assert.deepEqual(
    allJson.items.map((r: any) => `${r.status}:${r.platform}`),
    [
      'success:x',
      'error:tiktok',
      'success:instagram_profile',
      'error:instagram',
      'success:tiktok',
    ]
  );

  // 4. Pagination (limit=2, page=2)
  const page2Res = await successLogGet({
    request: new Request('https://vidnex.space/api/admin/success-log?status=all&page=2&limit=2', {
      headers: { Cookie: ownerCookie },
    }),
    env,
  });
  const page2Json: any = await page2Res.json();
  assert.equal(page2Json.total, 5);
  assert.equal(page2Json.totalPages, 3);
  assert.equal(page2Json.items.length, 2);
  assert.equal(page2Json.items[0].status, 'success');
  assert.equal(page2Json.items[0].platform, 'instagram_profile');
});




