import { fileURLToPath } from 'node:url'
import { exportHelpCenter } from '../src/knowledge/sources.ts'

const feRepoPath = process.env.FE_REPO_PATH
if (!feRepoPath) {
  console.error('FE_REPO_PATH is required')
  process.exit(1)
}

const count = await exportHelpCenter(feRepoPath, fileURLToPath(new URL('../knowledge', import.meta.url)))
console.log(`exported ${count} guides`)
