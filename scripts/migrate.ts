import { createDb } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const db = createDb(url)
try {
  await migrate(db)
  console.log('Migrations applied')
} finally {
  await db.end()
}
