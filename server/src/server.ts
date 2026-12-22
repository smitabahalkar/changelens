import './config/env.js'
import app from './app.js'

const parsedPort = Number(process.env.PORT)
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 5001

app.listen(PORT, () => {
  console.log(`ChangeLens API server running on http://localhost:${PORT}`)
})
