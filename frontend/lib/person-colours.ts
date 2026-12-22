/** The colours a person can choose for their initials. White initials read on each (tests/unit/contrast.test.ts). */
export const PERSON_COLOURS = ['#b0401a', '#1f4e86', '#2d5f1b', '#5b3788', '#0f5e58', '#8a3d0b', '#7a6a00', '#55504a'] as const;

/** What each is called, for people who don't see it: the catalogue has `colour.<name>`. */
export const PERSON_COLOUR_NAMES: Record<(typeof PERSON_COLOURS)[number], 'orange' | 'blue' | 'green' | 'violet' | 'teal' | 'brown' | 'olive' | 'grey'> = {
  '#b0401a': 'orange',
  '#1f4e86': 'blue',
  '#2d5f1b': 'green',
  '#5b3788': 'violet',
  '#0f5e58': 'teal',
  '#8a3d0b': 'brown',
  '#7a6a00': 'olive',
  '#55504a': 'grey',
};
