import cors from 'cors'
import express from 'express'
import { resolveTrustProxySetting } from './middleware/rateLimit.middleware.js'
import githubRouter from './routes/github.routes.js'
import healthRouter from './routes/health.routes.js'
import settingsRouter from './routes/settings.routes.js'

const app = express()

app.set('trust proxy', resolveTrustProxySetting())

const allowedOrigins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
)
app.use(express.json())

app.use('/api', healthRouter)
app.use('/api', settingsRouter)
app.use('/api/github', githubRouter)

export default app
