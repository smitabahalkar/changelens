import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import type { Request, Response } from 'express'
import {
  createGitHubReadRateLimiter,
  createImpactAnalysisRateLimiter,
  resolveTrustProxySetting,
} from '../src/middleware/rateLimit.middleware.js'
import { getSafeAppSettings } from '../src/routes/settings.routes.js'
import {
  GitHubServiceError,
  loadPrivateKey,
  normalizePrivateKey,
  readGitHubConfig,
} from '../src/services/github.service.js'

function createMockRequest(ip = '203.0.113.10'): Request {
  return {
    ip,
    headers: {},
    socket: { remoteAddress: ip },
    app: {
      get: (key: string) => (key === 'trust proxy' ? false : undefined),
    },
  } as unknown as Request
}

function createMockResponse() {
  let statusCode = 200
  let jsonBody: unknown = null
  const headers = new Map<string, string | number | readonly string[]>()

  const res = {
    headersSent: false,
    setHeader(name: string, value: string | number | readonly string[]) {
      headers.set(name.toLowerCase(), value)
      return res
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase())
    },
    status(code: number) {
      statusCode = code
      return res
    },
    json(payload: unknown) {
      jsonBody = payload
      res.headersSent = true
      return res
    },
  } as unknown as Response

  return {
    res,
    getStatus: () => statusCode,
    getJson: () => jsonBody,
  }
}

async function runMiddleware(
  middleware: (
    req: Request,
    res: Response,
    next: (err?: unknown) => void,
  ) => void | Promise<void>,
  req: Request,
  res: Response,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (passed: boolean) => {
      if (!settled) {
        settled = true
        resolve(passed)
      }
    }

    const originalJson = res.json.bind(res)
    res.json = ((payload: unknown) => {
      const result = originalJson(payload)
      done(false)
      return result
    }) as Response['json']

    Promise.resolve(
      middleware(req, res, (err?: unknown) => {
        if (err) {
          settled = true
          reject(err)
          return
        }
        done(true)
      }),
    ).catch((err) => {
      if (!settled) {
        settled = true
        reject(err)
      }
    })
  })
}

test('normalizePrivateKey converts escaped \\n and \\r\\n into real newlines', () => {
  const escaped =
    '-----BEGIN RSA PRIVATE KEY-----\\nLINE1\\r\\nLINE2\\n-----END RSA PRIVATE KEY-----'
  const normalized = normalizePrivateKey(escaped)
  assert.equal(
    normalized,
    '-----BEGIN RSA PRIVATE KEY-----\nLINE1\nLINE2\n-----END RSA PRIVATE KEY-----',
  )
})

test('readGitHubConfig prefers GITHUB_PRIVATE_KEY over GITHUB_PRIVATE_KEY_PATH', async () => {
  const config = readGitHubConfig({
    GITHUB_APP_ID: '123456',
    GITHUB_PRIVATE_KEY:
      '-----BEGIN RSA PRIVATE KEY-----\\nENV_KEY_DATA\\n-----END RSA PRIVATE KEY-----',
    GITHUB_PRIVATE_KEY_PATH: './keys/nonexistent.pem',
  })

  assert.equal(config.appId, '123456')
  assert.equal(config.privateKeyPath, undefined)

  const loaded = await loadPrivateKey(config)
  assert.equal(
    loaded,
    '-----BEGIN RSA PRIVATE KEY-----\nENV_KEY_DATA\n-----END RSA PRIVATE KEY-----',
  )
})

test('readGitHubConfig and loadPrivateKey preserve GITHUB_PRIVATE_KEY_PATH file support', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'changelens-key-test-'))
  const keyFilePath = path.join(tempDir, 'test-key.pem')
  const samplePem =
    '-----BEGIN RSA PRIVATE KEY-----\nFILE_KEY_DATA\n-----END RSA PRIVATE KEY-----\n'

  try {
    await writeFile(keyFilePath, samplePem, 'utf8')
    const config = readGitHubConfig({
      GITHUB_APP_ID: '987654',
      GITHUB_PRIVATE_KEY_PATH: keyFilePath,
    })

    assert.equal(config.appId, '987654')
    assert.equal(config.privateKey, undefined)
    assert.equal(config.privateKeyPath, keyFilePath)

    const loaded = await loadPrivateKey(config)
    assert.equal(loaded, samplePem)
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
})

