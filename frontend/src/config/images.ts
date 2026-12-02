import type { SyntheticEvent } from 'react';
// Real photographs (Unsplash License - free for commercial use).
// Each entry has a local illustration fallback in /public/images in case the network blocks the photo.
const u = (id: string, w = 800) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=75&w=${w}`;

export const IMG = {
  hero: u('1758487424832-a53ae6cdefdb', 1920),          // Handicraft market stall, Ahmedabad, India
  catPottery: u('1510828998924-405b610a5eec'),           // Brown ceramic vases
  catWood: u('1721508490084-1b1de5b230d4'),              // Artisan working on wood
  catBrass: u('1615966192396-5f1131534866'),             // Lit diya lamp, Mumbai
  catDecor: u('1620293106076-ad27d651efe3'),             // Clay pots with green plants
  catHandwoven: u('1622701893201-9bc9eb616690'),         // Handwoven basket
  catArt: u('1646282992471-7db2082bd396'),               // Hand-dyed yarn wall hanging
  colHome: u('1520408222757-6f9f95d87d5d', 900),         // Clay vases on a table
  colIndia: u('1613833684971-9411a2b00970', 900),        // Potter shaping clay, Mumbai
  colGifting: u('1767330855647-48b17d34fe24', 900),      // Colorful handcrafted birds
  artisanPotter: u('1613833684971-9411a2b00970'),        // Potter shaping clay, Mumbai
  artisanWood: u('1650726583751-020bf2572dcb'),          // Woodworker at work
  about: u('1759719441268-7d807f21a4ea', 1400),          // Woman weaving on a loom
};

export const FALLBACK: Record<string, string> = {
  [IMG.hero]: '/images/hero.svg',
  [IMG.catPottery]: '/images/cat-pottery.svg',
  [IMG.catWood]: '/images/cat-wood.svg',
  [IMG.catBrass]: '/images/cat-brass.svg',
  [IMG.catDecor]: '/images/cat-decor.svg',
  [IMG.catHandwoven]: '/images/cat-handwoven.svg',
  [IMG.catArt]: '/images/cat-art.svg',
  [IMG.colHome]: '/images/col-home.svg',
  [IMG.colIndia]: '/images/col-india.svg',
  [IMG.colGifting]: '/images/col-gifting.svg',
  [IMG.artisanPotter]: '/images/artisan-potter.svg',
  [IMG.artisanWood]: '/images/artisan-wood.svg',
  [IMG.about]: '/images/about-craft.svg',
};

// Use as <img onError={useFallback}> - swaps to the local file once if the photo fails to load.
export function useFallback(e: SyntheticEvent<HTMLImageElement>) {
  const el = e.currentTarget;
  const fb = FALLBACK[el.dataset.src || ''];
  if (fb && !el.dataset.failed) { el.dataset.failed = '1'; el.src = fb; }
}
