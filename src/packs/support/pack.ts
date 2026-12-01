import { readFileSync } from 'node:fs'
import type { Pack } from '../types.ts'
import { discoveryTools } from '../discovery/tools.ts'
import { marketTools } from '../market/tools.ts'
import { planTools } from '../../tools/plans.ts'
import { trendingTools } from '../../tools/trending.ts'
import { platformOverviewTools } from '../../tools/platform-overview.ts'
import { handoffTools } from './handoff.ts'

export const support: Pack = {
  id: 'support',
  pages: ['*'],
  access: 'anyone',
  greeting: {
    en: 'Hi! I can answer questions about Serey. What would you like to know?',
    kh: 'សួស្តី! ខ្ញុំអាចឆ្លើយសំណួរអំពី Serey បាន។ តើអ្នកចង់ដឹងអ្វី?',
    nl: 'Hoi! Ik beantwoord graag vragen over Serey. Wat wil je weten?',
  },
  chips: [
    {
      label: { en: 'What is Serey?', kh: 'Serey ជាអ្វី?', nl: 'Wat is Serey?' },
      query: { en: 'What is Serey and what can I do with it?', kh: 'Serey ជាអ្វី ហើយខ្ញុំអាចធ្វើអ្វីជាមួយវាបាន?', nl: 'Wat is Serey en wat kan ik ermee doen?' },
    },
    {
      label: { en: 'Plans and payments', kh: 'គម្រោង និងការទូទាត់', nl: 'Abonnementen en betalen' },
      query: { en: 'How do plans and payments work?', kh: 'តើគម្រោង និងការទូទាត់ដំណើរការយ៉ាងដូចម្តេច?', nl: 'Hoe werken abonnementen en betalingen?' },
    },
    {
      label: { en: 'Earn money', kh: 'រកប្រាក់', nl: 'Geld verdienen' },
      query: { en: 'How can I earn money on Serey?', kh: 'តើខ្ញុំអាចរកប្រាក់នៅលើ Serey យ៉ាងដូចម្តេច?', nl: 'Hoe kan ik geld verdienen op Serey?' },
    },
  ],
  guide: readFileSync(new URL('./guide.md', import.meta.url), 'utf8') + readFileSync(new URL('../discovery/guide.md', import.meta.url), 'utf8') + readFileSync(new URL('../market/guide.md', import.meta.url), 'utf8'),
  tools: (ctx) => ({ ...discoveryTools(ctx), ...marketTools(ctx), ...planTools(ctx), ...trendingTools(ctx), ...handoffTools(ctx), ...platformOverviewTools(ctx) }),
}
