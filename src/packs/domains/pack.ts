import { readFileSync } from 'node:fs'
import type { Pack } from '../types.ts'
import { dashboard } from '../dashboard/pack.ts'
import { dashboardTools } from '../dashboard/tools.ts'
import { domainReadTools } from './tools/read.ts'
import { domainActionApproval, domainActionTools } from './tools/actions.ts'
import { migrationReadTools } from '../migration/tools.ts'

// kh and nl copy is machine-written and needs native review.
export const domains: Pack = {
  id: 'domains',
  pages: ['/social-media-owners'],
  access: 'owner',
  greeting: {
    en: 'Hi! I can help you buy or connect a domain for your platform. What would you like to do?',
    kh: 'សួស្តី! ខ្ញុំអាចជួយអ្នកទិញ ឬភ្ជាប់ដូមែនសម្រាប់វេទិការបស់អ្នក។ តើអ្នកចង់ធ្វើអ្វី?',
    nl: 'Hoi! Ik help je een domein te kopen of te koppelen voor je platform. Wat wil je doen?',
  },
  chips: [
    {
      label: { en: 'Find a domain', kh: 'ស្វែងរកដូមែន', nl: 'Een domein zoeken' },
      query: { en: 'Help me find a domain for my platform.', kh: 'ជួយខ្ញុំស្វែងរកដូមែនសម្រាប់វេទិការបស់ខ្ញុំ។', nl: 'Help me een domein te vinden voor mijn platform.' },
    },
    {
      label: { en: 'Connect my own domain', kh: 'ភ្ជាប់ដូមែនរបស់ខ្ញុំ', nl: 'Mijn eigen domein koppelen' },
      query: { en: 'I already own a domain. How do I connect it?', kh: 'ខ្ញុំមានដូមែនរួចហើយ។ តើខ្ញុំភ្ជាប់វាយ៉ាងដូចម្តេច?', nl: 'Ik heb al een domein. Hoe koppel ik het?' },
    },
    {
      label: { en: 'My domains and orders', kh: 'ដូមែន និងការបញ្ជាទិញរបស់ខ្ញុំ', nl: 'Mijn domeinen en bestellingen' },
      query: { en: 'Show my domains and orders.', kh: 'បង្ហាញដូមែន និងការបញ្ជាទិញរបស់ខ្ញុំ។', nl: 'Toon mijn domeinen en bestellingen.' },
    },
  ],
  guide: dashboard.guide + '\n' + readFileSync(new URL('./guide.md', import.meta.url), 'utf8'),
  tools: (ctx) => {
    // A writer moving from Substack asks about old links here too.
    const { substack_import_status, test_old_links } = migrationReadTools(ctx)
    return { ...dashboardTools(ctx), ...domainReadTools(ctx), ...domainActionTools(ctx), substack_import_status, test_old_links }
  },
  toolApproval: domainActionApproval,
}
