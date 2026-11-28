import { fileURLToPath } from 'node:url'
import { loadSources } from '../src/knowledge/sources.ts'
import { planSync } from '../src/knowledge/sync.ts'
import { createCollectionsClient } from '../src/knowledge/xai-collections.ts'

const dryRun = process.argv.includes('--dry-run')
const { XAI_MANAGEMENT_KEY: managementKey, XAI_COLLECTION_ID: collectionId, FE_REPO_PATH: feRepoPath } = process.env

if (!feRepoPath) {
  console.error('FE_REPO_PATH is required')
  process.exit(1)
}
const canReachRemote = Boolean(managementKey && collectionId)
if (!canReachRemote && !dryRun) {
  console.error('XAI_MANAGEMENT_KEY and XAI_COLLECTION_ID are required')
  process.exit(1)
}

const client = canReachRemote ? createCollectionsClient({ managementKey: managementKey!, collectionId: collectionId! }) : null
if (!client) console.log('No XAI_MANAGEMENT_KEY or XAI_COLLECTION_ID: planning against an empty remote list')

const desired = await loadSources({ feRepoPath, packsDir: fileURLToPath(new URL('../src/packs', import.meta.url)) })
const { upload, remove } = planSync(client ? await client.list() : [], desired)
console.log(`upload ${upload.length}, remove ${remove.length}`)

if (client && !dryRun) {
  for (const doc of upload) await client.upload(doc)
  for (const id of remove) await client.remove(id)
}
