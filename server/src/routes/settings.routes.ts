import { createRequire } from 'node:module'
import { Router, type Request, type Response } from 'express'

const require = createRequire(import.meta.url)
const serverPkg = require('../../package.json') as { version?: string }

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini'
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'

export interface SafeAiSettingsSummary {
  configured: boolean
  provider: 'openai' | 'gemini' | null
  providerLabel: string | null
  model: string | null
}

export interface SafeAppSettingsResponse {
  app: {
    name: string
    version: string
    description: string
  }
  ai: SafeAiSettingsSummary
}

/**
 * Returns non-sensitive runtime configuration metadata for the Settings screen.
 * Never returns API keys, private keys, tokens, base URLs, or raw env values.
 */
export function getSafeAppSettings(
  env: NodeJS.ProcessEnv = process.env,
): SafeAppSettingsResponse {
  const preferred = env.AI_PROVIDER?.trim().toLowerCase()
  const hasOpenAiKey = Boolean(env.OPENAI_API_KEY?.trim())
  const hasGeminiKey = Boolean(env.GEMINI_API_KEY?.trim())

  const openAiSummary = (): SafeAiSettingsSummary | null =>
    hasOpenAiKey
      ? {
          configured: true,
          provider: 'openai',
          providerLabel: 'OpenAI',
          model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
        }
      : null

  const geminiSummary = (): SafeAiSettingsSummary | null =>
    hasGeminiKey
      ? {
          configured: true,
          provider: 'gemini',
          providerLabel: 'Google Gemini',
          model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
        }
      : null

  const resolvedAi =
    preferred === 'gemini'
      ? (geminiSummary() ?? openAiSummary())
      : (openAiSummary() ?? geminiSummary())

  return {
    app: {
      name: 'ChangeLens',
      version: serverPkg.version?.trim() || '1.0.0',
      description:
        'Understand the impact of every code change before you merge.',
    },
    ai: resolvedAi ?? {
      configured: false,
      provider: null,
      providerLabel: null,
      model: null,
    },
  }
}

const settingsRouter = Router()

settingsRouter.get('/settings', (_req: Request, res: Response) => {
  res.status(200).json(getSafeAppSettings())
})

export default settingsRouter
