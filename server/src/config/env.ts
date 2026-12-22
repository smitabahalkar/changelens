import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export const SERVER_ROOT_DIR = path.resolve(__dirname, '..', '..')
export const SERVER_ENV_PATH = path.resolve(SERVER_ROOT_DIR, '.env')

dotenv.config({ path: SERVER_ENV_PATH })
