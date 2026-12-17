/**
 * Probe Logger
 * Records scanner/probe requests (e.g. /wp-json/batch/v1, /.env, /firebase-key.json)
 * with the real client IP so the origin of the traffic can be identified.
 */

import type { NextRequest } from 'next/server';

/**
 * Paths that only automated scanners ask for. Matched case-insensitively
 * against the pathname; a single hit is enough to log the request.
 */
const PROBE_PATTERNS: RegExp[] = [
  /^\/\.env/i,
  /^\/\.git/i,
  /^\/\.aws/i,
  /^\/\.ssh/i,
  /^\/\.vscode/i,
  /firebase[-_]?(admin(sdk)?|key|config|service[-_]?account)/i,
  /service[-_]?account.*\.json$/i,
  /credentials?\.(json|ya?ml|txt)$/i,
  /^\/(config|secrets?|backup|dump|db|database)\.(json|ya?ml|sql|zip|tar|gz)$/i,
  // WordPress: core files, REST API (incl. the batch/v1 brute-force amplifier)
  /^\/(wp|wordpress|blog|cms|site|shop|test|news|web)?\/?(wp-admin|wp-login|wp-content|wp-includes|wp-json|xmlrpc\.php)/i,
  /\/wp-json\//i,
  /\/wp\/v2\//i,
  /[?&]rest_route=/i,
  /^\/(wordpress|wp)(\/|$)/i,
  /^\/(phpmyadmin|phpinfo\.php|pma|adminer)/i,
  /^\/(actuator|telescope|debug|server-status|solr|jenkins|_ignition)\b/i,
  /^\/(vendor|storage)\/.*\.(php|log)$/i,
  /\.(bak|old|swp|sql|pem|key|p12|pfx)$/i,
  // ZKTeco / attendance-terminal polling endpoints
  /^\/(iclock|cgi-bin\/Count)/i,
];

export function isProbeRequest(pathname: string, search = ''): boolean {
  const target = `${pathname}${search}`;
  return PROBE_PATTERNS.some((pattern) => pattern.test(target));
}

function isPrivateAddress(ip: string): boolean {
  const addr = ip.trim().replace(/^\[|\]$/g, '');
  return (
    addr === '::1' ||
    addr.startsWith('127.') ||
    addr.startsWith('10.') ||
    addr.startsWith('192.168.') ||
    addr.startsWith('169.254.') ||
    addr.startsWith('fc') ||
    addr.startsWith('fd') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(addr)
  );
}

export interface ClientIpResult {
  ip: string;
  via: 'cloudflare' | 'proxy' | 'forwarded-for' | 'direct';
  /** True only when the value came from a header a trusted edge sets itself. */
  trusted: boolean;
  /** Left-hand X-Forwarded-For entries that were discarded as client-supplied. */
  spoofedPrefix: string | null;
}

/**
 * Resolves the true client IP.
 *
 * X-Forwarded-For is append-only and attacker-controlled at the LEFT: a client
 * can send "X-Forwarded-For: 127.0.0.1" and every proxy will append after it.
 * Scanners do exactly this to look internal and slip past IP allowlists, so the
 * left-most entry is never trusted here. We read the chain right-to-left and
 * take the first public address instead.
 *
 * CF-Connecting-IP is set by Cloudflare and cannot be overridden by the client
 * -- but only while the origin is unreachable except through Cloudflare. If the
 * origin's port is exposed directly, anyone can forge this header.
 */
export function resolveClientIp(request: NextRequest): ClientIpResult {
  const forwardedFor = request.headers.get('x-forwarded-for');
  const hops = forwardedFor
    ? forwardedFor.split(',').map((entry) => entry.trim()).filter(Boolean)
    : [];

  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) {
    const cfIndex = hops.indexOf(cfIp);
    return {
      ip: cfIp,
      via: 'cloudflare',
      trusted: true,
      spoofedPrefix: cfIndex > 0 ? hops.slice(0, cfIndex).join(', ') : null,
    };
  }

  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return { ip: realIp, via: 'proxy', trusted: true, spoofedPrefix: null };
  }

  // Walk right-to-left past our own proxy hops; first public address wins.
  for (let i = hops.length - 1; i >= 0; i -= 1) {
    if (!isPrivateAddress(hops[i])) {
      return {
        ip: hops[i],
        via: 'forwarded-for',
        trusted: false,
        spoofedPrefix: i > 0 ? hops.slice(0, i).join(', ') : null,
      };
    }
  }

  return { ip: 'unknown', via: 'direct', trusted: false, spoofedPrefix: null };
}

/**
 * Collapses repeat probes so a single scanner run does not flood the console.
 * One line per IP per window, then a count of what was suppressed.
 */
const LOG_WINDOW_MS = 60_000;
const recentProbes = new Map<string, { count: number; firstLoggedAt: number }>();

export function logProbeRequest(request: NextRequest): void {
  const { pathname, search } = request.nextUrl;
  const client = resolveClientIp(request);
  const now = Date.now();

  const existing = recentProbes.get(client.ip);
  if (existing && now - existing.firstLoggedAt < LOG_WINDOW_MS) {
    existing.count += 1;
    return;
  }

  const suppressed = existing ? existing.count : 0;
  recentProbes.set(client.ip, { count: 0, firstLoggedAt: now });

  // Keep the map from growing without bound on long-running processes.
  if (recentProbes.size > 500) {
    recentProbes.forEach((entry, ip) => {
      if (now - entry.firstLoggedAt > LOG_WINDOW_MS) {
        recentProbes.delete(ip);
      }
    });
  }

  console.warn(
    '[PROBE]',
    JSON.stringify({
      time: new Date(now).toISOString(),
      path: `${pathname}${search}`,
      method: request.method,
      ip: client.ip,
      via: client.via,
      trusted: client.trusted,
      spoofedPrefix: client.spoofedPrefix,
      country: request.headers.get('cf-ipcountry') ?? null,
      host: request.headers.get('host') ?? null,
      userAgent: request.headers.get('user-agent') ?? null,
      ...(suppressed > 0 ? { suppressedSinceLastLog: suppressed } : {}),
    })
  );
}
