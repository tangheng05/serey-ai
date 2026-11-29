import { readFileSync } from 'node:fs'
import type { Pack } from '../types.ts'
import { dashboardTools } from './tools.ts'

// kh and nl copy is machine-written and needs native review.
export const dashboard: Pack = {
  id: 'dashboard',
  pages: ['/social-media-owners'],
  access: 'user',
  greeting: {
    en: 'Hi! I can help you find your way around your dashboard. What do you need?',
    kh: 'សួស្តី! ខ្ញុំអាចជួយអ្នកស្វែងរកផ្នែកផ្សេងៗក្នុងផ្ទាំងគ្រប់គ្រងរបស់អ្នក។ តើអ្នកត្រូវការអ្វី?',
    nl: 'Hoi! Ik help je de weg te vinden in je dashboard. Wat heb je nodig?',
  },
  chips: [
    {
      label: { en: 'Get a domain', kh: 'ទទួលបានដូមែន', nl: 'Een domein nemen' },
      query: { en: 'How do I get a domain for my platform?', kh: 'តើខ្ញុំទទួលបានដូមែនសម្រាប់វេទិការបស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe krijg ik een domein voor mijn platform?' },
    },
    {
      label: { en: 'Import from Substack', kh: 'នាំចូលពី Substack', nl: 'Importeren van Substack' },
      query: { en: 'How do I import my Substack?', kh: 'តើខ្ញុំនាំចូល Substack របស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe importeer ik mijn Substack?' },
    },
    {
      label: { en: 'Where are my settings?', kh: 'ការកំណត់នៅឯណា?', nl: 'Waar zijn mijn instellingen?' },
      query: { en: 'Where can I change my community settings?', kh: 'តើខ្ញុំអាចផ្លាស់ប្តូរការកំណត់សហគមន៍នៅឯណា?', nl: 'Waar kan ik mijn community-instellingen wijzigen?' },
    },
  ],
  guide: readFileSync(new URL('./guide.md', import.meta.url), 'utf8'),
  tools: dashboardTools,
}
