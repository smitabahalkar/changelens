import cors from 'cors'
import express from 'express'
import githubRouter from './routes/github.routes.js'
import healthRouter from './routes/health.routes.js'

const app = express()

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
app.use('/api/github', githubRouter)

export default app
