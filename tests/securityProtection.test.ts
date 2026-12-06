import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.ts';
import {
  createMemoryD1Database,
  hashIpAddress,
  type AdminEnv,
} from '../functions/_lib/db.ts';
import {
  resetD1RateLimitFallback,
  resetRateLimitBuckets,
} from '../functions/_lib/ratelimit.ts';
import {
  markIpSuspect,
  MAX_EXTRACT_URL_LENGTH,
  resetSecurityMemoryState,
} from '../functions/_lib/security.ts';
import {
  createTurnstilePassCookieValue,
  TURNSTILE_PASS_COOKIE_NAME,
  TURNSTILE_PASS_TTL_MS,
  verifyTurnstilePassCookie,
} from '../functions/_lib/turnstile.ts';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function makeEnv(
  db = createMemoryD1Database(),
  extra: Partial<AdminEnv> = {}
): AdminEnv {
  return {
    DB: db,
    ADMIN_PASSWORD: 'admin-test-password-2026',
    SESSION_SECRET: 'session-secret-test-2026',
    IP_HASH_SALT: 'security-test-salt-2026',
    ...extra,
  };
}

async function getOwnerCookie(env: AdminEnv): Promise<string> {
  const res = await worker.fetch(
    new Request('https://vidnex.space/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vidnex.space',
        'CF-Connecting-IP': '198.51.100.250',
        'User-Agent': BROWSER_UA,
      },
      body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
    }),
    env
  );
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('Set-Cookie') || '';
  return setCookie.split(';')[0];
}

