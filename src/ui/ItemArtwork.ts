/**
 * Terra illustrated item art.
 * Lightweight, self-contained SVG artwork: no icon CDN, fetch, asset pipeline,
 * or externally hosted image is required. Each illustration shares a 64px canvas.
 * Add new item icon names here; unknown names use the 'unknown' artwork.
 */
const metal = 'url(#terra-metal)';
const wood = 'url(#terra-wood)';
const leather = 'url(#terra-leather)';
const stone = 'url(#terra-stone)';
const leaf = 'url(#terra-leaf)';
const water = 'url(#terra-water)';
const ember = 'url(#terra-ember)';
const bone = 'url(#terra-bone)';

const p = (d: string, fill: string, stroke = '#25271f', sw = 2) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
const l = (d: string, stroke: string, sw = 2, opacity = 1) =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" opacity="${opacity}"/>`;
const c = (x: number, y: number, r: number, fill: string, stroke = '#25271f', sw = 1.8) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
const ell = (x: number, y: number, rx: number, ry: number, fill: string, stroke = 'none', sw = 1) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
const poly = (points: string, fill: string, stroke = '#25271f', sw = 2) =>
  `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;

const shaft = p('M20 56 15 52 42 9 48 12Z', wood) + l('M21 48 43 14', '#eac58c', 2);
const swordBlade = p('M34 37 29 31 50 5 58 4 55 12Z', metal, '#28353b') +
  p('M30 31 51 7 55 6 43 25Z', '#e6f3f2', 'none') + l('M34 32 53 9', '#839da9', 2);

export const ITEM_ART: Readonly<Record<string, string>> = {
  wood: p('M11 41 33 15 51 22 29 50Z', wood) +
    p('M11 41 29 50 23 56 6 47Z', '#86502f') +
    ell(12, 46, 10, 6, '#ce9a60', '#633f2b', 2) +
    ell(12, 46, 5, 3, '#eac48d', '#9d653b', 1.6) +
    l('M24 36 40 18M30 42 45 25M22 55 29 51', '#f2cb8d', 2.5) +
    l('M37 16 48 20', '#704328', 2),
  stone: poly('9,46 14,24 31,13 48,19 56,40 43,53 20,55', stone, '#314048') +
    poly('14,24 31,13 34,33 22,42 9,46', '#81939c', '#506068', 1.2) +
    poly('34,33 48,19 56,40 43,53 22,42', '#596c75', '#40515b', 1.2) +
    l('M17 27 29 19M25 48 38 50M37 28 47 23', '#cad8d8', 3) +
    l('M34 33 43 53', '#38444e'),
  fiber: p('M30 56 32 17', '#997348', '#665232', 3) +
    p('M32 43C13 46 6 32 7 20c16 0 26 9 25 23Z', leaf, '#365b3d') +
    p('M33 34C27 13 40 6 55 6c-1 17-8 28-22 28Z', '#6eab68', '#365b3d') +
    p('M31 52C18 51 12 48 11 38c13-3 23 1 20 14Z', '#407e49', '#365b3d') +
    p('M34 51c1-14 10-21 22-19-2 13-10 20-22 19Z', leaf, '#365b3d') +
    l('M13 25 29 40M49 12 35 29M15 42 28 49M51 36 37 48', '#b3dc91', 2),
  axe: shaft +
    p('M35 12Q46 5 57 12L47 29 35 32 31 23Z', metal, '#34424b', 2.5) +
    poly('35,12 47,10 47,27 35,29', '#b2d4df', 'none') +
    l('M44 15 54 13 45 27', '#f4f8f0', 2.2),
  pickaxe: shaft +
    p('M11 17Q35 0 60 19L43 17 36 13 29 20Z', metal, '#2d3c45', 2.5) +
    l('M13 17Q35 9 54 18', '#e5eef0', 2.3) + c(34, 18, 3, '#a4744b', '#3a332a'),
  sword: swordBlade + p('M25 34 39 48 35 53 21 39Z', '#c99d51', '#58452b') +
    p('M29 42 18 54 23 58 35 46Z', leather) + c(20, 56, 3.2, '#ebca78', '#624829') +
    l('M28 38 34 44M22 53 28 47', '#f1d48b', 2),
  spear: shaft + p('M44 18 52 3 58 6 56 23 47 27Z', metal, '#283943', 2.5) +
    p('M51 7 53 21 48 23Z', '#e6f2ed', 'none') +
    l('M37 27 46 32M32 35 41 40', '#754531', 2),
  bow: p('M18 7Q50 30 18 57L24 51Q44 30 24 13Z', wood, '#6d3f27', 2.7) +
    l('M18 7 18 57', '#f0dfab', 1.7) + l('M16 31 49 31', '#e6e5cc', 2) +
    poly('45,27 59,31 45,35', metal, '#40525c') +
    l('M22 29 36 29', '#e0af75', 3),
  arrow: p('M11 55 46 12 50 16 15 58Z', wood) +
    poly('39,15 54,4 60,7 55,24 49,17', metal, '#364a4d') +
    poly('9,43 19,53 7,59', '#c57658', '#643d30') +
    poly('12,41 23,49 18,39', '#edd6b4', '#76583c') + l('M16 50 48 15', '#ffe7af', 1.8),
  club: p('M16 57 10 53 35 15 42 21Z', wood, '#5f3d29') +
    p('M36 9Q45 2 53 10Q60 20 50 28L39 33 29 23Q27 14 36 9Z', leather, '#533a2c', 2.7) +
    l('M34 16 47 11M36 24 48 21M18 47 24 50', '#d6a76c', 2.5),
  torch: p('M25 56 19 52 31 26 38 30Z', wood, '#623d2c') +
    p('M30 10Q20 4 26 21Q15 17 19 30Q28 42 40 28Q53 12 38 5Q38 17 30 10Z', ember, '#9a4d25', 2) +
    p('M32 14Q27 23 30 27Q36 35 41 24Q42 19 37 15Q37 23 32 14Z', '#ffe399', 'none') +
    p('M25 30 37 32 36 37 23 35Z', '#534334', '#25241f'),
  crystal: poly('14,21 29,5 41,15 53,9 60,32 48,53 26,59 9,45', water, '#29647d', 2.5) +
    poly('29,5 26,59 9,45 14,21', '#62d7ed', 'none') +
    poly('41,15 60,32 48,53 36,40', '#297fbe', 'none') +
    poly('29,5 41,15 36,40 26,59', '#b2f6ed', 'none') +
    l('M17 23 28 11M48 17 54 31M18 45 25 53', '#f8ffff', 2.5),
  fish: p('M7 32 3 15 20 25Q37 8 53 28L60 32 53 36Q37 56 20 39L3 49Z', water, '#22556a', 2.5) +
    p('M20 25Q37 8 53 28L60 32Q33 40 20 25Z', '#82d4d2', 'none') +
    p('M18 28 6 20 12 32 6 44 20 37Z', '#508ba8', '#22556a') +
    poly('25,23 33,8 40,23', '#59a8b9', '#275669') +
    poly('27,40 40,51 42,38', '#4d93af', '#275669') +
    c(48, 29, 2.6, '#142b37', '#bce3d7', 1.3) + l('M21 32 Q34 43 47 36', '#bdebe8', 2.2),
  rod: p('M11 57Q27 16 49 6L53 10Q28 22 18 59Z', wood, '#62402f') +
    p('M15 43 23 46 18 57 10 53Z', leather, '#6a4a35') +
    l('M49 7 Q59 33 47 42Q40 48 44 52', '#d8dde1', 1.6) +
    c(41, 39, 7, '#dcbd79', '#674d35', 2) + c(41, 39, 3, '#4f7777', '#325052', 1) +
    p('M44 51Q43 58 49 59', 'none', '#cad5d5', 2),
  berries: p('M29 52 33 14', '#667043', '#36543c', 2) +
    p('M30 20Q16 4 9 12Q16 22 30 20Z', leaf, '#385b41') +
    p('M32 22Q48 5 54 14Q49 25 32 22Z', '#5d9b59', '#385b41') +
    c(21, 36, 11, '#b93845', '#642c39', 2.2) +
    c(42, 37, 11, '#d75150', '#642c39', 2.2) +
    c(32, 24, 11, '#c93644', '#642c39', 2.2) +
    ell(18, 31, 3, 5, '#ffac9a') + ell(40, 33, 3, 4, '#ffa997') +
    c(31, 21, 2.2, '#ffb9a2', 'none'),
  mushroom: p('M26 27 27 52Q33 58 41 51L39 27Z', bone, '#876d55', 2.5) +
    p('M7 31Q9 9 33 9Q57 9 59 31Q39 40 7 31Z', '#c9583b', '#713d35', 2.5) +
    ell(21, 23, 5, 3.5, '#f3dfba') + ell(40, 18, 6, 4, '#f6e5c4') +
    ell(49, 29, 4, 2, '#f4e3c1') +
    p('M12 31Q33 40 54 31Q42 39 13 35Z', '#f4cf9a', '#9f593c'),
  water: p('M20 9 43 9 43 17 50 24 50 55 13 55 13 24 20 17Z', '#9ac9d0', '#335967', 2.5) +
    p('M18 33Q31 38 46 32L46 51 18 51Z', water, 'none') +
    p('M20 9 43 9 43 16 20 16Z', '#c3a979', '#705d42') +
    l('M21 20 18 27 18 34', '#e8f9f9', 3.5) + l('M25 41Q32 45 41 40', '#bcecf2', 2) +
    p('M20 4 43 4 45 10 18 10Z', '#a77948', '#5b452f'),
  meat: p('M13 16Q25 4 42 14Q56 20 54 36Q53 52 38 52Q17 48 10 37Q4 27 13 16Z', '#bc5b4c', '#713d38', 2.5) +
    p('M15 20Q25 8 42 17Q49 20 49 29Q36 21 25 36Q13 32 15 20Z', '#e88b68', 'none') +
    ell(36, 32, 10, 8, '#e8b8a0', '#a65f4e', 2) +
    ell(36, 32, 6, 5, '#ffecd5', 'none') + l('M15 39Q27 50 42 46', '#f5a488', 2.7),
  hide: p('M21 7 32 13 43 7 57 17 49 29 55 44 42 57 32 50 20 58 8 45 14 30 6 18Z', leather, '#65452e', 2.8) +
    p('M21 16 32 22 44 15 48 20 39 31 44 45 31 43 20 47 21 32 14 22Z', '#d5aa78', 'none') +
    l('M17 20 23 26M37 47 44 48M21 50 31 46', '#f8d6a0', 2.5),
  hood: p('M9 54 12 30Q11 8 32 7Q54 9 52 31L56 55Q38 58 31 52Q18 57 9 54Z', '#6a6945', '#363e33', 2.8) +
    p('M18 44Q15 18 32 17Q49 19 46 44L33 52Z', '#242b2c', '#ac9d6c', 2.3) +
    p('M9 52Q22 45 32 54Q42 44 56 53L46 59 17 58Z', '#8c8159', '#494934') +
    l('M15 33Q18 12 32 13', '#b1aa76', 2),
  armor: p('M20 9 31 15 44 9 58 20 49 34 44 29 45 56 19 56 19 29 14 35 6 21Z', metal, '#344651', 2.5) +
    p('M23 17 32 23 41 17 41 43 32 50 23 43Z', '#8aafba', '#52616a', 2) +
    p('M24 21 32 26 40 21 36 40 32 44 28 40Z', '#c9d7d7', 'none') +
    l('M16 26 23 29M47 29 54 24M24 51 40 51', '#edf3e4', 2.1) +
    c(32, 36, 3, '#d0ac63', '#746647', 1),
  pants: p('M14 9 49 9 54 55 38 55 32 31 26 55 9 55Z', '#8c7758', '#544a3b', 2.7) +
    p('M18 14 46 14 48 24 17 24Z', '#b59c74', 'none') +
    l('M32 24 32 32M13 50 25 50M39 50 51 50', '#d2b48a', 2.6) +
    p('M15 8 49 8 50 15 14 15Z', leather, '#60442f') +
    c(31, 11, 3, '#d4b375', '#6b5436'),
  hands: p('M15 51 9 35Q6 30 10 27Q13 24 17 30L18 14Q18 9 22 9Q27 10 27 15L28 10Q31 6 35 9Q37 11 36 16L38 12Q41 8 44 12Q46 14 44 21L47 20Q52 18 53 23L49 43Q46 55 33 57Z', '#bd9273', '#694a39', 2.4) +
    p('M17 44 18 29 25 24 28 40Z', '#deb395', 'none') +
    l('M25 16 25 29M36 16 35 30M44 22 42 33', '#f2d2af', 2),
  campfire: p('M11 52 45 40 52 47 18 59Z', wood, '#70492b') +
    p('M15 42 51 55 47 60 10 49Z', '#9e613b', '#694a2e') +
    p('M32 52Q9 41 23 27Q19 15 29 8Q28 24 38 22Q52 12 46 31Q58 42 43 52Z', ember, '#a75524', 2.3) +
    p('M29 48Q23 40 33 32Q30 25 38 20Q38 34 43 37Q47 44 39 48Z', '#ffdf82', 'none'),
  box: poly('6,24 32,12 57,24 32,37', '#c78f4e', '#62462d') +
    poly('6,24 32,37 32,58 6,45', wood, '#62462d') +
    poly('32,37 57,24 57,45 32,58', '#916038', '#62462d') +
    l('M17 19 45 32M18 29 18 50M43 31 43 51', '#e4b477', 2.5) +
    p('M28 35 36 35 36 45 28 45Z', '#d8be77', '#6e5837') +
    c(32, 39, 1.7, '#5a452c', 'none'),
  rope: ell(32, 33, 23, 20, '#b99a64', '#63523b', 2) +
    ell(32, 33, 12, 10, '#2b332f', '#e5c78f', 5) +
    l('M11 21Q32 9 52 20M10 35Q14 52 32 53M44 51 53 40', '#e9cb95', 3) +
    p('M42 44Q51 51 55 60', 'none', '#b99a64', 7) +
    l('M43 45 56 58', '#f1dba7', 2),
  bed: p('M5 33 58 33 58 53 5 53Z', wood, '#66492f') +
    p('M9 25 54 25 54 42 9 42Z', '#ad6951', '#734436') +
    p('M9 21 26 21 27 35 9 35Z', bone, '#7e6555') +
    p('M29 23 54 23 54 36 29 36Z', '#6b877c', '#3b605a') +
    l('M11 44 51 44M13 52 13 59M50 52 50 59', '#d2a46f', 3),
  unknown: p('M13 18 32 8 51 18 51 47 32 57 13 47Z', metal, '#38515c', 2.5) +
    p('M32 20Q22 20 23 28M32 20Q41 21 41 29Q39 36 32 38L32 43', 'none', '#e9ecd8', 5) +
    c(32, 48, 2.4, '#f1ddae', 'none'),
};

const GRADIENTS = `<defs>
  <linearGradient id="terra-metal" x1=".08" y1=".04" x2=".9" y2="1"><stop stop-color="#e8f0eb"/><stop offset=".4" stop-color="#a3bbc3"/><stop offset="1" stop-color="#506875"/></linearGradient>
  <linearGradient id="terra-wood" x1=".12" y1=".08" x2=".9" y2="1"><stop stop-color="#f1bb78"/><stop offset=".42" stop-color="#b97b45"/><stop offset="1" stop-color="#68402b"/></linearGradient>
  <linearGradient id="terra-leather" x1=".12" y1=".05" x2=".95" y2="1"><stop stop-color="#e5af75"/><stop offset=".55" stop-color="#9b673f"/><stop offset="1" stop-color="#60412f"/></linearGradient>
  <linearGradient id="terra-stone" x1=".1" y1=".05" x2="1" y2="1"><stop stop-color="#d1d5c9"/><stop offset=".4" stop-color="#8d9b9e"/><stop offset="1" stop-color="#566570"/></linearGradient>
  <linearGradient id="terra-leaf" x1=".1" y1=".05" x2="1" y2="1"><stop stop-color="#a8d785"/><stop offset=".45" stop-color="#5a9d59"/><stop offset="1" stop-color="#326345"/></linearGradient>
  <linearGradient id="terra-water" x1="0" y1="0" x2=".85" y2="1"><stop stop-color="#b5f2eb"/><stop offset=".45" stop-color="#51bcd7"/><stop offset="1" stop-color="#286b9e"/></linearGradient>
  <linearGradient id="terra-ember" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff2a6"/><stop offset=".46" stop-color="#ffb04d"/><stop offset="1" stop-color="#c34c27"/></linearGradient>
  <linearGradient id="terra-bone" x1="0" y1="0" x2=".9" y2="1"><stop stop-color="#fff1d9"/><stop offset=".5" stop-color="#dfc39b"/><stop offset="1" stop-color="#b79a7b"/></linearGradient>
</defs>`;

export function itemArtwork(icon: string): string {
  const art = ITEM_ART[icon] ?? ITEM_ART.unknown;
  return `<svg class="terra-item-art" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" role="presentation">${GRADIENTS}${art}</svg>`;
}
