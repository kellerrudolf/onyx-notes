/* Thème clair.
   On ne maintient pas deux feuilles de style : la version claire est CALCULÉE à partir de la sombre,
   couleur par couleur, au moment de l'afficher. Les gris sont retournés (fond foncé -> fond clair,
   texte clair -> texte foncé) ; les couleurs de marque (vert, surlignage, rouge, sélection) ont un
   équivalent choisi à la main, réglé pour le contraste sur fond clair. Une couleur ajoutée plus tard au
   CSS sombre passe donc toute seule en clair : si c'est un gris, rien à faire ; sinon l'ajouter à FIXED.
   Le choix vit sur l'appareil (le téléphone dehors en clair, le PC en sombre). */
export const THEME_KEY = "onyx-theme";
/* Quatre thèmes : "night", "dark", "light" et "dynalist". Nuit = d'après Notes d'Apple : le sombre un cran plus noir, page #1b1b1b au
   lieu de #1e1e1e. Le choix vit sur l'appareil. */
let THEME = "night";
try { const v = localStorage.getItem(THEME_KEY); if (["light", "dark", "dynalist"].includes(v)) THEME = v; } catch (e) {}
export const getTheme = () => THEME;
export const setTheme = (t) => { THEME = t; try { localStorage.setItem(THEME_KEY, t); } catch (e) {} };

/* sombre -> clair, choisis à la main */
const FIXED = {
  /* accent vert sauge */
  "#dcebe1": "#24503a", "#a9c7b3": "#36664b", "#7fa98d": "#5b8a6e",
  "#47705a": "#47705a", "#528066": "#3d6550",
  "#2b342f": "#e1ece5", "#35433b": "#d0e2d6",
  /* surlignage des lignes (fonds) : pastels, le texte foncé reste lisible dessus */
  "#5a2a26": "#f5d3cf", "#5e3d22": "#f6dcc2", "#55491f": "#f1e4ad",
  "#2c4a32": "#cfe8d5", "#26425c": "#cfe0f2", "#403a66": "#ddd8f4",
  /* rouge (suppression, erreur) */
  "#e07b7b": "#b23b3b", "#e08a8a": "#b23b3b", "#ec8a8a": "#b23b3b", "#d35c5c": "#c94a4a",
  "#382b2b": "#f8e1e1", "#2f2626": "#f6e6e6",
  /* sélection de lignes (bleu) */
  "#eef3fa": "#14263b", "#dbe6f2": "#1e3550", "#b9c6d4": "#4a5d75",
  /* états de la sauvegarde */
  "#9fdcbc": "#2c7a52", "#6f9f88": "#3b7a5b", "#5f8f74": "#4f8a68", "#d08a5c": "#a85d2a",
  /* blanc sur fond vert plein (bouton principal, case cochée) : reste blanc */
  "#ffffff": "#ffffff",
  /* canvas : les six couleurs, un cran plus foncées pour tenir sur fond clair */
  "#c4675c": "#b5584d", "#c98a52": "#b5732c", "#bba453": "#9c8526",
  "#6f9e7c": "#4c875b", "#5f93c4": "#3d78b0", "#8b7fd0": "#6c5fbd",
};

/* Un gris v (0-255). Foncé (fonds, bords) : retourné vers le clair, page #1e1e1e -> #fafafa.
   Clair (textes) : retourné vers le foncé, plus fort, pour garder >= 4,5:1 sur fond clair
   (#8f8f8f, le gris des textes secondaires, devient #696969 : 5,4:1 sur #fafafa). */
const grey = (v) => (v < 104
  ? Math.max(170, Math.min(255, Math.round(250 - (v - 30) * 1.1)))
  : Math.round(20 + (255 - v) * 0.76));

const hex2 = (n) => n.toString(16).padStart(2, "0");
const rgbHex = (r, g, b) => "#" + hex2(r) + hex2(g) + hex2(b);

/* Teinte « Google Docs ». Chaque gris clair calculé
   prend un léger bleu : fonds un cran plus sombres (#fafafa -> #f1f4f8), textes en gris ardoise un peu adouci
   (#2f2f2f -> #3c4043). Le blanc pur (texte sur fond vert, cartes) et le noir des ombres ne bougent pas. */
const tint = (v) => {
  if (v === 255 || v === 0) return [v, v, v];
  if (v >= 200) return [v - 9, v - 6, v - 2];
  if (v < 80) return [v + 13, v + 17, v + 20];
  /* gris moyens (textes discrets) : un cran plus foncés au-dessus de 110, pour garder >= 4,5:1 sur le fond teinté */
  const d = Math.round(v < 110 ? 7 : Math.min(17, 7 + (v - 110) / 2));
  return [v - d, v - d + 3, v - d + 7];
};
const greyHex = (v) => rgbHex(...tint(v));
const greyRgba = (v, a) => { const [r, g, b] = tint(v); return "rgba(" + r + ", " + g + ", " + b + ", " + Math.round(a * 100) / 100 + ")"; };

