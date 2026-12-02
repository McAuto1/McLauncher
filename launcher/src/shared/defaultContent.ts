import type { Content } from './config'

/** Used when the online content.json can't be reached. */
export const DEFAULT_CONTENT: Content = {
  season: 'Season 1',
  advent: [
    { day: 1, title: 'Server opens', detail: 'Spawn town tour at 20:00' },
    { day: 2, title: 'Snow golem race', detail: 'Start line at spawn, 20:00' }
  ],
  friends: [],
  secretSanta: { drawDate: 'Dec 10', note: 'Names are drawn on Dec 10. Gifts go under the spawn tree by Dec 24.' },
  news: ['Welcome to La Gran Serie.'],
  ui: { hide: ['today', 'frost'], tabs: ['home', 'advent', 'wardrobe', 'friends', 'mods', 'log'] }
}
