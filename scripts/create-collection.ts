import { createCollection } from '../src/knowledge/xai-collections.ts'

const managementKey = process.env.XAI_MANAGEMENT_KEY
if (!managementKey) {
  console.error('XAI_MANAGEMENT_KEY is required')
  process.exit(1)
}

const id = await createCollection({ managementKey })
console.log(`Set XAI_COLLECTION_ID=${id}`)
