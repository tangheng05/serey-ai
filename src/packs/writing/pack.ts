import { readFileSync } from 'node:fs'
import type { Pack } from '../types.ts'
import { planTools } from '../../tools/plans.ts'
import { trendingTools } from '../../tools/trending.ts'

// kh and nl copy is machine-written and needs native review.
export const writing: Pack = {
  id: 'writing',
  pages: ['/blog/post/new', '/blog/post/edit'],
  access: 'anyone',
  greeting: {
    en: 'Hi! I can help you write and publish your post. What do you need?',
    kh: 'សួស្តី! ខ្ញុំអាចជួយអ្នកសរសេរ និងបោះពុម្ពផ្សាយអត្ថបទរបស់អ្នក។ តើអ្នកត្រូវការអ្វី?',
    nl: 'Hoi! Ik help je je bericht te schrijven en te publiceren. Wat heb je nodig?',
  },
  chips: [
    {
      label: { en: 'Review my writing', kh: 'ពិនិត្យអត្ថបទរបស់ខ្ញុំ', nl: 'Mijn tekst nakijken' },
      query: { en: 'Please review my writing.', kh: 'សូមពិនិត្យអត្ថបទរបស់ខ្ញុំ។', nl: 'Kijk mijn tekst alsjeblieft na.' },
    },
    {
      label: { en: 'Write a good title', kh: 'សរសេរចំណងជើងល្អ', nl: 'Een goede titel schrijven' },
      query: { en: 'How do I write a good title for my post?', kh: 'តើខ្ញុំសរសេរចំណងជើងល្អសម្រាប់អត្ថបទរបស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe schrijf ik een goede titel voor mijn bericht?' },
    },
    {
      label: { en: 'Add images', kh: 'បន្ថែមរូបភាព', nl: 'Afbeeldingen toevoegen' },
      query: { en: 'How do I add images to my post?', kh: 'តើខ្ញុំបន្ថែមរូបភាពទៅក្នុងអត្ថបទរបស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe voeg ik afbeeldingen toe aan mijn bericht?' },
    },
    {
      label: { en: 'Format my content', kh: 'រៀបចំទម្រង់ខ្លឹមសារ', nl: 'Mijn inhoud opmaken' },
      query: { en: 'How do I format my content?', kh: 'តើខ្ញុំរៀបចំទម្រង់ខ្លឹមសាររបស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe maak ik mijn inhoud op?' },
    },
    {
      label: { en: 'Publish my post', kh: 'បោះពុម្ពផ្សាយអត្ថបទ', nl: 'Mijn bericht publiceren' },
      query: { en: 'How do I publish my post?', kh: 'តើខ្ញុំបោះពុម្ពផ្សាយអត្ថបទរបស់ខ្ញុំយ៉ាងដូចម្តេច?', nl: 'Hoe publiceer ik mijn bericht?' },
    },
  ],
  guide: readFileSync(new URL('./guide.md', import.meta.url), 'utf8'),
  tools: (ctx) => ({ ...planTools(ctx), ...trendingTools(ctx) }),
}