test('readGitHubConfig throws GITHUB_CONFIG_MISSING when key config is absent without leaking secrets', () => {
  assert.throws(
    () =>
      readGitHubConfig({
        GITHUB_APP_ID: '123456',
      }),
    (error: unknown) => {
      assert.ok(error instanceof GitHubServiceError)
      assert.equal(error.code, 'GITHUB_CONFIG_MISSING')
      assert.match(
        error.message,
        /GITHUB_PRIVATE_KEY or GITHUB_PRIVATE_KEY_PATH/,
      )
      return true
    },
  )
})

test('resolveTrustProxySetting avoids blindly trusting arbitrary forwarded IP headers', () => {
  assert.equal(resolveTrustProxySetting(undefined), false)
  assert.equal(resolveTrustProxySetting('false'), false)
  assert.equal(resolveTrustProxySetting('0'), false)
  assert.equal(resolveTrustProxySetting('1'), 1)
  assert.equal(resolveTrustProxySetting('2'), 2)
  assert.equal(resolveTrustProxySetting('true'), 1)
  assert.equal(resolveTrustProxySetting('loopback'), 'loopback')
})

test('impact analysis rate limiter enforces configured max and returns structured 429 JSON', async () => {
  const limiter = createImpactAnalysisRateLimiter({
    windowMs: 60_000,
    max: 2,
  })

  for (let i = 0; i < 2; i++) {
    const req = createMockRequest('198.51.100.42')
    const mockRes = createMockResponse()
    const allowed = await runMiddleware(limiter, req, mockRes.res)
    assert.equal(allowed, true)
  }

  const blockedReq = createMockRequest('198.51.100.42')
  const blockedRes = createMockResponse()
  const allowedThird = await runMiddleware(limiter, blockedReq, blockedRes.res)

  assert.equal(allowedThird, false)
  assert.equal(blockedRes.getStatus(), 429)
  assert.deepEqual(blockedRes.getJson(), {
    error: 'IMPACT_RATE_LIMIT_EXCEEDED',
    message:
      'Too many pull request impact analyses requested. Please wait a few minutes before running another analysis.',
  })
})

test('GitHub read rate limiter enforces configured env limit and returns 429 JSON', async () => {
  const limiter = createGitHubReadRateLimiter(undefined, {
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_GITHUB_MAX: '1',
  })

  const firstRes = createMockResponse()
  assert.equal(
    await runMiddleware(limiter, createMockRequest('198.51.100.99'), firstRes.res),
    true,
  )

  const secondRes = createMockResponse()
  assert.equal(
    await runMiddleware(
      limiter,
      createMockRequest('198.51.100.99'),
      secondRes.res,
    ),
    false,
  )
  assert.equal(secondRes.getStatus(), 429)
  assert.deepEqual(secondRes.getJson(), {
    error: 'RATE_LIMIT_EXCEEDED',
    message:
      'Too many GitHub API requests from this client. Please wait a few minutes and try again.',
  })
})

test('getSafeAppSettings exposes configured AI provider/model without leaking secrets', () => {
  const openAiSettings = getSafeAppSettings({
    AI_PROVIDER: 'openai',
    OPENAI_API_KEY: 'sk-super-secret-value',
    OPENAI_MODEL: 'gpt-4o-mini',
    GITHUB_PRIVATE_KEY: '-----BEGIN RSA PRIVATE KEY-----\nSECRET\n-----END RSA PRIVATE KEY-----',
  })

  assert.equal(openAiSettings.app.name, 'ChangeLens')
  assert.ok(openAiSettings.app.version.length > 0)
  assert.equal(openAiSettings.ai.configured, true)
  assert.equal(openAiSettings.ai.provider, 'openai')
  assert.equal(openAiSettings.ai.providerLabel, 'OpenAI')
  assert.equal(openAiSettings.ai.model, 'gpt-4o-mini')

  const serialized = JSON.stringify(openAiSettings)
  assert.ok(!serialized.includes('sk-super-secret-value'))
  assert.ok(!serialized.includes('BEGIN RSA PRIVATE KEY'))

  const geminiSettings = getSafeAppSettings({
    AI_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'gemini-secret-key',
    GEMINI_MODEL: 'gemini-2.5-flash',
  })
  assert.equal(geminiSettings.ai.configured, true)
  assert.equal(geminiSettings.ai.provider, 'gemini')
  assert.equal(geminiSettings.ai.providerLabel, 'Google Gemini')
  assert.equal(geminiSettings.ai.model, 'gemini-2.5-flash')
  assert.ok(!JSON.stringify(geminiSettings).includes('gemini-secret-key'))

  const unconfigured = getSafeAppSettings({})
  assert.equal(unconfigured.ai.configured, false)
  assert.equal(unconfigured.ai.provider, null)
  assert.equal(unconfigured.ai.model, null)
})
