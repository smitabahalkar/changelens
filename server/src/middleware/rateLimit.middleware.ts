import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit'

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000
export const DEFAULT_GITHUB_RATE_LIMIT_MAX = 60
export const DEFAULT_IMPACT_RATE_LIMIT_MAX = 10

export interface RateLimitConfig {
  windowMs: number
  max: number
  errorCode: string
  message: string
}

export function parsePositiveInt(
  rawValue: string | undefined,
  fallback: number,
): number {
  if (!rawValue) return fallback
  const parsed = Number.parseInt(rawValue.trim(), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * Parses TRUST_PROXY safely without ever enabling Express's permissive boolean
 * `true` mode (which trusts arbitrary client-supplied X-Forwarded-For headers).
 * - Unset / "false" / "0" -> false (local direct connections)
 * - Positive integer (e.g. "1" for a single reverse proxy like Render/Railway/Fly) -> number
 * - Named Express preset or subnet list (e.g. "loopback", "10.0.0.0/8") -> string
 */
export function resolveTrustProxySetting(
  rawValue: string | undefined = process.env.TRUST_PROXY,
): boolean | number | string {
  const trimmed = rawValue?.trim()
  if (!trimmed) return false

  const lower = trimmed.toLowerCase()
  if (lower === 'false' || lower === '0' || lower === 'off') {
    return false
  }
  if (lower === 'true') {
    // Never blindly trust arbitrary X-Forwarded-For chains; cap at 1 proxy hop.
    return 1
  }

  if (/^\d+$/.test(trimmed)) {
    const hops = Number.parseInt(trimmed, 10)
    return hops > 0 ? hops : false
  }

  return trimmed
}

export function createRateLimiter(
  config: RateLimitConfig,
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: config.windowMs,
    limit: config.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: config.errorCode,
        message: config.message,
      })
    },
  })
}

export function createGitHubReadRateLimiter(
  overrides?: Partial<Pick<RateLimitConfig, 'windowMs' | 'max'>>,
  env: NodeJS.ProcessEnv = process.env,
): RateLimitRequestHandler {
  const windowMs =
    overrides?.windowMs ??
    parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS)
  const max =
    overrides?.max ??
    parsePositiveInt(env.RATE_LIMIT_GITHUB_MAX, DEFAULT_GITHUB_RATE_LIMIT_MAX)

  return createRateLimiter({
    windowMs,
    max,
    errorCode: 'RATE_LIMIT_EXCEEDED',
    message:
      'Too many GitHub API requests from this client. Please wait a few minutes and try again.',
  })
}

export function createImpactAnalysisRateLimiter(
  overrides?: Partial<Pick<RateLimitConfig, 'windowMs' | 'max'>>,
  env: NodeJS.ProcessEnv = process.env,
): RateLimitRequestHandler {
  const windowMs =
    overrides?.windowMs ??
    parsePositiveInt(
      env.RATE_LIMIT_IMPACT_WINDOW_MS,
      DEFAULT_RATE_LIMIT_WINDOW_MS,
    )
  const max =
    overrides?.max ??
    parsePositiveInt(env.RATE_LIMIT_IMPACT_MAX, DEFAULT_IMPACT_RATE_LIMIT_MAX)

  return createRateLimiter({
    windowMs,
    max,
    errorCode: 'IMPACT_RATE_LIMIT_EXCEEDED',
    message:
      'Too many pull request impact analyses requested. Please wait a few minutes before running another analysis.',
  })
}