function tone(c) {
  let m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    const full = "#" + h;
    if (FIXED[full]) return FIXED[full];
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    /* presque gris (ex. #dcddde, le texte principal) : traité comme un gris */
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 4) return greyHex(grey(Math.round((r + g + b) / 3)));
    return c;
  }
  m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (!m) return c;
  const r = +m[1], g = +m[2], b = +m[3];
  const a = m[4] === undefined ? 1 : +m[4];
  const out = (rr, gg, bb, aa) => "rgba(" + rr + ", " + gg + ", " + bb + ", " + Math.round(aa * 100) / 100 + ")";
  if (r === 0 && g === 0 && b === 0) return out(0, 0, 0, a * 0.45);   // ombres, voiles : plus légers
  if (r === 255 && g === 255 && b === 255) return out(0, 0, 0, a);    // filet clair sur sombre -> filet sombre
  if (r === g && g === b) return greyRgba(grey(r), a);
  if (r === 242 && g === 238 && b === 230) return out(30, 30, 30, a); // texte barré sur surlignage
  if ((r === 143 && g === 179 && b === 154) || (r === 127 && g === 169 && b === 141)) return out(63, 111, 83, a); // teintes d'accent
  if (r === 48 && g === 103 && b === 168) return out(48, 103, 168, a * 0.5); // sélection de lignes
  return c;
}

const COLOR_RX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)/g;
const toLight = (cssText) => cssText.replace(COLOR_RX, (x) => tone(x)).replace("color-scheme: dark", "color-scheme: light");
/* Pour les gris déjà écrits en clair (LIGHT_FIX, fond de page, points du canvas) : seulement la teinte. */
export const paper = (c) => c.replace(/#([0-9a-f]{2})\1\1\b/gi, (x, h) => greyHex(parseInt(h, 16)));

/* Nuit, calculée elle aussi depuis le CSS sombre : seuls les gris foncés (fonds, bords, v <= 80) baissent
   de 10 % ; textes et couleurs ne bougent pas. #1e1e1e -> #1b1b1b, le fond mesuré sur Notes. */
const dim = (v) => (v > 0 && v <= 80 ? Math.round(v * 0.9) : v);
const nightTone = (c) => {
  let m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (r === g && g === b) { const v = dim(r); return rgbHex(v, v, v); }
    return c;
  }
  m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (!m || m[1] !== m[2] || m[2] !== m[3]) return c;
  const v = dim(+m[1]);
  return m[4] === undefined ? "rgb(" + v + ", " + v + ", " + v + ")" : "rgba(" + v + ", " + v + ", " + v + ", " + m[4] + ")";
};
const toNight = (cssText) => cssText.replace(COLOR_RX, (x) => nightTone(x));

/* Dynalist : chaque gris d'Onyx devient le gris de theme_dark.css qui joue le même rôle (fond, bord, texte),
   le vert sauge devient son bleu, le surlignage prend ses six couleurs d'étiquette. */
const DYNALIST_GREYS = [ // [jusqu'à ce gris, couleur Dynalist]
  [32, "#181818"], [43, "#262626"], [57, "#343434"], [79, "#444444"], [105, "#5f5f5f"],
  [140, "#838383"], [178, "#a7a7a7"], [214, "#cacaca"], [254, "#eeeeee"],
];
const DYNALIST_FIXED = {
  /* accent : clair en gris de survol, moyen et plein en bleu, fonds en gris */
  "#dcebe1": "#eeeeee", "#a9c7b3": "#cacaca", "#7fa98d": "#0068bf",
  "#47705a": "#008aff", "#528066": "#0068bf", "#2b342f": "#343434", "#35433b": "#343434",
  /* étiquettes de couleur */
  "#5a2a26": "#651f0a", "#5e3d22": "#743b01", "#55491f": "#6f5a02",
  "#2c4a32": "#2a4920", "#26425c": "#10385d", "#403a66": "#403a67",
  /* lignes sélectionnées, repères de dépôt */
  "#eef3fa": "#eeeeee", "#dbe6f2": "#cacaca", "#b9c6d4": "#838383", "#5f93c4": "#0068bf",
  /* états « tout va bien » : Dynalist les écrit en gris */
  "#9fdcbc": "#cacaca", "#6f9f88": "#a7a7a7", "#5f8f74": "#a7a7a7",
};
const DYNALIST_RGB = {
  "143,179,154": () => "#003766",
  "48,103,168": () => "#003766",
  "127,169,141": (a) => "rgba(0, 138, 255, " + a + ")",
  "169,199,179": (a) => "rgba(202, 202, 202, " + a + ")",
  "76,175,125": () => "#444444",
};
const dynalistGrey = (v) => (DYNALIST_GREYS.find(([max]) => v <= max) || [])[1];
const dynalistTone = (c) => {
  let m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    if (DYNALIST_FIXED["#" + h]) return DYNALIST_FIXED["#" + h];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    if (r === 0 || Math.max(r, g, b) - Math.min(r, g, b) > 4) return c;
    return dynalistGrey(r) || c;
  }
  m = c.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/i);
  const known = m && DYNALIST_RGB[m.slice(1, 4).join(",")];
  return known ? known(m[4]) : c;
};
const toDynalist = (cssText) => cssText.replace(COLOR_RX, (x) => dynalistTone(x));

/* Tout le code est écrit en sombre ; ces fonctions le passent au thème choisi. */
const SHEETS = { dark: (cssText) => cssText, night: toNight, light: toLight, dynalist: toDynalist };
const sheetCache = new Map();
export const themed = (cssText) => {
  if (!sheetCache.has(cssText)) sheetCache.set(cssText, {});
  const byTheme = sheetCache.get(cssText);
  return byTheme[THEME] || (byTheme[THEME] = SHEETS[THEME](cssText));
};
/* Couleur écrite en dur dans le JS (étiquettes, canvas). La Nuit garde celles du sombre. */
export const themedColor = (c) => (THEME === "light" ? tone(c) : THEME === "dynalist" ? dynalistTone(c) : c);
const PAGES = { dark: "#1e1e1e", night: "#1b1b1b", light: paper("#fafafa"), dynalist: "#181818" };
export const pageColor = () => PAGES[THEME];
