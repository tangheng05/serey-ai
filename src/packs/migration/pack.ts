import { readFileSync } from 'node:fs'
import type { Pack } from '../types.ts'
import { domainReadTools } from '../domains/tools/read.ts'
import { domainActionApproval, domainActionTools } from '../domains/tools/actions.ts'
import { planTools } from '../../tools/plans.ts'
import { platformOverviewTools } from '../../tools/platform-overview.ts'
import { trendingTools } from '../../tools/trending.ts'
import { migrationActionApproval, migrationActionTools, migrationReadTools } from './tools.ts'

// kh and nl copy is machine-written and needs native review.
export const migration: Pack = {
  id: 'migration',
  pages: ['/social-media-owners/community-settings'],
  sections: [
    'SUBSTACK_IMPORT',
    'SUBSTACK_UPLOAD',
    'SUBSTACK_SORT',
    'SUBSTACK_REVIEW',
    'SUBSTACK_IMPORTING',
    'SUBSTACK_BILLING',
    'SUBSTACK_EMAIL',
    'SUBSTACK_DONE',
    'SUBSTACK_DOMAIN',
  ],
  access: 'owner',
  greeting: {
    en: 'Hi! I can help you move your Substack to your platform. What would you like to do?',
    kh: 'សួស្តី! ខ្ញុំអាចជួយអ្នកផ្ទេរ Substack របស់អ្នកមកវេទិការបស់អ្នក។ តើអ្នកចង់ធ្វើអ្វី?',
    nl: 'Hoi! Ik help je je Substack te verhuizen naar je platform. Wat wil je doen?',
  },
  chips: [
    {
      label: { en: 'Export my Substack', kh: 'នាំចេញ Substack របស់ខ្ញុំ', nl: 'Mijn Substack exporteren' },
      query: { en: 'How do I export my Substack?', kh: 'តើខ្ញុំនាំចេញ Substack របស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe exporteer ik mijn Substack?' },
    },
    {
      label: { en: 'Import progress', kh: 'ដំណើរការនាំចូល', nl: 'Voortgang van de import' },
      query: { en: 'How is my Substack import going?', kh: 'តើការនាំចូល Substack របស់ខ្ញុំដំណើរការយ៉ាងណា?', nl: 'Hoe gaat mijn Substack-import?' },
    },
    {
      label: { en: 'Email my readers', kh: 'ផ្ញើអ៊ីមែលទៅអ្នកអាន', nl: 'Mijn lezers mailen' },
      query: { en: 'Can I email my readers that I moved?', kh: 'តើខ្ញុំអាចផ្ញើអ៊ីមែលប្រាប់អ្នកអានថាខ្ញុំបានផ្លាស់ទីបានទេ?', nl: 'Kan ik mijn lezers mailen dat ik verhuisd ben?' },
    },
  ],
  guide:
    readFileSync(new URL('./guide.md', import.meta.url), 'utf8') +
    '\n' +
    readFileSync(new URL('../domains/guide.md', import.meta.url), 'utf8'),
  tools: (ctx) => ({
    ...planTools(ctx),
    ...trendingTools(ctx),
    ...platformOverviewTools(ctx),
    ...migrationReadTools(ctx),
    ...migrationActionTools(ctx),
    ...domainReadTools(ctx),
    ...domainActionTools(ctx),
  }),
  toolApproval: { ...migrationActionApproval, ...domainActionApproval },
}