describe('VIDNEX Anti-Spam, Rate Limit, Turnstile, Filtering & Auto-Block Suite', () => {
  beforeEach(() => {
    resetRateLimitBuckets();
    resetD1RateLimitFallback();
    resetSecurityMemoryState();
  });

  it('1. Rate limiting /api/extract: enforces 10 req/min and 100 req/day with 429 + Retry-After', async () => {
    const db = createMemoryD1Database();
    const env = makeEnv(db);

    // 10 requests/min allowed (using unsupported URL after 10th? No, use invalid URL?
    // Wait: rate limit runs before URL whitelist, so 10 requests pass rate limit and hit 400; 11th hits 429!)
    for (let i = 0; i < 10; i++) {
      const r = await worker.fetch(
        new Request('https://vidnex.space/api/extract', {
          headers: {
            'CF-Connecting-IP': '203.0.113.10',
            'User-Agent': BROWSER_UA,
          },
        }),
        env
      );
      assert.equal(r.status, 400);
    }

    const eleventh = await worker.fetch(
      new Request('https://vidnex.space/api/extract', {
        headers: {
          'CF-Connecting-IP': '203.0.113.10',
          'User-Agent': BROWSER_UA,
        },
      }),
      env
    );
    assert.equal(eleventh.status, 429);
    assert.ok(Number(eleventh.headers.get('Retry-After')) >= 1);

    // Daily limit: raise per-min limit to 500 and verify default 100/day ceiling
    await db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .bind('rate_limit_per_min', '500')
      .run();

    for (let i = 0; i < 100; i++) {
      const r = await worker.fetch(
        new Request('https://vidnex.space/api/extract', {
          headers: {
            'CF-Connecting-IP': '203.0.113.11',
            'User-Agent': BROWSER_UA,
          },
        }),
        env
      );
      assert.equal(r.status, 400, `Daily request #${i + 1} should not be rate limited`);
    }

    const dayOver = await worker.fetch(
      new Request('https://vidnex.space/api/extract', {
        headers: {
          'CF-Connecting-IP': '203.0.113.11',
          'User-Agent': BROWSER_UA,
        },
      }),
      env
    );
    assert.equal(dayOver.status, 429);
    assert.ok(Number(dayOver.headers.get('Retry-After')) >= 1);
  });

  it('2. Forms (/api/contact & /api/dmca): enforces 3 req/hour/IP + honeypot silent rejection', async () => {
    const db = createMemoryD1Database();
    const env = makeEnv(db);

    // Honeypot filled => silent 200 OK without storing in form_submissions or consuming quota
    const hpRes = await worker.fetch(
      new Request('https://vidnex.space/api/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.20',
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify({
          name: 'Bot Spammer',
          email: 'bot@spam.example',
          message: 'Buy cheap watches now!',
          website: 'https://spam.example',
        }),
      }),
      env
    );
    assert.equal(hpRes.status, 200);
    const savedAfterHp = await db
      .prepare('SELECT id FROM form_submissions')
      .all<{ id: number }>();
    assert.equal(savedAfterHp.results.length, 0);

    // 3 legitimate form submissions succeed (2 contact + 1 dmca)
    for (let i = 1; i <= 2; i++) {
      const res = await worker.fetch(
        new Request('https://vidnex.space/api/contact', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.20',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({
            name: 'Alice Martin',
            email: 'alice@example.com',
            subject: 'Question',
            message: `Message légitime numéro ${i} pour le support VIDNEX.`,
          }),
        }),
        env
      );
      assert.equal(res.status, 200);
    }

    const dmcaRes = await worker.fetch(
      new Request('https://vidnex.space/api/dmca', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.20',
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify({
          name: 'Rights Holder',
          email: 'legal@creator.example',
          targetUrl: 'https://www.tiktok.com/@creator/video/7106594312292453675',
          message: 'Demande de blocage DMCA formelle pour mon contenu original.',
        }),
      }),
      env
    );
    assert.equal(dmcaRes.status, 200);

    const savedRows = await db
      .prepare('SELECT id, kind, ip_hash FROM form_submissions')
      .all<{ id: number; kind: string; ip_hash: string }>();
    assert.equal(savedRows.results.length, 3);

    // 4th submission within the hour => 429 + Retry-After
    const fourth = await worker.fetch(
      new Request('https://vidnex.space/api/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.20',
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify({
          name: 'Alice Martin',
          email: 'alice@example.com',
          message: 'Quatrième envoi dans la même heure.',
        }),
      }),
      env
    );
    assert.equal(fourth.status, 429);
    assert.ok(Number(fourth.headers.get('Retry-After')) >= 1);
  });

  it('3. Turnstile feature switch (TURNSTILE_ENABLED default "false", re-enables cleanly on "true"): bypasses captcha when off, enforces invisible 45m HMAC cookie & escalations when on', async () => {
    const db = createMemoryD1Database();

    // 3.0 Default (TURNSTILE_ENABLED unset or "false"): even with keys configured, Turnstile stays disabled
    const envDisabledDefault = makeEnv(db, {
      TURNSTILE_SECRET: 'turnstile-test-secret-key',
      TURNSTILE_SITE_KEY: '0x4AAAAAAATestSiteKey',
      TURNSTILE_HOSTNAMES: 'vidnex.space',
    });
    const envDisabledExplicit = makeEnv(db, {
      TURNSTILE_ENABLED: 'false',
      TURNSTILE_SECRET: 'turnstile-test-secret-key',
      TURNSTILE_SITE_KEY: '0x4AAAAAAATestSiteKey',
      TURNSTILE_HOSTNAMES: 'vidnex.space',
    });

    for (const offEnv of [envDisabledDefault, envDisabledExplicit]) {
      const offCfgRes = await worker.fetch(
        new Request('https://vidnex.space/api/public-config'),
        offEnv
      );
      const offCfg: any = await offCfgRes.json();
      assert.equal(offCfg.turnstile_enabled, false);
      assert.equal(offCfg.turnstile_site_key, '');

      const offVerifyRes = await worker.fetch(
        new Request('https://vidnex.space/api/turnstile-verify', {
          headers: { 'CF-Connecting-IP': '203.0.113.29', 'User-Agent': BROWSER_UA },
        }),
        offEnv
      );
      const offVerify: any = await offVerifyRes.json();
      assert.equal(offVerify.enabled, false);
      assert.equal(offVerify.verified, true);
      assert.equal(offVerify.challengeRequired, false);
    }

    // With TURNSTILE_ENABLED off, /api/extract and /api/contact pass without any Turnstile token/cookie
    const origFetchOff = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            code: 0,
            data: {
              title: 'No Captcha Video',
              play: 'https://v16-webapp-prime.tiktok.com/video/tos/no-captcha.mp4',
              cover: 'https://p16-sign.tiktokcdn-us.com/cover.jpg',
              author: { unique_id: 'creator' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch;

      const extractNoCaptchaRes = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453675',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.29',
              'User-Agent': BROWSER_UA,
            },
          }
        ),
        envDisabledDefault
      );
      assert.equal(extractNoCaptchaRes.status, 200);

      const contactNoCaptchaRes = await worker.fetch(
        new Request('https://vidnex.space/api/contact', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.29',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({
            name: 'Alice',
            email: 'alice@example.com',
            subject: 'Question',
            message: 'Message envoyé sans captcha quand TURNSTILE_ENABLED est false.',
          }),
        }),
        envDisabledDefault
      );
      assert.equal(contactNoCaptchaRes.status, 200);
    } finally {
      globalThis.fetch = origFetchOff;
    }

    // Re-enabled by setting TURNSTILE_ENABLED="true"
    const env = makeEnv(db, {
      TURNSTILE_ENABLED: 'true',
      TURNSTILE_SECRET: 'turnstile-test-secret-key',
      TURNSTILE_SITE_KEY: '0x4AAAAAAATestSiteKey',
      TURNSTILE_HOSTNAMES: 'vidnex.space',
    });

    // Public config exposes sitekey + flag, NEVER the secret
    const cfgRes = await worker.fetch(
      new Request('https://vidnex.space/api/public-config'),
      env
    );
    const cfgJson: any = await cfgRes.json();
    assert.equal(cfgJson.turnstile_enabled, true);
    assert.equal(cfgJson.turnstile_site_key, '0x4AAAAAAATestSiteKey');
    assert.equal(JSON.stringify(cfgJson).includes('turnstile-test-secret-key'), false);

    // GET /api/turnstile-verify before cookie => not verified yet, no forced visible challenge
    const initialStatusRes = await worker.fetch(
      new Request('https://vidnex.space/api/turnstile-verify', {
        headers: {
          'CF-Connecting-IP': '203.0.113.30',
          'User-Agent': BROWSER_UA,
        },
      }),
      env
    );
    assert.equal(initialStatusRes.status, 200);
    const initialStatus: any = await initialStatusRes.json();
    assert.equal(initialStatus.enabled, true);
    assert.equal(initialStatus.verified, false);
    assert.equal(initialStatus.challengeRequired, false);
    assert.equal(initialStatus.reason, 'cookie_missing');

    // Missing cookie AND missing token on /api/extract => 403 TURNSTILE_REQUIRED (cookie_missing)
    const missingTokenRes = await worker.fetch(
      new Request(
        'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453675',
        {
          headers: {
            'CF-Connecting-IP': '203.0.113.30',
            'User-Agent': BROWSER_UA,
          },
        }
      ),
      env
    );
    assert.equal(missingTokenRes.status, 403);
    const missingJson: any = await missingTokenRes.json();
    assert.equal(missingJson.error?.code, 'TURNSTILE_REQUIRED');
    assert.equal(missingJson.challengeRequired, true);
    assert.equal(missingJson.reason, 'cookie_missing');

    const origFetch = globalThis.fetch;
    try {
      let siteverifyCalls = 0;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = typeof input === 'string' ? input : input.toString();
        if (u.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
          siteverifyCalls++;
          const params = new URLSearchParams(String(init?.body || ''));
          const tok = params.get('response');
          if (tok === 'valid-invisible-token' || tok === 'valid-burst-token' || tok === 'valid-suspect-token') {
            return new Response(
              JSON.stringify({
                success: true,
                action: 'extract',
                hostname: 'vidnex.space',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('tikwm.com/api')) {
          return new Response(
            JSON.stringify({
              code: 0,
              data: {
                id: '7106594312292453675',
                title: 'Sample TikTok',
                duration: 12,
                cover: 'https://p16-sign-sg.tiktokcdn.com/cover.jpg',
                play: 'https://v16-webapp-prime.tiktok.com/video.mp4',
                hdplay: 'https://v16-webapp-prime.tiktok.com/video-hd.mp4',
                author: { unique_id: 'tiktok', nickname: 'TikTok' },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected upstream fetch: ${u}`);
      }) as typeof fetch;

      // 3a. POST /api/turnstile-verify validates invisible token once & sets 45-min HMAC cookie
      const verifyRes = await worker.fetch(
        new Request('https://vidnex.space/api/turnstile-verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://vidnex.space',
            'CF-Connecting-IP': '203.0.113.40',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({ token: 'valid-invisible-token' }),
        }),
        env
      );
      assert.equal(verifyRes.status, 200);
      const setCookie = verifyRes.headers.get('Set-Cookie') || '';
      assert.ok(setCookie.startsWith(`${TURNSTILE_PASS_COOKIE_NAME}=`));
      assert.ok(setCookie.includes('HttpOnly'));
      assert.ok(setCookie.includes('Secure'));
      assert.ok(setCookie.includes('SameSite=Lax'));
      assert.ok(setCookie.includes('Max-Age=2700'));
      assert.equal(siteverifyCalls, 1);

      const passCookiePair = setCookie.split(';')[0];

      // GET /api/turnstile-verify with cookie => verified: true
      const verifiedStatusRes = await worker.fetch(
        new Request('https://vidnex.space/api/turnstile-verify', {
          headers: {
            'CF-Connecting-IP': '203.0.113.40',
            'User-Agent': BROWSER_UA,
            Cookie: passCookiePair,
          },
        }),
        env
      );
      const verifiedStatus: any = await verifiedStatusRes.json();
      assert.equal(verifiedStatus.verified, true);
      assert.equal(verifiedStatus.challengeRequired, false);

      // 3b. 5 extractions in 1 min succeed with ONLY the signed cookie (zero extra siteverify calls)
      for (let i = 1; i <= 5; i++) {
        const res = await worker.fetch(
          new Request(
            `https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/710659431229245367${i}`,
            {
              headers: {
                'CF-Connecting-IP': '203.0.113.40',
                'User-Agent': BROWSER_UA,
                Cookie: passCookiePair,
              },
            }
          ),
          env
        );
        assert.equal(res.status, 200, `Extraction #${i} with valid cookie should succeed`);
      }
      assert.equal(siteverifyCalls, 1, 'Cookie pass should avoid extra Turnstile verifications');

      // 3c. 6th extraction in 1 min (> 5/min) with cookie alone => 403 TURNSTILE_REQUIRED (rate_burst)
      const sixthNoToken = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453676',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.40',
              'User-Agent': BROWSER_UA,
              Cookie: passCookiePair,
            },
          }
        ),
        env
      );
      assert.equal(sixthNoToken.status, 403);
      const sixthJson: any = await sixthNoToken.json();
      assert.equal(sixthJson.error?.code, 'TURNSTILE_REQUIRED');
      assert.equal(sixthJson.challengeRequired, true);
      assert.equal(sixthJson.reason, 'rate_burst');

      // With fresh Turnstile token during burst => succeeds & refreshes Set-Cookie with private, no-store
      const seventhWithToken = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453677',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.40',
              'User-Agent': BROWSER_UA,
              Cookie: passCookiePair,
              'X-Turnstile-Token': 'valid-burst-token',
            },
          }
        ),
        env
      );
      assert.equal(seventhWithToken.status, 200);
      assert.ok((seventhWithToken.headers.get('Set-Cookie') || '').includes('Max-Age=2700'));
      assert.equal(seventhWithToken.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(siteverifyCalls, 2);

      // 3d. Cookie bound to IP: replaying cookie from a different IP => 403 TURNSTILE_REQUIRED
      const wrongIpRes = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453678',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.41',
              'User-Agent': BROWSER_UA,
              Cookie: passCookiePair,
            },
          }
        ),
        env
      );
      assert.equal(wrongIpRes.status, 403);

      // 3e. Expired (> 45 min) and tampered cookies rejected
      const nowMs = Date.now();
      const ipHash42 = await hashIpAddress('203.0.113.42', env.IP_HASH_SALT);
      const signedVal42 = await createTurnstilePassCookieValue(env, ipHash42, nowMs);
      assert.ok(signedVal42);
      const reqWithCookie42 = new Request('https://vidnex.space/api/extract', {
        headers: { Cookie: `${TURNSTILE_PASS_COOKIE_NAME}=${signedVal42}` },
      });
      const validCheck42 = await verifyTurnstilePassCookie(reqWithCookie42, env, ipHash42, nowMs + 1000);
      assert.equal(validCheck42.valid, true);
      const expiredCheck42 = await verifyTurnstilePassCookie(
        reqWithCookie42,
        env,
        ipHash42,
        nowMs + TURNSTILE_PASS_TTL_MS + 1000
      );
      assert.equal(expiredCheck42.valid, false);
      assert.equal(expiredCheck42.reason, 'expired');
      const tamperedReq = new Request('https://vidnex.space/api/extract', {
        headers: { Cookie: `${TURNSTILE_PASS_COOKIE_NAME}=${signedVal42.slice(0, -4)}dead` },
      });
      const tamperedCheck = await verifyTurnstilePassCookie(tamperedReq, env, ipHash42, nowMs + 1000);
      assert.equal(tamperedCheck.valid, false);

      // 3f. IP in suspect_ips table => cookie alone rejected (suspect_ip), fresh token accepted
      const suspectIp = '203.0.113.45';
      const suspectIpHash = await hashIpAddress(suspectIp, env.IP_HASH_SALT);
      const suspectCookieVal = await createTurnstilePassCookieValue(env, suspectIpHash);
      await markIpSuspect(env, suspectIpHash, 'manual_suspect_test');

      const suspectStatusRes = await worker.fetch(
        new Request('https://vidnex.space/api/turnstile-verify', {
          headers: {
            'CF-Connecting-IP': suspectIp,
            'User-Agent': BROWSER_UA,
            Cookie: `${TURNSTILE_PASS_COOKIE_NAME}=${suspectCookieVal}`,
          },
        }),
        env
      );
      const suspectStatus: any = await suspectStatusRes.json();
      assert.equal(suspectStatus.challengeRequired, true);
      assert.equal(suspectStatus.reason, 'suspect_ip');

      const suspectExtractNoToken = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453679',
          {
            headers: {
              'CF-Connecting-IP': suspectIp,
              'User-Agent': BROWSER_UA,
              Cookie: `${TURNSTILE_PASS_COOKIE_NAME}=${suspectCookieVal}`,
            },
          }
        ),
        env
      );
      assert.equal(suspectExtractNoToken.status, 403);
      const suspectErrJson: any = await suspectExtractNoToken.json();
      assert.equal(suspectErrJson.error?.code, 'TURNSTILE_REQUIRED');
      assert.equal(suspectErrJson.reason, 'suspect_ip');

      const suspectExtractWithToken = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453679',
          {
            headers: {
              'CF-Connecting-IP': suspectIp,
              'User-Agent': BROWSER_UA,
              Cookie: `${TURNSTILE_PASS_COOKIE_NAME}=${suspectCookieVal}`,
              'X-Turnstile-Token': 'valid-suspect-token',
            },
          }
        ),
        env
      );
      assert.equal(suspectExtractWithToken.status, 200);

      // 3g. Invalid token rejected on /api/contact
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = typeof input === 'string' ? input : input.toString();
        if (u.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
          return new Response(
            JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected upstream fetch: ${u}`);
      }) as typeof fetch;

      const invalidContactRes = await worker.fetch(
        new Request('https://vidnex.space/api/contact', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.31',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({
            name: 'Bob',
            email: 'bob@example.com',
            message: 'Test Turnstile token invalid.',
            'cf-turnstile-response': 'bad-token',
          }),
        }),
        env
      );
      assert.equal(invalidContactRes.status, 403);

      // Network failure on siteverify => fail closed (403)
      globalThis.fetch = (async () => {
        throw new Error('siteverify unreachable');
      }) as typeof fetch;

      const netFailRes = await worker.fetch(
        new Request('https://vidnex.space/api/dmca', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.32',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({
            name: 'Bob',
            email: 'bob@example.com',
            targetUrl: 'https://www.instagram.com/reel/C8x9kLmN2pQ/',
            message: 'Test Turnstile fail closed.',
            'cf-turnstile-response': 'some-token',
          }),
        }),
        env
      );
      assert.equal(netFailRes.status, 403);

      // Valid token => siteverify returns success + matching action + hostname
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = typeof input === 'string' ? input : input.toString();
        if (u.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
          const params = new URLSearchParams(String(init?.body || ''));
          assert.equal(params.get('secret'), 'turnstile-test-secret-key');
          assert.equal(params.get('response'), 'valid-turnstile-token');
          return new Response(
            JSON.stringify({
              success: true,
              action: 'contact',
              hostname: 'vidnex.space',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected fetch: ${u}`);
      }) as typeof fetch;

      const validContactRes = await worker.fetch(
        new Request('https://vidnex.space/api/contact', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.33',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({
            name: 'Valid User',
            email: 'valid@example.com',
            message: 'Valid Turnstile token test submission.',
            'cf-turnstile-response': 'valid-turnstile-token',
          }),
        }),
        env
      );
      assert.equal(validContactRes.status, 200);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('4. Request filtering: domain whitelist (400), URL max length (400), missing/bot UA (403), concurrency lock (429), and extraction timeout (504)', async () => {
    const db = createMemoryD1Database();
    const env = makeEnv(db, { EXTRACT_TIMEOUT_MS: '80' });

    // Missing User-Agent => 403
    const noUaRes = await worker.fetch(
      new Request(
        'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453675',
        { headers: { 'CF-Connecting-IP': '203.0.113.40' } }
      ),
      env
    );
    assert.equal(noUaRes.status, 403);

    // Known bot User-Agent => 403
    for (const botUa of ['curl/8.4.0', 'python-requests/2.31.0', 'Googlebot/2.1']) {
      const botRes = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453675',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.41',
              'User-Agent': botUa,
            },
          }
        ),
        env
      );
      assert.equal(botRes.status, 403, `Bot UA ${botUa} should be rejected`);
    }

    // Unsupported domain => 400
    for (const badUrl of [
      'https://youtube.com/watch?v=dQw4w9WgXcQ',
      'https://evil.example.com/tiktok.com/@a/video/1',
      'http://127.0.0.1/admin',
      'javascript:alert(1)',
    ]) {
      const badRes = await worker.fetch(
        new Request(
          `https://vidnex.space/api/extract?url=${encodeURIComponent(badUrl)}`,
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.42',
              'User-Agent': BROWSER_UA,
            },
          }
        ),
        env
      );
      assert.equal(badRes.status, 400, `URL ${badUrl} should return 400`);
    }

    // Overly long URL (> 2048 chars) => 400
    const longUrl = `https://www.tiktok.com/@user/video/7106594312292453675?pad=${'a'.repeat(MAX_EXTRACT_URL_LENGTH)}`;
    const longRes = await worker.fetch(
      new Request(
        `https://vidnex.space/api/extract?url=${encodeURIComponent(longUrl)}`,
        {
          headers: {
            'CF-Connecting-IP': '203.0.113.43',
            'User-Agent': BROWSER_UA,
          },
        }
      ),
      env
    );
    assert.equal(longRes.status, 400);

    // Concurrency lock (1 extraction at a time per IP) + max timeout (504)
    const origFetch = globalThis.fetch;
    let releaseSlowFetch!: () => void;
    try {
      globalThis.fetch = (() =>
        new Promise<Response>((resolve) => {
          releaseSlowFetch = () =>
            resolve(new Response('<html></html>', { status: 404 }));
        })) as typeof fetch;

      const firstInFlight = worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453675',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.44',
              'User-Agent': BROWSER_UA,
            },
          }
        ),
        env
      );

      // Give event loop a tick to enter extraction lock
      await new Promise((r) => setTimeout(r, 15));

      const concurrentRes = await worker.fetch(
        new Request(
          'https://vidnex.space/api/extract?url=https://www.tiktok.com/@tiktok/video/7106594312292453675',
          {
            headers: {
              'CF-Connecting-IP': '203.0.113.44',
              'User-Agent': BROWSER_UA,
            },
          }
        ),
        env
      );
      assert.equal(concurrentRes.status, 429);
      assert.ok(Number(concurrentRes.headers.get('Retry-After')) >= 1);

      const timedOutRes = await firstInFlight;
      assert.equal(timedOutRes.status, 504);
      const timedOutJson: any = await timedOutRes.json();
      assert.equal(timedOutJson.error?.code, 'TIMEOUT');
    } finally {
      if (releaseSlowFetch) releaseSlowFetch();
      globalThis.fetch = origFetch;
    }
  });

  it('5. Auto-block (3 limit exceedances in 1h -> 24h in blocked_ips), middleware first check, and Admin Controls unblock + rejected counter', async () => {
    const db = createMemoryD1Database();
    const env = makeEnv(db);
    const ownerCookie = await getOwnerCookie(env);

    // Lower per-min limit to 1 for quick deterministic testing
    await worker.fetch(
      new Request('https://vidnex.space/api/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://vidnex.space',
          Cookie: ownerCookie,
          'CF-Connecting-IP': '198.51.100.250',
        },
        body: JSON.stringify({ rate_limit_per_min: 1 }),
      }),
      env
    );

    const attackerIp = '203.0.113.99';
    // 1st request passes rate limit (returns 400 missing URL)
    const r0 = await worker.fetch(
      new Request('https://vidnex.space/api/extract', {
        headers: { 'CF-Connecting-IP': attackerIp, 'User-Agent': BROWSER_UA },
      }),
      env
    );
    assert.equal(r0.status, 400);

    // Exceed limit 3 times -> 429 each time, and 3rd exceedance writes to blocked_ips for 24h
    for (let v = 1; v <= 3; v++) {
      const r = await worker.fetch(
        new Request('https://vidnex.space/api/extract', {
          headers: { 'CF-Connecting-IP': attackerIp, 'User-Agent': BROWSER_UA },
        }),
        env
      );
      assert.equal(r.status, 429, `Violation #${v} should return 429`);
    }

    // Subsequent request on ANY route (even /api/health or /) is blocked FIRST in middleware (403 IP_BLOCKED)
    const blockedHealth = await worker.fetch(
      new Request('https://vidnex.space/api/health', {
        headers: { 'CF-Connecting-IP': attackerIp, 'User-Agent': BROWSER_UA },
      }),
      env
    );
    assert.equal(blockedHealth.status, 403);
    const blockedJson: any = await blockedHealth.json();
    assert.equal(blockedJson.error?.code, 'IP_BLOCKED');

    // Admin Contrôles GET /api/admin/blocked-ips lists blocked IP + rejectedToday > 0
    const adminListRes = await worker.fetch(
      new Request('https://vidnex.space/api/admin/blocked-ips', {
        headers: {
          Cookie: ownerCookie,
          'CF-Connecting-IP': '198.51.100.250',
        },
      }),
      env
    );
    assert.equal(adminListRes.status, 200);
    const adminListJson: any = await adminListRes.json();
    assert.equal(adminListJson.ok, true);
    assert.equal(adminListJson.items.length, 1);
    assert.ok(adminListJson.rejectedToday >= 4);
    const blockedIpHash = adminListJson.items[0].ip_hash;

    // Admin unblocks IP via DELETE /api/admin/blocked-ips
    const unblockRes = await worker.fetch(
      new Request('https://vidnex.space/api/admin/blocked-ips', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://vidnex.space',
          Cookie: ownerCookie,
          'CF-Connecting-IP': '198.51.100.250',
        },
        body: JSON.stringify({ ip_hash: blockedIpHash }),
      }),
      env
    );
    assert.equal(unblockRes.status, 200);
    const unblockJson: any = await unblockRes.json();
    assert.equal(unblockJson.items.length, 0);

    // Immediately after unblock, IP can reach /api/health again
    const afterUnblock = await worker.fetch(
      new Request('https://vidnex.space/api/health', {
        headers: { 'CF-Connecting-IP': attackerIp, 'User-Agent': BROWSER_UA },
      }),
      env
    );
    assert.equal(afterUnblock.status, 200);
  });

  it('6. Security Audit: HMAC download tokens (10m expiry, no ?ck=, server-side cookie), TransformStream byte cutoff without Content-Length, strict CORS on /api/*, AdSlot sandbox, and _headers HSTS/X-Frame-Options', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const {
      buildSignedDownloadUrl,
      DOWNLOAD_TOKEN_TTL_MS,
      resetDownloadTokenMemoryStore,
      verifySignedDownloadRequest,
    } = await import('../functions/_lib/downloadToken.ts');
    const { createByteLimitTransformStream } = await import(
      '../functions/api/download.ts'
    );

    resetDownloadTokenMemoryStore();
    const db = createMemoryD1Database();
    const env = {
      DB: db,
      SESSION_SECRET: 'audit-hmac-secret-2026',
      IP_HASH_SALT: 'audit-salt-2026',
    };

    // 6A. AdSlot.tsx keeps sandbox restricting top-navigation/modals/forms while allowing Adsterra banner storage/origin
    const adSlotSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/AdSlot.tsx'),
      'utf8'
    );
    assert.ok(
      adSlotSrc.includes(
        'sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"'
      ),
      'AdSlot srcDoc iframe must set exact sandbox attribute with allow-same-origin for Adsterra banners'
    );
    assert.ok(
      !adSlotSrc.includes('allow-top-navigation'),
      'AdSlot srcDoc iframe must NOT allow top-level navigation hijack'
    );

    // 6B. public/_headers includes HSTS + X-Frame-Options: DENY and no CSP
    const headersFile = fs.readFileSync(
      path.join(process.cwd(), 'public/_headers'),
      'utf8'
    );
    assert.match(headersFile, /Strict-Transport-Security:\s*max-age=31536000/i);
    assert.match(headersFile, /X-Frame-Options:\s*DENY/i);
    assert.ok(
      !/Content-Security-Policy:/i.test(headersFile),
      'No CSP should be added to public/_headers yet'
    );

    // 6C. /api/download HMAC verification: rejects missing, tampered url/filename, and expired (>10m)
    const targetUrl = 'https://v16-webapp-prime.tiktok.com/video/tos/audit.mp4';
    const unsignedRes = await worker.fetch(
      new Request(
        `https://vidnex.space/api/download?url=${encodeURIComponent(
          targetUrl
        )}&filename=audit.mp4`,
        { headers: { 'CF-Connecting-IP': '198.51.100.81' } }
      ),
      env
    );
    assert.equal(unsignedRes.status, 403);
    const unsignedJson: any = await unsignedRes.json();
    assert.equal(unsignedJson.errorCode, 'DOWNLOAD_TOKEN_INVALID');

    const nowMs = Date.now();
    const signedPath = await buildSignedDownloadUrl(
      {
        url: targetUrl,
        filename: 'audit.mp4',
        cookie: 'tt_chain_token=secret-server-cookie-value',
        nowMs,
      },
      env
    );
    assert.ok(!signedPath.includes('ck='), 'Signed URL must never contain ?ck=');
    assert.ok(
      !signedPath.includes('secret-server-cookie-value'),
      'Cookie value must never appear in URL'
    );
    assert.ok(signedPath.includes('token=dl1.'), 'Signed URL must include HMAC token');

    // Tampered filename -> 403
    const tamperedFilenameUrl = new URL(`https://vidnex.space${signedPath}`);
    tamperedFilenameUrl.searchParams.set('filename', 'evil.exe');
    const tamperedFilenameRes = await worker.fetch(
      new Request(tamperedFilenameUrl.toString(), {
        headers: { 'CF-Connecting-IP': '198.51.100.81' },
      }),
      env
    );
    assert.equal(tamperedFilenameRes.status, 403);

    // Tampered url -> 403
    const tamperedUrl = new URL(`https://vidnex.space${signedPath}`);
    tamperedUrl.searchParams.set(
      'url',
      'https://v16-webapp-prime.tiktok.com/video/tos/other.mp4'
    );
    const tamperedUrlRes = await worker.fetch(
      new Request(tamperedUrl.toString(), {
        headers: { 'CF-Connecting-IP': '198.51.100.81' },
      }),
      env
    );
    assert.equal(tamperedUrlRes.status, 403);

    // Expired token (> 10 min) -> 403 DOWNLOAD_TOKEN_EXPIRED
    const expiredPath = await buildSignedDownloadUrl(
      {
        url: targetUrl,
        filename: 'audit.mp4',
        nowMs: nowMs - DOWNLOAD_TOKEN_TTL_MS - 1000,
      },
      env
    );
    const expiredCheck = await verifySignedDownloadRequest(
      new URL(`https://vidnex.space${expiredPath}`),
      env,
      nowMs
    );
    assert.equal(expiredCheck.valid, false);
    assert.equal(expiredCheck.reason, 'expired');

    const expiredRes = await worker.fetch(
      new Request(`https://vidnex.space${expiredPath}`, {
        headers: { 'CF-Connecting-IP': '198.51.100.81' },
      }),
      env
    );
    assert.equal(expiredRes.status, 403);
    const expiredJson: any = await expiredRes.json();
    assert.equal(expiredJson.errorCode, 'DOWNLOAD_TOKEN_EXPIRED');

    // Server-side cookie lookup works across isolates (clear memory cache -> reads from D1) and ignores forged ?ck=
    resetDownloadTokenMemoryStore();
    const origFetch = globalThis.fetch;
    let capturedCookie = '';
    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const reqHeaders = new Headers(init?.headers);
        capturedCookie = reqHeaders.get('Cookie') || '';
        return new Response(new Uint8Array([0, 1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      }) as typeof fetch;

      const withForgedCk = `${signedPath}&ck=${encodeURIComponent(
        btoa('forged=attacker_cookie')
      )}`;
      const validDlRes = await worker.fetch(
        new Request(`https://vidnex.space${withForgedCk}`, {
          headers: { 'CF-Connecting-IP': '198.51.100.82' },
        }),
        env
      );
      assert.equal(validDlRes.status, 200);
      assert.equal(capturedCookie, 'tt_chain_token=secret-server-cookie-value');
      await validDlRes.arrayBuffer();

      // 6D. TransformStream cuts off stream exceeding limit even WITHOUT Content-Length
      const chunkedStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(600));
          controller.enqueue(new Uint8Array(600)); // total 1200 > 1024 cap
          controller.close();
        },
      });
      globalThis.fetch = (async () =>
        new Response(chunkedStream, {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' }, // NO Content-Length header!
        })) as typeof fetch;

      const cappedPath = await buildSignedDownloadUrl(
        {
          url: 'https://v16-webapp-prime.tiktok.com/video/tos/huge-no-length.mp4',
          filename: 'huge.mp4',
        },
        env
      );
      const cappedRes = await worker.fetch(
        new Request(`https://vidnex.space${cappedPath}`, {
          headers: { 'CF-Connecting-IP': '198.51.100.83' },
        }),
        { ...env, DOWNLOAD_MAX_BYTES_OVERRIDE: 1024 }
      );
      assert.equal(cappedRes.status, 200);
      await assert.rejects(
        () => cappedRes.arrayBuffer(),
        /MAX_STREAM_BYTES_EXCEEDED/
      );

      // Direct unit check on createByteLimitTransformStream
      const smallStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(50));
          controller.enqueue(new Uint8Array(50));
          controller.close();
        },
      });
      const okBytes = await new Response(
        smallStream.pipeThrough(createByteLimitTransformStream(100))
      ).arrayBuffer();
      assert.equal(okBytes.byteLength, 100);
    } finally {
      globalThis.fetch = origFetch;
    }

    // 6E. Strict CORS on /api/*: https://vidnex.space + https://www.vidnex.space, NEVER '*' or attacker origin
    const corsEndpoints = [
      { path: '/api/health', method: 'GET' },
      { path: '/api/public-config', method: 'GET' },
      { path: '/api/extract', method: 'OPTIONS' },
      { path: '/api/download', method: 'OPTIONS' },
      { path: '/api/stories', method: 'OPTIONS' },
      { path: '/api/visit', method: 'OPTIONS' },
      { path: '/api/contact', method: 'OPTIONS' },
      { path: '/api/dmca', method: 'OPTIONS' },
    ];

    for (const ep of corsEndpoints) {
      const apexRes = await worker.fetch(
        new Request(`https://vidnex.space${ep.path}`, {
          method: ep.method,
          headers: {
            Origin: 'https://vidnex.space',
            'User-Agent': BROWSER_UA,
          },
        }),
        env
      );
      assert.equal(
        apexRes.headers.get('Access-Control-Allow-Origin'),
        'https://vidnex.space',
        `${ep.method} ${ep.path} must return https://vidnex.space for apex Origin`
      );

      const wwwRes = await worker.fetch(
        new Request(`https://vidnex.space${ep.path}`, {
          method: ep.method,
          headers: {
            Origin: 'https://www.vidnex.space',
            'User-Agent': BROWSER_UA,
          },
        }),
        env
      );
      assert.equal(
        wwwRes.headers.get('Access-Control-Allow-Origin'),
        'https://www.vidnex.space',
        `${ep.method} ${ep.path} must allow https://www.vidnex.space Origin`
      );

      const evilRes = await worker.fetch(
        new Request(`https://vidnex.space${ep.path}`, {
          method: ep.method,
          headers: {
            Origin: 'https://evil.attacker.example',
            'User-Agent': BROWSER_UA,
          },
        }),
        env
      );
      const evilAcao = evilRes.headers.get('Access-Control-Allow-Origin');
      assert.notEqual(evilAcao, '*', `${ep.method} ${ep.path} must never emit wildcard CORS`);
      assert.notEqual(
        evilAcao,
        'https://evil.attacker.example',
        `${ep.method} ${ep.path} must never reflect untrusted Origin`
      );
      assert.equal(evilAcao, 'https://vidnex.space');
    }
  });
});
