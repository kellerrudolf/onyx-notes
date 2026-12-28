import React, { useState, useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import {
  Plus, Trash2, Search, ChevronRight, Undo2, X, ChevronsLeft, ChevronsRight,
  PanelLeft, FileText, Folder, FolderOpen, FilePlus, FolderPlus,
  MoreHorizontal, Pencil, CornerDownRight, Command, CheckSquare, Check,
  Download, Upload, Copy, Lock, Unlock, Minus, Table,
  RotateCcw, FileUp, ZoomIn, StickyNote,
  Pin, PinOff, GripVertical, ArrowUp, ArrowDown,
  ImagePlus, ExternalLink, Strikethrough, Settings, Home,
  LayoutDashboard, Sun, Moon, MoonStar, List, Kanban, Menu as MenuIcon,
} from "lucide-react";
import { readNotes, writeNotes, saveImage, imageUrl } from "./storage";
import Canvas from "./Canvas";
import TableView, { tableText } from "./Table";
import BoardView, { toBoard, boardNeedsCols } from "./Board";
import { getTheme, setTheme, themed, pageColor, paper } from "./theme";

/* Thème au choix (Réglages), retenu sur l'appareil. Chaque feuille est calculée une fois depuis la sombre
   (theme.js) ; LIGHT_FIX et DYNALIST_FIX corrigent ce que le calcul seul ne donne pas. */
let LIGHT = getTheme() === "light";
const LIGHT_FIX = `
.row.packedrow button.gfold:hover { color: var(--accent-hi); }
.topbar { background: #ededed; border-top-color: #e0e0e0; box-shadow: inset 0 -1px 0 #e0e0e0; }
.topbar.notabs { background: #fafafa; border-top-color: transparent; }
.tab:hover { background: #e2e2e2; }
.sidebar { background: #ededed; border-right-color: #e0e0e0; }
.sbactions button:hover { background: #e2e2e2; }
.sbsep { background: #d4d4d4; }
.sbrow:hover { background: #e4e4e4; }
.sbrow.on { background: #fafafa; }
.onyx.docked .topbar:not(.notabs)::after { background: radial-gradient(circle at 100% 100%, transparent 15.6px, #e0e0e0 16.1px, #e0e0e0 16.9px, #ededed 17.4px); }
.onyx.docked .topbar:not(.notabs)::before { background: #e0e0e0; }
.onyx.docked .tab.on:first-child { box-shadow: inset 1px 0 0 #e0e0e0; }
`;
/* Dynalist : les couleurs seulement, ni police ni formes. Valeurs de son theme_dark.css. */
const DYNALIST_FIX = `
.topbar, .topbar.notabs { background: #1a1a1a; }
.tab:hover { background: #262626; }
.tab.on { background: #343434; }
.tab.on::before { background: radial-gradient(circle at 0 0, transparent 13.5px, #343434 14px); }
.tab.on::after { background: radial-gradient(circle at 100% 0, transparent 13.5px, #343434 14px); }
.onyx.docked .topbar:not(.notabs)::after { background: radial-gradient(circle at 100% 100%, transparent 15.6px, #262626 16.1px, #262626 16.9px, #1a1a1a 17.4px); }
.hamburger.lockon, .sbmenu .themeon { color: #008aff; }
.sbmain { color: #cacaca; }
.sbmain svg, .sbrow.on svg { color: #a7a7a7; }
.sbrow:hover { background: #003766; }
.sbrow:hover .sbmain, .sbrow:hover .sbname { color: #eeeeee; }
.sbrow.on { background: #343434; box-shadow: none; }
.sbmenulabel, .tagchip span { color: #838383; }
.sbmenu, .rowmenu, .modal, .switcher, .toast { background: #181818; border-color: #444444; }
.sbmenu button:hover, .sbmenu .del:hover, .rowmenu > button:hover,
.rowmenu > button.rmdel:hover, .rowmenu > button.rmdel:active { background: #003766; color: #eeeeee; }
.modalwrap:not(.imgview) { background: rgba(255, 255, 255, .3); }
.swrow svg, .swsub { color: #a7a7a7; }
.mbtn { background: #181818; border-color: #444444; color: #cacaca; }
.mbtn:hover { background: #262626; }
.mbtn.primary { background: #008aff; border-color: #008aff; color: #fdfdfd; }
.mbtn.primary:hover { background: #0068bf; }
.kids { border-left-color: #444444; }
.notearea, .titlenote { color: #cacaca; }
.bullet span { background: #a7a7a7; }
.bullet:hover span { box-shadow: 0 0 0 4px #343434; }
.ckb, .ckb.on { background: #343434; border-color: #444444; color: #a7a7a7; }
.tagchip { background: rgba(0, 55, 102, .25); border-color: transparent; color: #a7a7a7; }
.tagchip.on { background: #003766; color: #eeeeee; }
.blank::before { filter: grayscale(1); }
`;
const themeCss = () => themed(css) + (LIGHT ? paper(LIGHT_FIX) : getTheme() === "dynalist" ? DYNALIST_FIX : "");
/* barre d'état du téléphone et fond de page, hors de React */
const paintChrome = () => {
  try {
    const bg = pageColor();
    document.body.style.background = bg;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", bg);
    document.documentElement.style.colorScheme = LIGHT ? "light" : "dark";
  } catch (e) {}
};
paintChrome();

const TAG_RX = /#[\p{L}\p{N}_-]+/gu;
const DEFAULT_SETTINGS = { hideDone: false, locked: false, sbOpen: false };
/* au-delà de ce seuil le panneau se cale à côté du texte au lieu de le recouvrir */
const DOCK_MQ = "(min-width: 900px)";
/* ordi à la souris : le ☰ apparaît au survol de chaque ligne et son menu s'ouvre dessous (façon Dynalist).
   Au doigt : le ☰ est au bout de la ligne active et son menu monte du bas, avec indenter / désindenter /
   note en plus (un clavier de téléphone n'a ni Tab ni Shift+Entrée). La pilule n'existe plus. */
const DESK_MQ = "(hover: hover) and (min-width: 900px)";
/* Fond de l'écran d'accueil : un relief en courbes de niveau sur tout l'écran, effacé au centre. Calculé une fois, en SVG :
   un relief lisse (bruit à trois échelles), ses lignes de niveau suivies case par case (marching
   squares), puis tracées en courbes de Bézier. Deux lignes de niveau ne se croisent jamais. */
const TOPO_PATHS = (() => {
  const W = 1600, HT = 1000, S = 8, LEVELS = 24, nx = W / S, ny = Math.ceil(HT / S);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octs = [[3, 1], [6, 0.32], [12, 0.08]].map(([n, a]) => ({ n, a, g: Array.from({ length: (n + 3) * (n + 3) }, rnd) }));
  const sm = (t) => t * t * (3 - 2 * t);
  const z = (x, y) => {
    let v = 0;
    for (const o of octs) {
      const fx = (x / W) * o.n, fy = (y / W) * o.n, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
      const at = (a, b) => o.g[(b + 1) * (o.n + 3) + a + 1];
      v += o.a * ((at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty);
    }
    return v;
  };
  const v = [];
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= ny; j++) { v[j] = []; for (let i = 0; i <= nx; i++) { const h = z(i * S, j * S); v[j][i] = h; if (h < lo) lo = h; if (h > hi) hi = h; } }
  const f = (n) => n.toFixed(1);
  let out = "";
  for (let L = 1; L < LEVELS; L++) {
    const t = lo + ((hi - lo) * L) / LEVELS, adj = new Map(), pos = new Map();
    /* un point par arête de case traversée ; clé : arête horizontale ou verticale */
    const cross = (key, x1, y1, h1, x2, y2, h2) => {
      if (!pos.has(key)) { const k = (t - h1) / (h2 - h1); pos.set(key, [x1 + (x2 - x1) * k, y1 + (y2 - y1) * k]); }
      return key;
    };
    const link = (a, b) => { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); };
    const HK = (i, j) => j * (nx + 1) + i, VK = (i, j) => (ny + 1) * (nx + 1) + j * (nx + 1) + i;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = v[j][i], b = v[j][i + 1], c = v[j + 1][i + 1], e = v[j + 1][i], x = i * S, y = j * S, E = [];
      if ((a < t) !== (b < t)) E.push(cross(HK(i, j), x, y, a, x + S, y, b));
      if ((b < t) !== (c < t)) E.push(cross(VK(i + 1, j), x + S, y, b, x + S, y + S, c));
      if ((e < t) !== (c < t)) E.push(cross(HK(i, j + 1), x, y + S, e, x + S, y + S, c));
      if ((a < t) !== (e < t)) E.push(cross(VK(i, j), x, y, a, x, y + S, e));
      if (E.length === 2) link(E[0], E[1]);
      else if (E.length === 4) {
        /* col (deux lignes dans la case) : le centre décide qui se relie à qui */
        if (((a + b + c + e) / 4 < t) === (a < t)) { link(E[0], E[1]); link(E[2], E[3]); } else { link(E[3], E[0]); link(E[1], E[2]); }
      }
    }
    const used = new Set();
    const walk = (start) => {
      const ch = [start]; used.add(start);
      let prev = -1, cur = start;
      for (;;) {
        const nxt = adj.get(cur).find((k) => k !== prev && !used.has(k));
        if (nxt === undefined) break;
        used.add(nxt); ch.push(nxt); prev = cur; cur = nxt;
      }
      const closed = ch.length > 2 && adj.get(cur).includes(start);
      /* un point sur deux suffit, la Bézier fait le reste */
      const P = ch.filter((_, n) => n % 2 === 0 || n === ch.length - 1).map((k) => pos.get(k));
      if (P.length < 3) return;
      const N = P.length, g = (n) => (closed ? P[(n + N) % N] : P[Math.max(0, Math.min(N - 1, n))]);
      let d = `M${f(P[0][0])} ${f(P[0][1])}`;
      for (let n = 0; n < (closed ? N : N - 1); n++) {
        const p0 = g(n - 1), p1 = g(n), p2 = g(n + 1), p3 = g(n + 2);
        d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
      }
      out += d + (closed ? "Z" : "");
    };
    for (const [k, l] of adj) if (l.length === 1 && !used.has(k)) walk(k); // lignes qui sortent du cadre
    for (const k of adj.keys()) if (!used.has(k)) walk(k); // boucles fermées
  }
  return out;
})();
const topoCache = {};
const topoBg = (light) => {
  const key = light ? "l" : "d";
  const op = light ? 0.15 : 0.11;
  return topoCache[key] || (topoCache[key] = "url(\"data:image/svg+xml;utf8," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><path fill="none" stroke-width="1.1" stroke-linecap="round" stroke="${light ? "rgb(71,112,90)" : "rgb(169,199,179)"}" stroke-opacity="${op}" d="${TOPO_PATHS}"/></svg>`
  ) + "\")");
};
const SB_KEY = "onyx-sidebar"; // panneau ouvert ("1") ou fermé ("0"), propre à ce navigateur
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
/* Liens : une ligne est un <textarea>, rien n'y est cliquable. On relève donc les adresses du
   texte et on les propose en boutons sous la ligne. Le texte, lui, n'est jamais modifié. */
const URL_RX = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const linksOf = (text) => {
  if (!text || (text.indexOf("http") < 0 && text.indexOf("www.") < 0)) return [];
  const out = [];
  (text.match(URL_RX) || []).forEach((raw) => {
    const clean = raw.replace(/[.,;:!?)\]}]+$/, "");
    const href = /^www\./i.test(clean) ? "https://" + clean : clean;
    try {
      const u = new URL(href);
      if (!out.some((l) => l.href === u.href)) out.push({ href: u.href, host: u.hostname.replace(/^www\./, "") });
    } catch (e) {}
  });
  return out.slice(0, 6);
};

/* Une image de ligne. Le chemin vient des notes, le fichier du navigateur. */
function OnyxImg({ path, className, alt }) {
  const [src, setSrc] = useState(null);
  const [ko, setKo] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null); setKo(false);
    imageUrl(path).then((u) => { if (alive) setSrc(u); }).catch(() => { if (alive) setKo(true); });
    return () => { alive = false; };
  }, [path]);
  if (ko) return <span className={className + " imgko"}>Image absente de ce navigateur</span>;
  if (!src) return <span className={className + " imgwait"} />;
  return <img className={className} src={src} alt={alt || ""} draggable={false} />;
}

/* Remesurer une zone passe par une hauteur nulle : la page raccourcit un instant. Avec un long pavé à l'écran
   et la page descendue, le navigateur remontait alors au début du pavé sans jamais redescendre.
   On remet donc la position de la page telle qu'elle était avant la mesure.
   Seulement pour les <textarea> : un <input> (titre du canvas) s'écrase à 8 px et y reste. */
const grow = (el) => {
  if (!el || el.tagName !== "TEXTAREA") return;
  const y = window.scrollY;
  el.style.height = "0px";
  el.style.height = el.scrollHeight + "px";
  if (window.scrollY !== y) window.scrollTo(0, y);
};

/* Note au repos : un tiret devant chaque ligne, à la place de la barre verticale.
   Les tirets sont seulement dessinés : le texte de la note n'est pas modifié.
   Tirets aussi pendant la saisie (voir NoteLines plus bas). */
/* Date de dernière modification d'un document : `mtime` (ms) est posé sur le
   document à chaque vraie modification (texte, note, tableau, canvas), pas quand on replie une ligne.
   Absent = jamais modifié depuis cette fonction : rien ne s'affiche (on ne peut pas deviner les anciennes dates). */
const MT_DAY = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : null;
const MT_HOUR = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }) : null;
function Mtime({ at }) {
  if (!at || !MT_DAY) return null;
  const d = new Date(at);
  return <div className="mtime">{MT_DAY.format(d) + " à " + MT_HOUR.format(d)}</div>;
}

/* En saisie (`ghost`), une copie invisible du texte passe SOUS le <textarea> transparent : mêmes largeur,
   police et retours à la ligne, donc ses tirets tombent pile en face de chaque ligne tapée, vide comprise. */
function NoteLines({ text, className, onOpen, ghost }) {
  return (
    <div className={className + " notedisp" + (ghost ? " noteghost" : "")} onClick={onOpen} aria-hidden={ghost || undefined}>
      {text.split("\n").map((l, i) => (
        <div className="nline" key={i}>
          {l || ghost ? <><span className="ndash">–</span><span className="ntxt">{l || " "}</span></> : <span className="ntxt">{" "}</span>}
        </div>
      ))}
    </div>
  );
}

function makeDoc(title) {
  const rootId = uid();
  const firstId = uid();
  /* Un nouveau doc naît avec une premiere ligne vide, deja prete (facon Dynalist) : on tape
     directement son premier item sans passer par le titre. newDoc y place le curseur. */
  return {
    rootId,
    items: {
      [rootId]: { id: rootId, text: title, note: "", children: [firstId], collapsed: false },
      [firstId]: { id: firstId, text: "", note: "", children: [], collapsed: false },
    },
  };
}

/* Un doc sans `kind` est un outliner (tous les docs existants) : pas de migration à faire. */
function makeTable(title) {
  return {
    kind: "table",
    title: title || "",
    cols: [{ id: uid(), name: "Nom" }, { id: uid(), name: "Valeur" }],
    rows: [{ id: uid(), cells: {} }],
  };
}

/* Canvas : cartes, images et cadres posés librement, reliés par des flèches. Comme le tableau, il n'a
   pas d'`items` : tout code qui lit `doc.items` passe par `outl(doc)`. Détail dans Canvas.jsx. */
function makeCanvas(title) {
  return { kind: "canvas", title: title || "", nodes: [], edges: [] };
}

/* outliner = document sans `kind`. Tableau et canvas n'ont ni `items` ni `rootId`. */
const outl = (d) => !!d && !d.kind;

/* icône d'un document dans le panneau, les onglets, les épinglés */
const DocIcon = ({ d, size }) => (
  d && d.kind === "table" ? (d.view === "board" ? <Kanban size={size} /> : <Table size={size} />)
    : d && d.kind === "canvas" ? <LayoutDashboard size={size} />
    : <FileText size={size} />
);

function buildSeedDoc() {
  const items = {};
  const node = (text, note = "", children = [], extra = {}) => {
    const id = uid();
    items[id] = { id, text, note, children: children.map((c) => c.id), collapsed: false, ...extra };
    return items[id];
  };
  /* Page d'utilisation, affichée à la première visite.
     Chaque ligne décrit ce qui existe vraiment, sur ordinateur ET sur téléphone. À tenir à jour. */
  const write = node("Écrire", "", [
    node("Entrée crée une nouvelle ligne. Au milieu d'un texte, elle coupe la ligne en deux."),
    node("Retour arrière au début d'une ligne la colle à celle du dessus."),
    node("Une ligne peut avoir une note, en gris, comme celle-ci.", "Sur ordinateur : Maj+Entrée. Sur téléphone : ☰ puis Note.\nChaque ligne de la note commence par un tiret, comme une petite liste."),
    node("Un mot avec # devient un tag, comme #exemple : touche-le en haut du document pour ne voir que ses lignes."),
    node("Une adresse web dans le texte devient un bouton sous la ligne : https://kellerrudolf.github.io/onyx-notes/"),
  ]);
  const organize = node("Organiser", "", [
    node("Indenter une ligne la range sous celle du dessus.", "Sur ordinateur : Tab, et Maj+Tab pour la ressortir. Sur téléphone : ☰ puis Indenter ou Désindenter.", [
      node("Comme cette sous-ligne."),
    ]),
    node("Le − à gauche d'une ligne replie ses sous-lignes, le + les affiche à nouveau.", "Sur ordinateur, il apparaît au survol."),
    node("Clique ou touche une puce pour entrer dans la ligne et ne voir qu'elle. Le chemin en haut te ramène."),
    node("Maintiens une puce et fais-la glisser pour déplacer la ligne.", "Sur ordinateur : Alt+↑ et Alt+↓ aussi."),
  ]);
  const menu = node("Le menu ☰ d'une ligne", "Sur ordinateur : passe la souris sur une ligne, le ☰ apparaît à gauche. Sur téléphone : touche une ligne, le ☰ apparaît au bout.", [
    node("Surligner une ligne d'une couleur, comme celle-ci.", "", [], { color: 4 }),
    node("Barrer une ligne terminée, comme celle-ci.", "Sur ordinateur : Ctrl+Entrée.", [], { checked: true, nobox: true }),
    node("Ajouter une case à cocher, comme ici.", "", [], { checked: false }),
    node("Ajouter une image à une ligne."),
    node("Supprimer une ligne avec ses sous-lignes.", "Sur ordinateur : Ctrl+Maj+Retour arrière, et Ctrl+Z pour annuler. Sur téléphone, c'est définitif."),
  ]);
  const docs = node("Tes documents", "Le bouton tout en haut à gauche ouvre le panneau (Ctrl+B sur ordinateur).", [
    node("En haut du panneau : accueil, nouveau document, dossier, tableau, canvas et réglages."),
    node("Le ••• d'un document : renommer, épingler en haut du panneau, déplacer dans un dossier, supprimer.", "Un document supprimé va dans la corbeille, en bas du panneau : tu peux le récupérer."),
    node("Un tableau peut aussi s'afficher en Kanban, avec l'onglet sous son titre."),
    node("Un canvas est une grande page libre, avec des cartes à placer.", "Il se crée et se modifie sur ordinateur. Sur téléphone, il se regarde."),
    node("Ctrl+K (le bouton ⌘ sur téléphone) cherche dans tous tes documents et t'y emmène."),
  ]);
  const good = node("Bon à savoir", "", [
    node("Tout s'enregistre tout seul, dans ce navigateur et nulle part ailleurs.", "Pas de compte. Tes notes ne passent pas d'un appareil à l'autre, et si tu effaces les données du navigateur, elles partent avec."),
    node("Au-dessus du titre d'un document : la date et l'heure de sa dernière modification.", "Elle apparaît dès ta première modification."),
    node("Ctrl+Z annule et Ctrl+Maj+Z rétablit, sur tout (⌘ sur Mac)."),
    node("Le cadenas en haut passe en lecture seule : rien ne se modifie par erreur.", "Pratique sur téléphone : le clavier ne s'ouvre plus."),
    node("La roue crantée : thème clair, exporter et importer tes notes.", "Exporte-les de temps en temps : c'est ta sauvegarde. Les images n'y sont pas."),
  ]);
  const yours = node("À toi", "Efface tout ce qui précède quand tu n'en as plus besoin.", [
    node("Projets", "", [node("Idée de projet", "", [node("Première étape")])]),
    node("Inbox"),
  ]);
  const root = node(
    "Bienvenue sur Onyx",
    "La mécanique de Dynalist, l'esthétique d'Obsidian. Lis cette page une fois, puis fais-en ce que tu veux.",
    [write, organize, menu, docs, good, yours]
  );
  return { rootId: root.id, items };
}

function buildSeed() {
  const docId = uid();
  return {
    v: 2,
    settings: DEFAULT_SETTINGS,
    sidebar: { order: [docId], nodes: { [docId]: { id: docId, type: "doc", children: [] } } },
    docs: { [docId]: buildSeedDoc() },
    trash: [],
    tabs: [docId],
    activeDoc: docId,
  };
}

/* onglets : liste de docId ouverts. Absente des sauvegardes d'avant les onglets → on repart du doc actif.
   `activeDoc` null (aucun document) → aucun onglet. */
function fixTabs(raw, docs, activeDoc) {
  const t = (Array.isArray(raw) ? raw : []).filter((id) => docs[id]);
  if (!activeDoc) return t; // écran d'accueil : les onglets restent, aucun n'est actif
  return t.includes(activeDoc) ? t : [...t, activeDoc];
}

/* premier document de l'arbre, dans l'ordre d'affichage. null si l'arbre n'en contient aucun :
   zéro document est un état valide (comme un coffre Obsidian vide) → `activeDoc: null`. */
function firstDocId(sidebar, docs) {
  const walk = (ids) => {
    for (const i of ids || []) {
      const n = sidebar.nodes[i];
      if (!n) continue;
      if (n.type === "doc") { if (docs[i]) return i; continue; }
      const f = walk(n.children);
      if (f) return f;
    }
    return null;
  };
  return walk(sidebar.order);
}

function migrate(raw) {
  if (!raw) return null;
  if (raw.v === 2 && raw.docs && raw.sidebar && raw.sidebar.nodes && Array.isArray(raw.sidebar.order)) {
    /* activeDoc pointant sur un document disparu : on retombe sur le premier de l'arbre,
       et sur null s'il n'y en a plus aucun — surtout pas de reseed, ce serait perdre les notes.
       `activeDoc: null` enregistré tel quel = écran d'accueil choisi (bouton maison) : on le garde. */
    const activeDoc = raw.activeDoc === null ? null
      : raw.docs[raw.activeDoc] ? raw.activeDoc : firstDocId(raw.sidebar, raw.docs);
    /* un canvas sans ses listes (ne devrait pas arriver) les reçoit vides plutôt que de planter */
    let docs = raw.docs;
    for (const [id, d] of Object.entries(raw.docs)) {
      if (d && d.kind === "canvas" && (!Array.isArray(d.nodes) || !Array.isArray(d.edges))) {
        if (docs === raw.docs) docs = { ...raw.docs };
        docs[id] = { ...d, nodes: Array.isArray(d.nodes) ? d.nodes : [], edges: Array.isArray(d.edges) ? d.edges : [] };
      }
    }
    return {
      ...raw,
      docs,
      settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
      trash: raw.trash || [], // sauvegardes d'avant la corbeille
      activeDoc: activeDoc || null,
      tabs: fixTabs(raw.tabs, raw.docs, activeDoc),
    };
  }
  if (raw.items && raw.rootId && raw.items[raw.rootId]) {
    const docId = uid();
    return {
      v: 2,
      settings: DEFAULT_SETTINGS,
      sidebar: { order: [docId], nodes: { [docId]: { id: docId, type: "doc", children: [] } } },
      docs: { [docId]: { rootId: raw.rootId, items: raw.items } },
      trash: [],
      tabs: [docId],
      activeDoc: docId,
    };
  }
  return null;
}

/* CSV -> lignes de cellules. Écrit à la main parce qu'un vrai CSV (export Notion, Excel, Sheets)
   a des guillemets, des virgules et des sauts de ligne DANS les cellules : un simple split casse.
   Le séparateur est deviné sur la première ligne : virgule (Notion), point-virgule (Excel en
   français) ou tabulation. */
function parseCsv(src) {
  const text = (src || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  let sep = ",";
  {
    const count = { ",": 0, ";": 0, "\t": 0 };
    let q = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '"') q = !q;
      else if (!q && ch === "\n") break;
      else if (!q && count[ch] !== undefined) count[ch] += 1;
    }
    if (count[";"] > count[sep]) sep = ";";
    if (count["\t"] > count[sep]) sep = "\t";
  }
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  /* une cellule de tableau Onyx tient sur une ligne : les sauts de ligne deviennent des espaces */
  return rows
    .map((r) => r.map((c) => c.replace(/\s*\n\s*/g, " ").trim()))
    .filter((r) => r.some((c) => c !== ""));
}

const cleanFile = (s) => (s || "onyx").replace(/[\/\\:*?"<>|]/g, "-").slice(0, 60);

/* Markdown (ou texte indenté) -> arbre d'items.
   Un seul parseur pour l'import de .md et pour le collage multi-lignes. */
function parseOutline(src) {
  const rootId = uid();
  const items = { [rootId]: { id: rootId, text: "", note: "", children: [], collapsed: false } };
  const stack = [rootId]; // stack[d] = parent pour la profondeur d
  let last = null;

  /* ~~texte~~ sur toute la ligne = ligne barrée sans case (c'est ainsi que Dynalist l'écrit) */
  const STRIKE_RX = /^~~(.+)~~$/;
  const add = (depth, rawText, checked) => {
    let text = rawText;
    let nobox;
    const st = checked === undefined ? text.match(STRIKE_RX) : null;
    if (st) { text = st[1].trim(); checked = true; nobox = true; }
    const d = Math.max(0, Math.min(depth, stack.length - 1)); // interdit de sauter un niveau
    const pid = stack[d];
    const id = uid();
    items[id] = {
      id, text, note: "", children: [], collapsed: false,
      ...(checked === undefined ? {} : { checked }),
      ...(nobox ? { nobox: true } : {}),
    };
    items[pid].children.push(id);
    stack.length = d + 1;
    stack.push(id);
    last = id;
    return id;
  };

  const H_RX = /^(#{1,6})\s+(.*)$/;
  const LI_RX = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;
  const lines = src.replace(/\r\n?/g, "\n").split("\n").map((raw) => raw.replace(/\t/g, "  "));

  /* Texte sans puces (copie depuis Dynalist, Notes, un mail…) : le retrait porte la hiérarchie.
     Son pas n'est pas connu d'avance (2, 4 espaces, une tabulation) : c'est le plus petit retrait. */
  let step = 0;
  lines.forEach((l) => {
    if (!l.trim() || H_RX.test(l) || LI_RX.test(l)) return;
    const n = l.length - l.trimStart().length;
    if (n > 0 && (!step || n < step)) step = n;
  });

  let base = 0; // profondeur des enfants du dernier titre
  let lastMd = false; // le dernier item vient-il d'une puce ou d'un titre Markdown ?
  for (const line of lines) {
    if (!line.trim()) { last = null; continue; }

    const h = line.match(H_RX);
    if (h) { add(h[1].length - 1, h[2].trim()); base = h[1].length; lastMd = true; continue; }

    const li = line.match(LI_RX);
    if (li) {
      let t = li[2];
      let checked;
      const cb = t.match(/^\[([ xX])\]\s*(.*)$/);
      if (cb) { checked = cb[1].toLowerCase() === "x"; t = cb[2]; }
      add(base + Math.floor(li[1].length / 2), t.trim(), checked);
      lastMd = true;
      continue;
    }

    /* Ligne de prose. Sous une puce ou un titre Markdown, c'est sa note. Sous une autre ligne de
       prose, c'est une ligne à part entière : sans ça, un collage de lignes sans puces (Dynalist)
       voyait une ligne sur deux avalée en note de la précédente. */
    const plain = line.trim();
    if (last && lastMd && !items[last].note) { items[last].note = plain; continue; }
    const indent = line.length - line.trimStart().length;
    add(base + (step ? Math.round(indent / step) : 0), plain);
    lastMd = false;
  }
  return { rootId, items };
}

/* Presse-papiers « enrichi » -> arbre d'items.
   Dynalist (comme la plupart des apps) copie deux versions : un texte brut à plat, sans retraits,
   et du HTML en listes imbriquées (<ul><li>). La hiérarchie n'existe donc QUE dans le HTML ; une
   ligne barrée y est un <del>. Vérifié sur un vrai presse-papiers Dynalist. */
function parseHtmlList(html) {
  let body;
  try { body = new DOMParser().parseFromString(html, "text/html").body; } catch (e) { return null; }
  if (!body) return null;
  const rootId = uid();
  const items = { [rootId]: { id: rootId, text: "", note: "", children: [], collapsed: false } };
  const mk = (pid, text, extra) => {
    const id = uid();
    items[id] = { id, text, note: "", children: [], collapsed: false, ...(extra || {}) };
    items[pid].children.push(id);
    return id;
  };
  const isList = (n) => n.nodeType === 1 && (n.tagName === "UL" || n.tagName === "OL");

  /* texte propre du <li>, sans ses sous-listes. Après un saut de ligne : la note. Un lien dont
     l'adresse n'apparaît pas dans son texte la garde, sinon elle serait perdue. */
  const ownText = (li) => {
    let main = "";
    let note = "";
    let inNote = false;
    const put = (t) => { if (inNote) note += t; else main += t; };
    const walk = (n) => {
      if (n.nodeType === 3) { put(n.nodeValue); return; }
      if (n.nodeType !== 1 || isList(n) || n.tagName === "INPUT") return;
      if (n.tagName === "BR") { if (inNote) note += "\n"; inNote = true; return; }
      n.childNodes.forEach(walk);
      if (n.tagName === "A") {
        const href = n.getAttribute("href") || "";
        if (/^https?:/i.test(href) && (main + note).indexOf(href) < 0) put(" " + href);
      }
    };
    li.childNodes.forEach(walk);
    return {
      main: main.replace(/\s+/g, " ").trim(),
      note: note.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"),
    };
  };

  const walkList = (list, pid) => {
    [...list.children].forEach((li) => {
      if (isList(li)) { // liste posée directement dans une liste : elle appartient à l'item précédent
        const kids = items[pid].children;
        walkList(li, kids.length ? kids[kids.length - 1] : pid);
        return;
      }
      if (li.tagName !== "LI") return;
      const { main, note } = ownText(li);
      const extra = {};
      const box = [...li.querySelectorAll("input[type=checkbox]")].find((x) => x.closest("li") === li);
      const struck = [...li.querySelectorAll("del, s, strike")].find((x) => x.closest("li") === li);
      if (box) extra.checked = box.hasAttribute("checked") || box.checked === true;
      else if (struck && main && struck.textContent.replace(/\s+/g, " ").trim() === main) { extra.checked = true; extra.nobox = true; }
      const id = mk(pid, main, extra);
      if (note) items[id].note = note;
      [...li.querySelectorAll("ul, ol")].filter((l) => l.parentElement.closest("li") === li).forEach((sub) => walkList(sub, id));
    });
  };

  const top = (n) => {
    if (n.nodeType !== 1 && n.nodeType !== 3) return; // commentaires (<!--StartFragment-->) : pas du texte
    if (isList(n)) { walkList(n, rootId); return; }
    if (n.nodeType === 1 && n.querySelector("ul, ol")) { n.childNodes.forEach(top); return; }
    const t = (n.textContent || "").trim();
    if (t) t.split(/\n+/).forEach((l) => { if (l.trim()) mk(rootId, l.replace(/\s+/g, " ").trim()); });
  };
  body.childNodes.forEach(top);
  return { rootId, items };
}

export default function OnyxOutliner() {
  const [data, setData] = useState(null);
  const [zoomId, setZoomId] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [noteEditId, setNoteEditId] = useState(null);
  const [query, setQuery] = useState("");
  const [saveState, setSaveState] = useState("saved");
  const [undo, setUndo] = useState(null);
  const [isDock, setIsDock] = useState(
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(DOCK_MQ).matches : false)
  );
  /* écran tactile sans souris (téléphone) : le canvas s'y regarde et s'y parcourt, il ne s'y modifie pas */
  const [touchOnly] = useState(
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(hover: none)").matches : false)
  );
  const [cvFocus, setCvFocus] = useState(null); // carte à centrer, demandée par ⌘K
  const [theme, setThemeState] = useState(getTheme());
  const light = theme === "light";
  const pickTheme = (t) => {
    setTheme(t);
    LIGHT = t === "light";
    paintChrome();
    setThemeState(t);
  };
  const [menuId, setMenuId] = useState(null);
  const [movePickId, setMovePickId] = useState(null);
  const [renameId, setRenameId] = useState(null);
  const [renameVal, setRenameVal] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [swQ, setSwQ] = useState("");
  const [swIdx, setSwIdx] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState("json");
  const [copied, setCopied] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [viewImg, setViewImg] = useState(null); // { id, path } : image ouverte en grand
  const [acctOpen, setAcctOpen] = useState(false); // menu réglages du panneau (export, import, thème)
  const acctRef = useRef(null), acctBtnRef = useRef(null);
  /* le menu réglages se ferme quand on appuie ailleurs ; la roue, elle, le
     referme déjà toute seule */
  useEffect(() => {
    if (!acctOpen) return;
    const close = (e) => {
      if (acctRef.current?.contains(e.target) || acctBtnRef.current?.contains(e.target)) return;
      setAcctOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [acctOpen]);
  const [foldAnim, setFoldAnim] = useState(null); // { id, dir } : branche en train de s'ouvrir / se fermer
  const foldTimer = useRef(null);
  const tabbarRef = useRef(null);
  const tdrag = useRef(null); // glisser d'onglet en cours
  const tabClickBlock = useRef(false);
  const dropLineRef = useRef(null); // trait qui montre où la ligne glissée va se poser
  const ldrag = useRef(null); // glisser de ligne en cours
  const bulletClickBlock = useRef(false);
  const sbClickBlock = useRef(false);
  const picRef = useRef(null);
  const [importVal, setImportVal] = useState("");
  const [importErr, setImportErr] = useState(false);
  /* menu ☰ d'une ligne : { id, x, y, top }. Sur ordi il s'ouvre sous le ☰ ; au doigt, en bas de l'écran. */
  const [rowMenu, setRowMenu] = useState(null);
  const [deskMouse, setDeskMouse] = useState(
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(DESK_MQ).matches : false)
  );
  const picFor = useRef(null); // ligne visée par « Ajouter une image » depuis le menu ☰
  /* panneau ouvert ou fermé : propre à ce navigateur et écrit tout de suite. */
  const [sbOpen, setSbRaw] = useState(() => {
    try { return localStorage.getItem(SB_KEY) === "1"; } catch (e) { return false; }
  });
  const [flash, setFlash] = useState(false);
  const [sel, setSel] = useState([]);        // sélection de lignes entières
  const [dragSel, setDragSel] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  /* panneau : nœud sélectionné pour être déplacé (chemin sans glisser — le seul viable sur téléphone) */
  const [pickId, setPickId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropHint, setDropHint] = useState(null); // { id, pos: "before" | "after" | "in" }
  const sbDrag = useRef(null);   // { id, x0, y0, active }
  const sbDrop = useRef(null);   // { parent, before }
  const rowEls = useRef({});
  const treeRef = useRef(null);
  const flashTimer = useRef(null);
  const tableApi = useRef(null); // le tableau (Table.jsx) : focusFirst() depuis le titre
  const dragFrom = useRef(null);
  const dragging = useRef(false);
  const fileRef = useRef(null);
  const refs = useRef({});
  const exportRef = useRef(null);
  const focusReq = useRef(null);
  const saveTimer = useRef(null);
  const undoTimer = useRef(null);
  const zoomMem = useRef({});
  const loaded = useRef(false);
  const hist = useRef({ past: [], future: [] });
  const lastPush = useRef(0);
  const dataRef = useRef(null); // l'état courant, lisible depuis un callback async
  const savedBody = useRef(null); // le JSON que cet onglet a lu ou écrit en dernier

  const doc = data ? data.docs[data.activeDoc] : null;
  const isTable = !!(doc && doc.kind === "table");
  const isCanvas = !!(doc && doc.kind === "canvas");
  /* un outliner : ni tableau ni canvas. Tout ce qui touche aux lignes est gardé par ça. */
  const isOutline = outl(doc);
  /* undefined pour un tableau ou un canvas : tous les useMemo de l'outliner sont gardés par `if (!items)` */
  const items = doc ? doc.items : null;
  /* Plus de « Masquer les faits » : les lignes cochées sont toujours affichées,
     même si l'ancien réglage settings.hideDone vaut encore true dans les données. */
  const hideDone = false;
  const locked = !!(data && data.settings && data.settings.locked);
  /* ancré = ouvert sur grand écran : le panneau pousse le texte, pas de voile, l'édition reste possible */
  const docked = sbOpen && isDock;
  const hasDocs = !!data && Object.keys(data.docs).length > 0;

  const setSbOpen = (v) => setSbRaw((o) => {
    const next = !!(typeof v === "function" ? v(o) : v);
    try { localStorage.setItem(SB_KEY, next ? "1" : "0"); } catch (e) {}
    return next;
  });
  /* choisir un doc referme le panneau sur mobile (il recouvre le texte), le laisse ouvert quand il est ancré */
  const closeSbOverlay = () => { if (!isDock) setSbOpen(false); };

  /* ---------- history (undo/redo global) ---------- */
  const pushHistory = (force) => {
    const now = Date.now();
    if (!force && now - lastPush.current < 800) return;
    hist.current.past.push(data);
    if (hist.current.past.length > 100) hist.current.past.shift();
    hist.current.future = [];
    lastPush.current = force ? 0 : now;
  };

  const applyData = (d) => {
    setData(d);
    const dd = d.docs[d.activeDoc];
    if (!dd) { setZoomId(null); setActiveId(null); setNoteEditId(null); return; } // retour à l'espace vide
    if (!outl(dd)) setZoomId(null);
    else if (!dd.items[zoomId]) setZoomId(dd.rootId);
    setActiveId(null);
    setNoteEditId(null);
  };

  const undoGlobal = () => {
    const h = hist.current;
    if (!h.past.length) return;
    const prev = h.past.pop();
    h.future.push(data);
    applyData(prev);
    setUndo(null);
  };

  const redoGlobal = () => {
    const h = hist.current;
    if (!h.future.length) return;
    const nxt = h.future.pop();
    h.past.push(data);
    applyData(nxt);
  };

  /* ---------- load / save ---------- */
  const save = () => {
    try {
      const body = JSON.stringify(dataRef.current);
      writeNotes(body);
      savedBody.current = body;
      setSaveState("saved");
      return true;
    } catch (e) { setSaveState("error"); return false; }
  };

  useEffect(() => {
    (async () => {
      let d = null;
      try {
        const body = readNotes();
        savedBody.current = body;
        if (body) d = migrate(JSON.parse(body));
      } catch (e) { /* première visite */ }
      if (!d) d = buildSeed();
      /* première ouverture depuis ce changement : on reprend l'état qui était rangé dans les notes */
      try { if (localStorage.getItem(SB_KEY) == null && d.settings.sbOpen) setSbOpen(true); } catch (e) {}
      const dd = d.docs[d.activeDoc];
      setData(d);
      setZoomId(outl(dd) ? dd.rootId : null);
      loaded.current = true;
    })();
  }, []);

  useEffect(() => {
    if (!loaded.current || !data) return;
    dataRef.current = data;
    setSaveState("saving");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, 500);
    return () => clearTimeout(saveTimer.current);
  }, [data]);

  /* Plusieurs onglets partagent les mêmes notes : cet onglet reprend ce qu'un autre vient d'écrire,
     sinon il l'effacerait avec sa vieille copie à la frappe suivante. */
  const takeOtherTab = () => {
    const body = readNotes();
    if (!body || body === savedBody.current) return;
    const notes = migrate(JSON.parse(body));
    if (!notes) return;
    savedBody.current = body;
    applyData(notes);
  };
  const takeOtherTabRef = useRef(null);
  takeOtherTabRef.current = takeOtherTab;
  useEffect(() => {
    const take = () => { if (loaded.current) takeOtherTabRef.current(); };
    window.addEventListener("storage", take);
    window.addEventListener("pageshow", take);
    return () => { window.removeEventListener("storage", take); window.removeEventListener("pageshow", take); };
  }, []);

  /* En passant en arrière-plan (autre onglet, autre app, fermeture), tout est écrit tout de suite :
     rien ne reste en route si le téléphone tue la page. */
  const flushRef = useRef(null);
  flushRef.current = () => {
    if (!loaded.current || !dataRef.current) return;
    clearTimeout(saveTimer.current);
    save();
  };
  useEffect(() => {
    const leave = () => flushRef.current();
    const vis = () => { if (document.hidden) leave(); };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  useEffect(() => {
    if (data && isOutline && zoomId && !doc.items[zoomId]) setZoomId(doc.rootId);
  }, [data, doc, isOutline, zoomId]);

  useEffect(() => {
    const f = () => Object.values(refs.current).forEach(grow);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(DOCK_MQ);
    const f = (e) => setIsDock(e.matches);
    setIsDock(mq.matches);
    mq.addEventListener("change", f);
    const dq = window.matchMedia(DESK_MQ);
    const g = (e) => { setDeskMouse(e.matches); setRowMenu(null); };
    setDeskMouse(dq.matches);
    dq.addEventListener("change", g);
    return () => { mq.removeEventListener("change", f); dq.removeEventListener("change", g); };
  }, []);

  /* menu ☰ ouvert : un clic ailleurs le referme ; sur ordi, un défilement ou un redimensionnement aussi.
     Pas au doigt : le clavier qui s'ouvre ou la barre d'adresse qui glisse redimensionnent la page. */
  const rowMenuOpen = !!rowMenu;
  useEffect(() => {
    if (!rowMenuOpen) return;
    const out = (e) => { if (!e.target.closest(".rowmenu, .gmenu, .rmob")) setRowMenu(null); };
    const shut = () => setRowMenu(null);
    window.addEventListener("pointerdown", out, true);
    if (deskMouse) { window.addEventListener("scroll", shut, true); window.addEventListener("resize", shut); }
    return () => {
      window.removeEventListener("pointerdown", out, true);
      window.removeEventListener("scroll", shut, true);
      window.removeEventListener("resize", shut);
    };
  }, [rowMenuOpen, deskMouse]);

  /* ⌘S / Ctrl+S : force l'écriture immédiate au lieu d'attendre l'autosave (500 ms) */
  const saveNow = () => {
    if (!loaded.current || !data) return;
    clearTimeout(saveTimer.current);
    if (!save()) return;
    setFlash(true);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), 1400);
  };

  /* raccourcis globaux : ⌘K/⌘P switcher, ⌘Z/⌘⇧Z/⌘Y undo-redo, Esc ferme les modals */
  useEffect(() => {
    const h = (e) => {
      if (e.key === "Escape") {
        setSel([]); setSwitcherOpen(false); setExportOpen(false); setImportOpen(false);
        setPickId(null); setRowMenu(null);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;

      /* des lignes sont sélectionnées : elles captent copier / couper / supprimer / tout sélectionner */
      if (sel.length && isOutline) {
        const sk = e.key.toLowerCase();
        if (e.key === "Backspace" || e.key === "Delete") {
          if (locked) return;
          e.preventDefault(); deleteSel(); return;
        }
        if (mod && sk === "c") { e.preventDefault(); copySel(); return; }
        if (mod && sk === "x") { e.preventDefault(); if (!locked) { copySel(); deleteSel(); } return; }
        if (mod && sk === "a") { e.preventDefault(); setSel(visibleIds); return; }
      }

      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k" || k === "p") { e.preventDefault(); setSwQ(""); setSwIdx(0); setSwitcherOpen(true); }
      else if (k === "z") { e.preventDefault(); e.shiftKey ? redoGlobal() : undoGlobal(); }
      else if (k === "y") { e.preventDefault(); redoGlobal(); }
      else if (k === "s") { e.preventDefault(); saveNow(); }
      else if (k === "b") { e.preventDefault(); setSbOpen((o) => !o); }
      else if (e.key === "Backspace" && e.shiftKey && !locked && isOutline) { e.preventDefault(); removeSubtree(activeId); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  /* ---------- derived (outliner) ---------- */
  const parents = useMemo(() => {
    const p = {};
    if (items) Object.values(items).forEach((it) => it.children.forEach((c) => { p[c] = it.id; }));
    return p;
  }, [items]);

  const { filterSet, matchSet } = useMemo(() => {
    if (!items || !zoomId || !items[zoomId] || !query.trim()) return { filterSet: null, matchSet: null };
    const q = query.trim().toLowerCase();
    const tagMode = q.startsWith("#") && q.length > 1;
    const test = (it) => {
      const hay = (it.text + " " + it.note).toLowerCase();
      if (!tagMode) return hay.includes(q);
      const m = hay.match(TAG_RX);
      return !!m && m.includes(q);
    };
    const matches = new Set();
    const walk = (id) => {
      items[id].children.forEach((cid) => {
        if (test(items[cid])) matches.add(cid);
        walk(cid);
      });
    };
    walk(zoomId);
    const vis = new Set(matches);
    matches.forEach((id) => {
      let cur = parents[id];
      while (cur && cur !== zoomId) { vis.add(cur); cur = parents[cur]; }
    });
    return { filterSet: vis, matchSet: matches };
  }, [items, query, zoomId, parents]);

  /* la recherche ignore le masquage des faits ; sinon hideDone cache l'item + sa branche */
  const visibleIds = useMemo(() => {
    if (!items || !zoomId || !items[zoomId]) return [];
    const out = [];
    const walk = (id) => {
      items[id].children.forEach((cid) => {
        if (filterSet) { if (!filterSet.has(cid)) return; }
        else if (hideDone && items[cid].checked === true) return;
        out.push(cid);
        if (filterSet ? true : !items[cid].collapsed) walk(cid);
      });
    };
    walk(zoomId);
    return out;
  }, [items, zoomId, filterSet, hideDone]);

  const total = useMemo(() => {
    if (!items || !zoomId || !items[zoomId]) return 0;
    let n = 0;
    const w = (id) => items[id].children.forEach((c) => { n++; w(c); });
    w(zoomId);
    return n;
  }, [items, zoomId]);

  const tags = useMemo(() => {
    if (!items || !zoomId || !items[zoomId]) return [];
    const count = {};
    const walk = (id) => items[id].children.forEach((cid) => {
      const it = items[cid];
      const m = (it.text + " " + it.note).toLowerCase().match(TAG_RX);
      if (m) m.forEach((t) => { count[t] = (count[t] || 0) + 1; });
      walk(cid);
    });
    walk(zoomId);
    return Object.entries(count).sort((a, b) => b[1] - a[1]).map(([t, c]) => ({ t, c }));
  }, [items, zoomId]);

  /* la barre de recherche du haut filtre aussi les lignes d'un tableau */

  const crumbs = useMemo(() => {
    if (!doc || !zoomId || zoomId === doc.rootId) return [];
    const arr = [];
    let cur = zoomId;
    while (cur) { arr.unshift(cur); cur = parents[cur]; }
    return arr;
  }, [doc, zoomId, parents]);

  /* ---------- derived (sidebar) ---------- */
  const sbParents = useMemo(() => {
    const p = {};
    if (data) Object.values(data.sidebar.nodes).forEach((n) => n.children.forEach((c) => { p[c] = n.id; }));
    return p;
  }, [data]);

  const docTitle = (id) => {
    const d = data.docs[id];
    if (!d) return "Sans titre";
    const t = outl(d) ? d.items[d.rootId].text : d.title;
    return (t || "").trim() || "Sans titre";
  };

  const allDocIds = useMemo(() => {
    if (!data) return [];
    const out = [];
    const walk = (ids) => ids.forEach((i) => {
      const n = data.sidebar.nodes[i];
      if (!n) return;
      if (n.type === "doc") out.push(i);
      walk(n.children);
    });
    walk(data.sidebar.order);
    return out;
  }, [data]);

  /* épinglés : marqueur `pinned` posé sur le nœud lui-même. Un nœud sans le champ n'est pas
     épinglé — aucune migration. Il reste à sa place dans l'arbre, la section du haut n'est
     qu'un raccourci : supprimer / restaurer / déplacer le nœud emporte l'épingle avec lui. */
  const pinnedIds = useMemo(() => {
    if (!data) return [];
    const out = [];
    const walk = (ids) => ids.forEach((i) => {
      const n = data.sidebar.nodes[i];
      if (!n) return;
      if (n.pinned) out.push(i);
      walk(n.children);
    });
    walk(data.sidebar.order);
    return out;
  }, [data]);

  const nodeName = (id) => {
    const n = data.sidebar.nodes[id];
    if (!n) return "";
    return n.type === "doc" ? docTitle(id) : (n.name || "Dossier");
  };

  /* onglets : on ne garde que des documents qui existent encore */
  const tabs = useMemo(() => {
    if (!data) return [];
    return (data.tabs || []).filter((id) => data.docs[id]);
  }, [data]);

  /* « le cadre » : panneau ancré, le haut de l'écran est la barre sombre, avec ou sans onglets. La barre de titre de l'app installée (theme-color) prend la même
     couleur, sinon une bande couleur de page coiffe le cadre. Couleur lue à
     l'écran : elle suit seule les thèmes. */
  const framed = docked;
  useEffect(() => {
    const el = document.querySelector(framed ? ".topbar" : ".onyx");
    const m = document.querySelector('meta[name="theme-color"]');
    if (el && m) m.setAttribute("content", getComputedStyle(el).backgroundColor);
  }, [framed, theme, !!data]);

  const folderTargets = (excludeId) => {
    const out = [];
    const walk = (ids, depth) => ids.forEach((i) => {
      const n = data.sidebar.nodes[i];
      if (!n || n.type !== "folder" || i === excludeId) return;
      out.push({ id: i, name: n.name || "Dossier", depth });
      walk(n.children, depth + 1);
    });
    walk(data.sidebar.order, 0);
    return out;
  };

  /* ---------- quick switcher ---------- */
  const swResults = useMemo(() => {
    if (!data || !switcherOpen) return [];
    const q = swQ.trim().toLowerCase();
    const out = [];
    allDocIds.forEach((did) => {
      const t = docTitle(did);
      if (!q || t.toLowerCase().includes(q)) out.push({ type: "doc", docId: did, label: t });
    });
    if (q) {
      outer: for (const did of allDocIds) {
        const dd = data.docs[did];
        if (dd.kind === "table") {
          const shown = tableText(dd); // formules calculées, cases, dates : ce qu'on voit à l'écran
          for (const r of dd.rows) {
            const vals = dd.cols.map((c) => shown(r, c));
            const hay = (vals.join(" ") + " " + dd.cols.map((c) => r.cells[c.id] || "").join(" ")).toLowerCase();
            if (hay.includes(q)) {
              const label = vals.find(Boolean) || "…";
              out.push({ type: "row", docId: did, label, sub: docTitle(did) });
              if (out.length >= 40) break outer;
            }
          }
          continue;
        }
        if (dd.kind === "canvas") {
          for (const n of dd.nodes || []) {
            const hay = ((n.text || "") + " " + (n.sub || "") + " " + (n.label || "")).toLowerCase();
            if (hay.includes(q)) {
              const label = (n.label || (n.text || "").split("\n").find((l) => l.trim()) || "…").replace(/^#+\s*/, "");
              out.push({ type: "card", docId: did, nodeId: n.id, label, sub: docTitle(did) });
              if (out.length >= 40) break outer;
            }
          }
          continue;
        }
        const stack = [dd.rootId];
        while (stack.length) {
          const id = stack.pop();
          for (const cid of dd.items[id].children) {
            const it = dd.items[cid];
            if ((it.text + " " + it.note).toLowerCase().includes(q)) {
              out.push({ type: "item", docId: did, itemId: cid, label: it.text || "…", sub: docTitle(did) });
              if (out.length >= 40) break outer;
            }
            stack.push(cid);
          }
        }
      }
    }
    return out.slice(0, 25);
  }, [data, swQ, switcherOpen, allDocIds]);

  /* ---------- export ---------- */
  const mdExport = () => {
    const lines = ["# " + docTitle(data.activeDoc), ""];
    if (isTable) {
      const esc = (s) => (s || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
      lines.push("| " + doc.cols.map((c) => esc(c.name) || " ").join(" | ") + " |");
      lines.push("| " + doc.cols.map(() => "---").join(" | ") + " |");
      const shown = tableText(doc); // valeurs affichées : une formule s'exporte calculée
      doc.rows.forEach((r) => {
        lines.push("| " + doc.cols.map((c) => esc(shown(r, c)) || " ").join(" | ") + " |");
      });
      return lines.join("\n");
    }
    if (isCanvas) {
      /* un cadre devient un titre et ses cartes passent dessous ; les cartes hors cadre viennent d'abord */
      const ns = doc.nodes || [];
      const inside = (n, g) => n.x >= g.x && n.y >= g.y && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h;
      const groups = ns.filter((n) => n.type === "group").sort((a, b) => a.y - b.y || a.x - b.x);
      const cards = ns.filter((n) => n.type === "text" && (n.text || "").trim()).sort((a, b) => a.y - b.y || a.x - b.x);
      const placed = new Set();
      const put = (n) => { placed.add(n.id); lines.push(n.text.trim(), ...(n.sub ? [n.sub.trim()] : []), ""); };
      cards.filter((n) => !groups.some((g) => inside(n, g))).forEach(put);
      groups.forEach((g) => {
        lines.push("## " + (g.label || "Cadre"), "");
        cards.filter((n) => !placed.has(n.id) && inside(n, g)).forEach(put);
      });
      return lines.join("\n").trim() + "\n";
    }
    const walk = (id, depth) => {
      doc.items[id].children.forEach((cid) => {
        const it = doc.items[cid];
        const ind = "  ".repeat(depth);
        const box = it.checked === undefined || it.nobox ? "" : it.checked ? "[x] " : "[ ] ";
        const txt = it.nobox && it.checked && it.text ? "~~" + it.text + "~~" : it.text;
        lines.push(ind + "- " + box + txt);
        if (it.note) it.note.split("\n").forEach((n) => lines.push(ind + "  " + n));
        walk(cid, depth + 1);
      });
    };
    walk(doc.rootId, 0);
    return lines.join("\n");
  };

  const exportText = useMemo(() => {
    if (!exportOpen || !data) return "";
    if (exportMode === "json") return JSON.stringify(data, null, 2); // le backup marche même sans document
    return doc ? mdExport() : "";
  }, [exportOpen, exportMode, data, doc]);

  const copyExport = async () => {
    const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
    try { await navigator.clipboard.writeText(exportText); done(); }
    catch (e) {
      const el = exportRef.current;
      if (el) { el.select(); try { document.execCommand("copy"); done(); } catch (e2) {} }
    }
  };

  const download = () => {
    try {
      const blob = new Blob([exportText], { type: exportMode === "json" ? "application/json" : "text/markdown" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = exportMode === "json" ? "onyx-backup.json" : cleanFile(docTitle(data.activeDoc)) + ".md";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {}
  };

  /* Import d'un .md : nouveau document, à côté des autres. Ne remplace rien. */
  const importMd = (name, text) => {
    const parsed = parseOutline(text);
    const root = parsed.items[parsed.rootId];
    /* si le fichier commence par un titre unique, il devient le titre du document */
    const only = root.children.length === 1 ? parsed.items[root.children[0]] : null;
    let rootId = parsed.rootId;
    if (only && only.children.length) {
      rootId = only.id;
    } else {
      root.text = name.replace(/\.(md|markdown|txt)$/i, "");
    }
    const nid = uid();
    pushHistory(true);
    zoomMem.current[data.activeDoc] = zoomId;
    setData((d) => ({
      ...d,
      sidebar: {
        order: [...d.sidebar.order, nid],
        nodes: { ...d.sidebar.nodes, [nid]: { id: nid, type: "doc", children: [] } },
      },
      /* `origin` distingue un document venu d'un .md du texte saisi à la main.
         Son absence sur tous les documents existants est normale : elle veut dire « pas un .md ». */
      docs: { ...d.docs, [nid]: { rootId, items: parsed.items, origin: "md" } },
      tabs: [...(d.tabs || []), nid],
      activeDoc: nid,
    }));
    setZoomId(rootId);
    setQuery("");
    setActiveId(null);
    setImportOpen(false);
    showToast("« " + docTitleOf(parsed.items[rootId]) + " » importé", true);
  };

  /* Un .csv arrive comme un NOUVEAU tableau, à côté des autres : rien n'est écrasé. La première
     ligne du fichier donne les noms de colonnes. */
  const importCsv = (name, text) => {
    const lines = parseCsv(text);
    if (!lines.length) { setImportErr(true); return; }
    const width = lines.reduce((m, r) => Math.max(m, r.length), 0);
    const cols = [];
    for (let i = 0; i < width; i += 1) cols.push({ id: uid(), name: lines[0][i] || "Colonne " + (i + 1) });
    const rows = lines.slice(1).map((r) => {
      const cells = {};
      cols.forEach((c, i) => { if (r[i]) cells[c.id] = r[i]; });
      return { id: uid(), cells };
    });
    if (!rows.length) rows.push({ id: uid(), cells: {} });
    /* Notion ajoute un identifiant de 32 caractères au nom du fichier exporté : on l'enlève */
    const title = name.replace(/\.(csv|tsv)$/i, "").replace(/[ _-]+[0-9a-f]{32}(_all)?$/i, "").trim();
    const nid = uid();
    pushHistory(true);
    zoomMem.current[data.activeDoc] = zoomId;
    setData((d) => ({
      ...d,
      sidebar: {
        order: [...d.sidebar.order, nid],
        nodes: { ...d.sidebar.nodes, [nid]: { id: nid, type: "doc", children: [] } },
      },
      docs: { ...d.docs, [nid]: { kind: "table", title, cols, rows } },
      tabs: [...(d.tabs || []), nid],
      activeDoc: nid,
    }));
    setQuery("");
    setActiveId(null);
    setImportOpen(false);
    showToast("« " + (title || "Sans titre") + " » importé : " + (lines.length - 1) + " ligne" + (lines.length - 1 > 1 ? "s" : ""), true);
  };

  const docTitleOf = (it) => (it && it.text.trim()) || "Sans titre";

  const onPickFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    e.target.value = ""; // permet de réimporter le même fichier
    try {
      const text = await f.text();
      if (/\.json$/i.test(f.name)) { setImportVal(text); setImportErr(false); return; }
      if (/\.(csv|tsv)$/i.test(f.name)) { importCsv(f.name, text); return; }
      importMd(f.name, text);
    } catch (err) { setImportErr(true); }
  };

  const doImport = () => {
    try {
      const parsed = migrate(JSON.parse(importVal));
      if (!parsed) throw new Error("format");
      pushHistory(true);
      setData(parsed);
      const pd = parsed.docs[parsed.activeDoc];
      setZoomId(outl(pd) ? pd.rootId : null);
      setActiveId(null);
      setQuery("");
      setImportOpen(false);
      setImportVal("");
      setImportErr(false);
    } catch (e) { setImportErr(true); }
  };

  /* ---------- focus ---------- */
  useEffect(() => {
    const req = focusReq.current;
    if (!req) return;
    const el = refs.current[req.key];
    if (el) {
      el.focus();
      const c = req.caret == null ? el.value.length : req.caret;
      try { el.setSelectionRange(c, c); } catch (e) {}
      focusReq.current = null;
    }
  });

  const focusKey = (key, caret) => {
    const el = refs.current[key];
    if (!el) return;
    el.focus();
    const c = caret == null ? el.value.length : caret;
    try { el.setSelectionRange(c, c); } catch (e) {}
  };

  const bindRef = (key) => (el) => {
    if (el) { refs.current[key] = el; grow(el); }
    else delete refs.current[key];
  };

  /* titre du canvas : un <input>, sa hauteur ne se calcule pas */
  const bindPlain = (key) => (el) => {
    if (el) refs.current[key] = el;
    else delete refs.current[key];
  };

  /* ---------- mutations (outliner, doc actif) ---------- */
  const cloneItems = () => ({ ...items });
  /* touch = false : changement d'affichage (replier), qui ne compte pas comme une modification */
  const commit = (nextItems, touch = true) => setData((d) => ({
    ...d,
    docs: { ...d.docs, [d.activeDoc]: { ...d.docs[d.activeDoc], items: nextItems, ...(touch ? { mtime: Date.now() } : {}) } },
  }));
  const setItem = (its, id, patch) => { its[id] = { ...its[id], ...patch }; };

  const setText = (id, text) => { pushHistory(false); const its = cloneItems(); setItem(its, id, { text }); commit(its); };
  const setNote = (id, note) => { pushHistory(false); const its = cloneItems(); setItem(its, id, { note }); commit(its); };
  const toggleCollapse = (id) => { const its = cloneItems(); setItem(its, id, { collapsed: !its[id].collapsed }); commit(its, false); };

  const toggleTask = (id) => {
    if (!id || !items[id]) return;
    pushHistory(true);
    const its = cloneItems();
    /* La case s'affiche ou se retire SANS toucher au barré.
       checked absent = ni case ni barré ; false = case vide ; true = barré ; nobox = barré sans case. */
    const cur = its[id];
    const hasBox = cur.checked !== undefined && !cur.nobox;
    if (hasBox) setItem(its, id, cur.checked ? { nobox: true } : { checked: undefined });
    else setItem(its, id, cur.checked ? { nobox: undefined } : { checked: false });
    commit(its);
  };

  const toggleCheck = (id) => {
    if (!id || !items[id]) return;
    pushHistory(true);
    const its = cloneItems();
    /* Barrer / débarrer (⌃↵, bouton, ou clic sur la case). Marche sur n'importe quelle ligne. */
    const cur = its[id];
    const hasBox = cur.checked !== undefined && !cur.nobox;
    if (hasBox) setItem(its, id, { checked: !cur.checked });
    else setItem(its, id, cur.checked ? { checked: undefined, nobox: undefined } : { checked: true, nobox: true });
    commit(its);
  };

  const setColor = (id, n) => {
    if (!id || !items[id]) return;
    pushHistory(true);
    const its = cloneItems();
    setItem(its, id, { color: n === 0 ? undefined : n });
    commit(its);
  };

  const handleEnter = (id, el) => {
    pushHistory(true);
    const before = el.value.slice(0, el.selectionStart);
    const after = el.value.slice(el.selectionEnd);
    const cur = items[id];
    const its = cloneItems();
    const nid = uid();
    its[nid] = {
      id: nid, text: after, note: "", children: [], collapsed: false,
      ...(cur.checked !== undefined && !cur.nobox ? { checked: false } : {}),
    };
    const asFirstChild = id === zoomId || (cur.children.length > 0 && !cur.collapsed && !filterSet);
    if (asFirstChild) {
      setItem(its, id, { text: before, children: [nid, ...cur.children] });
    } else {
      setItem(its, id, { text: before });
      const pid = parents[id] || zoomId;
      const children = [...its[pid].children];
      children.splice(children.indexOf(id) + 1, 0, nid);
      setItem(its, pid, { children });
    }
    commit(its);
    setActiveId(nid);
    focusReq.current = { key: nid, caret: 0 };
  };

  const indent = (id, caret) => {
    const pid = parents[id];
    if (!pid) return;
    const sibs = items[pid].children;
    const idx = sibs.indexOf(id);
    if (idx <= 0) return;
    pushHistory(true);
    const prevId = sibs[idx - 1];
    const its = cloneItems();
    setItem(its, pid, { children: sibs.filter((c) => c !== id) });
    setItem(its, prevId, { children: [...its[prevId].children, id], collapsed: false });
    commit(its);
    focusReq.current = { key: id, caret };
  };

  const outdent = (id, caret) => {
    const pid = parents[id];
    if (!pid || pid === zoomId) return;
    const gid = parents[pid];
    if (!gid) return;
    pushHistory(true);
    const its = cloneItems();
    setItem(its, pid, { children: its[pid].children.filter((c) => c !== id) });
    const children = [...its[gid].children];
    children.splice(children.indexOf(pid) + 1, 0, id);
    setItem(its, gid, { children });
    commit(its);
    focusReq.current = { key: id, caret };
  };

  const move = (id, dir, caret) => {
    const pid = parents[id];
    if (!pid) return;
    const sibs = items[pid].children;
    const idx = sibs.indexOf(id);
    const j = idx + dir;
    if (j < 0 || j >= sibs.length) return;
    pushHistory(true);
    const children = [...sibs];
    [children[idx], children[j]] = [children[j], children[idx]];
    const its = cloneItems();
    setItem(its, pid, { children });
    commit(its);
    focusReq.current = { key: id, caret };
  };

  const mergeBack = (id) => {
    const it = items[id];
    if (it.children.length > 0) return;
    const vi = visibleIds.indexOf(id);
    if (vi <= 0) return;
    pushHistory(true);
    const prevId = visibleIds[vi - 1];
    const prev = items[prevId];
    const caret = prev.text.length;
    const its = cloneItems();
    setItem(its, prevId, { text: prev.text + it.text, note: prev.note || it.note });
    const pid = parents[id];
    setItem(its, pid, { children: its[pid].children.filter((c) => c !== id) });
    delete its[id];
    commit(its);
    setActiveId(prevId);
    focusReq.current = { key: prevId, caret };
  };

  const showToast = (label, noUndo) => {
    setUndo({ label, noUndo });
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), noUndo ? 2000 : 6000);
  };

  /* Écriture venue du canvas. Elle vise le canvas qui l'a faite (un envoi d'image peut finir après un
     changement de document) et part de l'état courant. L'historique prend `dataRef`, pas `data` : un
     envoi d'image rappelle cette fonction bien après le rendu qui l'a créée. */
  const cvCommit = (docId, fn, force) => {
    const now = Date.now();
    if (dataRef.current && (force || now - lastPush.current >= 800)) {
      hist.current.past.push(dataRef.current);
      if (hist.current.past.length > 100) hist.current.past.shift();
      hist.current.future = [];
      lastPush.current = force ? 0 : now;
    }
    setData((d) => {
      const dc = d.docs[docId];
      if (!dc || dc.kind !== "canvas") return d;
      return { ...d, docs: { ...d.docs, [docId]: { ...fn(dc), mtime: Date.now() } } };
    });
  };

  /* Bandeau « Annuler » au doigt, sur ordinateur ⌘Z suffit. Ne sert plus qu'au tableau : les lignes d'un
     document n'en ont plus. */
  const toastDel = (label) => {
    if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(hover: none)").matches) showToast(label);
  };

  const removeSubtree = (id) => {
    if (!id || !items || id === zoomId || !items[id]) return;
    pushHistory(true); // plus de message « Branche supprimée » : Ctrl+Z seulement
    const its = cloneItems();
    const rm = (x) => { items[x].children.forEach(rm); delete its[x]; };
    rm(id);
    const pid = parents[id];
    setItem(its, pid, { children: items[pid].children.filter((c) => c !== id) });
    const vi = visibleIds.indexOf(id);
    commit(its);
    const prevId = vi > 0 ? visibleIds[vi - 1] : null;
    setActiveId(prevId);
    if (prevId) focusReq.current = { key: prevId, caret: null };
  };

  const addChild = (first) => {
    pushHistory(true);
    const its = cloneItems();
    const nid = uid();
    its[nid] = { id: nid, text: "", note: "", children: [], collapsed: false };
    const kids = its[zoomId].children;
    setItem(its, zoomId, { children: first ? [nid, ...kids] : [...kids, nid] });
    commit(its);
    setActiveId(nid);
    focusReq.current = { key: nid, caret: 0 };
  };

  const zoomTo = (id) => {
    setZoomId(id);
    setQuery("");
    setSel([]);
    window.scrollTo(0, 0);
  };

  const openNote = (id) => {
    if (!id || !items[id]) return;
    setNoteEditId(id);
    focusReq.current = { key: "note:" + id, caret: null };
  };

  /* menu ☰ d'une ligne : sous le bouton, ou au-dessus s'il n'y a pas la place (~190 px de haut avec Supprimer) */
  const openRowMenu = (e, id) => {
    const r = e.currentTarget.getBoundingClientRect();
    setRowMenu((m) => (m && m.id === id ? null : { id, x: r.left, y: r.bottom + 4, top: r.top - 4 }));
  };
  const rowMenuStyle = (m) => {
    const left = Math.max(8, Math.min(m.x, window.innerWidth - 230));
    return m.y + 195 > window.innerHeight ? { left, bottom: window.innerHeight - m.top } : { left, top: m.y };
  };
  const rmDo = (f) => { f(); setRowMenu(null); };

  const toggleLock = () => { setRowMenu(null); setData((d) => ({ ...d, settings: { ...d.settings, locked: !d.settings.locked } })); };

  /* ---------- sélection de lignes ----------
     Deux <textarea> ne peuvent pas partager une sélection native : dès que le
     glissement franchit une ligne, on bascule sur une sélection de lignes entières. */
  const selSet = useMemo(() => new Set(sel), [sel]);

  const rangeSel = (a, b) => {
    const i = visibleIds.indexOf(a);
    const j = visibleIds.indexOf(b);
    if (i < 0 || j < 0) return [];
    return i <= j ? visibleIds.slice(i, j + 1) : visibleIds.slice(j, i + 1);
  };

  /* un enfant dont le parent est déjà pris est implicite : on ne garde que les racines */
  const selRoots = (ids) => {
    const s = new Set(ids);
    return ids.filter((id) => {
      let p = parents[id];
      while (p) { if (s.has(p)) return false; p = parents[p]; }
      return true;
    });
  };

  const mdOf = (ids) => {
    const lines = [];
    const walk = (id, depth) => {
      const it = items[id];
      if (!it) return;
      const box = it.checked === undefined || it.nobox ? "" : it.checked ? "[x] " : "[ ] ";
      const txt = it.nobox && it.checked && it.text ? "~~" + it.text + "~~" : it.text;
      lines.push("  ".repeat(depth) + "- " + box + txt);
      if (it.note) it.note.split("\n").forEach((n) => lines.push("  ".repeat(depth) + "  " + n));
      it.children.forEach((c) => walk(c, depth + 1));
    };
    ids.forEach((id) => walk(id, 0));
    return lines.join("\n");
  };

  const copySel = () => copyLines(selRoots(sel));

  /* chaque ligne avec toutes ses sous-lignes, même repliées */
  const copyLines = async (roots) => {
    if (!roots.length) return;
    try {
      await navigator.clipboard.writeText(mdOf(roots));
      showToast(roots.length + (roots.length > 1 ? " lignes copiées" : " ligne copiée"), true);
    } catch (e) { /* clipboard refusé */ }
  };

  const deleteSel = () => {
    const roots = selRoots(sel).filter((id) => id !== zoomId && items[id]);
    if (!roots.length) return;
    pushHistory(true); // plus de message « ligne(s) supprimée(s) »
    const its = { ...items };
    const rm = (x) => { (items[x] ? items[x].children : []).forEach(rm); delete its[x]; };
    roots.forEach((id) => {
      rm(id);
      const pid = parents[id];
      if (pid && its[pid]) its[pid] = { ...its[pid], children: its[pid].children.filter((c) => c !== id) };
    });
    commit(its);
    setSel([]);
    setActiveId(null);
  };

  const onRowMouseDown = (e, id) => {
    if (e.button !== 0 || isTable) return;
    dragFrom.current = id;
    dragging.current = true;
    if (e.shiftKey && activeId) setSel(rangeSel(activeId, id));
    else setSel([]);
  };

  const onRowMouseEnter = (id) => {
    if (!dragging.current || !dragFrom.current || dragFrom.current === id) return;
    const r = rangeSel(dragFrom.current, id);
    if (r.length < 2) return;
    setSel(r);
    setDragSel(true);
    /* on coupe la sélection native, sinon le textarea de départ garde du texte en bleu */
    const el = refs.current[dragFrom.current];
    if (el) el.blur();
    const s = window.getSelection && window.getSelection();
    if (s) s.removeAllRanges();
  };

  useEffect(() => {
    const up = () => { dragging.current = false; dragFrom.current = null; setDragSel(false); };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  /* ---------- repli animé ---------- */
  /* Fermer : on joue l'animation PUIS on replie (sinon les sous-lignes disparaissent d'un coup).
     Le repli passe par un setData fonctionnel : entre le clic et la fin de l'animation une frappe
     a pu arriver, et repartir de l'état du clic l'effacerait. */
  const setCollapsed = (id, val) => setData((d) => {
    const dc = d.docs[d.activeDoc];
    if (!dc || !dc.items || !dc.items[id]) return d;
    return { ...d, docs: { ...d.docs, [d.activeDoc]: { ...dc, items: { ...dc.items, [id]: { ...dc.items[id], collapsed: val } } } } };
  });
  const toggleFold = (id) => {
    const it = items && items[id];
    if (!it) return;
    const calm = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    clearTimeout(foldTimer.current);
    if (calm || filterSet) { setFoldAnim(null); setCollapsed(id, !it.collapsed); return; }
    if (it.collapsed) {
      setCollapsed(id, false);
      setFoldAnim({ id, dir: "open" });
      foldTimer.current = setTimeout(() => setFoldAnim(null), 160);
    } else {
      setFoldAnim({ id, dir: "close" });
      foldTimer.current = setTimeout(() => { setCollapsed(id, true); setFoldAnim(null); }, 110);
    }
  };

  /* ---------- onglets : glisser pour réordonner (comme un navigateur) ---------- */
  /* Pendant le geste on déplace les onglets à la main (style.transform), sans re-rendre React : le
     composant est gros, un rendu par pixel saccaderait. L'ordre n'est écrit qu'au lâcher.
     Souris : glisser direct. Doigt : appui long, sinon le geste appartient au défilement de la barre. */
  const TAB_GAP = 10; // marges gauche + droite d'un onglet
  const tabDragStart = (st) => {
    const bar = tabbarRef.current;
    if (!bar) return;
    st.els = [...bar.querySelectorAll(".tab")];
    st.rects = st.els.map((el) => el.getBoundingClientRect());
    st.from = st.els.indexOf(st.el);
    st.to = st.from;
    if (st.from < 0) return;
    st.active = true;
    bar.classList.add("sorting");
    st.el.classList.add("dragging");
  };
  const tabDragMove = (st, x) => {
    const r = st.rects[st.from];
    const bar = tabbarRef.current.getBoundingClientRect();
    const dx = Math.max(bar.left - r.left, Math.min(bar.right - r.right, x - st.x0));
    const center = r.left + r.width / 2 + dx;
    const w = r.width + TAB_GAP;
    let to = st.from;
    st.els.forEach((el, i) => {
      if (i === st.from) return;
      const c = st.rects[i].left + st.rects[i].width / 2;
      let shift = 0;
      if (i < st.from && center < c) { shift = w; to -= 1; }
      if (i > st.from && center > c) { shift = -w; to += 1; }
      el.style.transform = shift ? "translateX(" + shift + "px)" : "";
    });
    st.to = to;
    st.el.style.transform = "translateX(" + dx + "px)";
  };
  const tabDragEnd = (st, commit) => {
    const bar = tabbarRef.current;
    const clear = () => {
      st.els.forEach((el) => { el.style.transform = ""; el.style.transition = ""; });
      st.el.classList.remove("dragging");
      if (bar) bar.classList.remove("sorting");
    };
    st.el.style.transition = "transform .12s ease";
    if (!commit || st.to === st.from) {
      st.els.forEach((el) => { el.style.transform = ""; });
      setTimeout(clear, 130);
      return;
    }
    let off = 0;
    if (st.to > st.from) for (let i = st.from + 1; i <= st.to; i += 1) off += st.rects[i].width + TAB_GAP;
    else for (let i = st.to; i < st.from; i += 1) off -= st.rects[i].width + TAB_GAP;
    st.el.style.transform = "translateX(" + off + "px)";
    const id = st.id;
    const to = st.to;
    setTimeout(() => {
      /* flushSync : le nouvel ordre est peint dans la même image que le retrait des décalages,
         sinon les onglets sautent une fraction de seconde. */
      flushSync(() => setData((d) => {
        const t = [...(d.tabs || [])];
        const i = t.indexOf(id);
        if (i < 0) return d;
        t.splice(i, 1);
        t.splice(Math.max(0, Math.min(t.length, to)), 0, id);
        return { ...d, tabs: t };
      }));
      clear();
    }, 130);
  };
  const tabPointerDown = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest(".tabx") || tdrag.current) return;
    const st = { id, el: e.currentTarget, pid: e.pointerId, x0: e.clientX, y0: e.clientY, touch: e.pointerType === "touch", active: false };
    tdrag.current = st;
    const stop = (commit) => {
      clearTimeout(st.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (tdrag.current === st) tdrag.current = null;
      if (!st.active) return;
      /* le clic qui suit le lâcher ne doit pas ouvrir l'onglet qu'on vient de déplacer */
      tabClickBlock.current = true;
      setTimeout(() => { tabClickBlock.current = false; }, 60);
      tabDragEnd(st, commit);
    };
    const move = (ev) => {
      if (ev.pointerId !== st.pid) return;
      if (!st.active) {
        const dxy = Math.max(Math.abs(ev.clientX - st.x0), Math.abs(ev.clientY - st.y0));
        if (st.touch) { if (dxy > 8) stop(false); return; } // le doigt a bougé avant l'appui long : défilement
        if (Math.abs(ev.clientX - st.x0) <= 5) return;
        tabDragStart(st);
        if (!st.active) { stop(false); return; }
      }
      tabDragMove(st, ev.clientX);
    };
    const up = (ev) => { if (ev.pointerId === st.pid) stop(true); };
    const cancel = (ev) => { if (ev.pointerId === st.pid) stop(false); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    if (st.touch) {
      st.timer = setTimeout(() => {
        if (tdrag.current !== st) return;
        tabDragStart(st);
        if (st.active && navigator.vibrate) navigator.vibrate(8);
      }, 350);
    }
  };
  /* au doigt, une fois l'onglet saisi, la barre ne doit plus défiler sous lui */
  const tabCount = data && data.tabs ? data.tabs.length : 0;
  /* les onglets partagent leur rangée avec les boutons : au téléphone, l'onglet ouvert pouvait rester caché à droite */
  const activeDocId = data ? data.activeDoc : null;
  useEffect(() => {
    const bar = tabbarRef.current;
    const on = bar && bar.querySelector(".tab.on");
    if (!on) return;
    const b = bar.getBoundingClientRect(), r = on.getBoundingClientRect();
    if (r.left < b.left) bar.scrollLeft -= b.left - r.left + 10;
    else if (r.right > b.right) bar.scrollLeft += r.right - b.right + 10;
  }, [activeDocId, tabCount]);
  /* Trop d'onglets à la souris : la barre défilait, mais rien ne le montrait et la
     molette faisait défiler la page. La molette défile donc les onglets, et une fine barre (dessinée à la
     main : une vraie barre de défilement prendrait de la hauteur et décollerait l'onglet actif de la page)
     apparaît au survol et se tire. Au doigt, glisser suffit : la barre est cachée. */
  const tabThumbRef = useRef(null);
  /* la barre n'existe qu'une fois l'écran de chargement passé : on suit son montage, pas `data` */
  const [tabBarEl, setTabBarEl] = useState(null);
  const tabBarMount = useRef((el) => { tabbarRef.current = el; setTabBarEl(el); }).current;
  useEffect(() => {
    const bar = tabBarEl, th = tabThumbRef.current;
    if (!bar || !th) return undefined;
    const top = th.parentNode;
    const sync = () => {
      const over = bar.scrollWidth - bar.clientWidth > 1;
      th.style.display = over ? "" : "none";
      if (!over) return;
      const k = bar.clientWidth / bar.scrollWidth;
      const w = Math.max(30, bar.clientWidth * k);
      th.style.width = w + "px";
      th.style.left = bar.offsetLeft + (bar.scrollLeft / (bar.scrollWidth - bar.clientWidth)) * (bar.clientWidth - w) + "px";
    };
    const wheel = (e) => {
      if (bar.scrollWidth - bar.clientWidth <= 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      bar.scrollLeft += e.deltaY;
    };
    const down = (e) => {
      e.preventDefault();
      const x0 = e.clientX, s0 = bar.scrollLeft;
      const k = (bar.scrollWidth - bar.clientWidth) / Math.max(1, bar.clientWidth - th.offsetWidth);
      th.setPointerCapture(e.pointerId);
      th.classList.add("drag");
      const move = (ev) => { bar.scrollLeft = s0 + (ev.clientX - x0) * k; };
      const up = () => {
        th.classList.remove("drag");
        th.removeEventListener("pointermove", move);
        th.removeEventListener("pointerup", up);
        th.removeEventListener("pointercancel", up);
      };
      th.addEventListener("pointermove", move);
      th.addEventListener("pointerup", up);
      th.addEventListener("pointercancel", up);
    };
    const ro = new ResizeObserver(sync);
    ro.observe(bar);
    bar.addEventListener("scroll", sync);
    bar.addEventListener("wheel", wheel, { passive: false });
    top.addEventListener("pointerenter", sync); // onglets ouverts ou renommés : on remesure au survol
    th.addEventListener("pointerdown", down);
    sync();
    return () => {
      ro.disconnect();
      bar.removeEventListener("scroll", sync);
      bar.removeEventListener("wheel", wheel);
      top.removeEventListener("pointerenter", sync);
      th.removeEventListener("pointerdown", down);
    };
  }, [tabBarEl]);
  useEffect(() => {
    const el = tabbarRef.current;
    if (!el) return undefined;
    const hold = (ev) => { if (tdrag.current && tdrag.current.active) ev.preventDefault(); };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => el.removeEventListener("touchmove", hold);
  }, [tabCount > 1]);

  /* ---------- lignes : glisser par la puce ---------- */
  /* mode : "before" / "after" = au niveau de la cible ; "child" = première sous-ligne de la cible
     (quand on lâche juste sous une ligne dont les sous-lignes sont ouvertes). */
  const moveItemTo = (id, tid, mode) => {
    if (!items || !items[id] || !items[tid] || id === tid) return;
    for (let x = tid; x; x = parents[x]) if (x === id) return; // jamais dans sa propre branche
    const from = parents[id];
    const dest = mode === "child" ? tid : parents[tid];
    if (!from || !dest) return;
    pushHistory(true);
    const its = cloneItems();
    setItem(its, from, { children: its[from].children.filter((c) => c !== id) });
    const kids = [...its[dest].children];
    const at = mode === "child" ? 0 : kids.indexOf(tid) + (mode === "after" ? 1 : 0);
    kids.splice(Math.max(0, at), 0, id);
    setItem(its, dest, mode === "child" ? { children: kids, collapsed: false } : { children: kids });
    commit(its);
  };

  /* Comme pour les onglets : pendant le geste on ne re-rend pas React, on déplace un seul trait. */
  const lineDragStart = (st) => {
    const self = st.el.closest(".node");
    const root = self && self.closest("main");
    if (!self || !root) return;
    st.node = self;
    st.root = root.closest(".onyx");
    st.rows = [...root.querySelectorAll(".node")]
      .filter((n) => !self.contains(n))
      .map((n) => ({ id: n.dataset.id, el: n.querySelector(":scope > .row"), open: !!n.querySelector(":scope > .kidswrap") }))
      .filter((r) => r.id && r.el);
    if (!st.rows.length) return;
    st.active = true;
    self.classList.add("dragrow");
    if (st.root) st.root.classList.add("linedrag");
  };
  const lineDragMove = (st, y) => {
    if (y < 90) window.scrollBy(0, -14);
    else if (y > window.innerHeight - 90) window.scrollBy(0, 14);
    let best = null;
    let bestD = Infinity;
    for (const r of st.rows) {
      const b = r.el.getBoundingClientRect();
      const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < bestD) { bestD = d; best = { r, b }; if (!d) break; }
    }
    const line = dropLineRef.current;
    if (!best || !line) { st.target = null; return; }
    const after = y > best.b.top + best.b.height / 2;
    const mode = !after ? "before" : best.r.open ? "child" : "after";
    st.target = { id: best.r.id, mode };
    const bullet = best.r.el.querySelector(".bullet");
    const left = (bullet ? bullet.getBoundingClientRect().left : best.b.left) + (mode === "child" ? 20 : 0);
    line.style.display = "block";
    line.style.left = left + "px";
    line.style.width = Math.max(40, best.b.right - left) + "px";
    line.style.top = (after ? best.b.bottom : best.b.top) - 1 + "px";
  };
  const lineDragEnd = (st, commitMove) => {
    if (dropLineRef.current) dropLineRef.current.style.display = "none";
    if (st.node) st.node.classList.remove("dragrow");
    if (st.root) st.root.classList.remove("linedrag");
    if (commitMove && st.target) moveItemTo(st.id, st.target.id, st.target.mode);
  };
  /* Souris : glisser direct. Doigt : maintenir un instant (la puce a touch-action: none, donc la
     page ne défile pas sous le doigt ; ailleurs sur la ligne le défilement reste normal). */
  const onBulletHold = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (locked || isTable || filterSet || ldrag.current) return;
    const st = { id, el: e.currentTarget, pid: e.pointerId, x0: e.clientX, y0: e.clientY, touch: e.pointerType === "touch", active: false };
    ldrag.current = st;
    const stop = (commitMove) => {
      clearTimeout(st.timer);
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (ldrag.current === st) ldrag.current = null;
      if (!st.active) return;
      bulletClickBlock.current = true; // le clic qui suit le lâcher ne doit pas « entrer » dans la ligne
      setTimeout(() => { bulletClickBlock.current = false; }, 60);
      lineDragEnd(st, commitMove);
    };
    const mv = (ev) => {
      if (ev.pointerId !== st.pid) return;
      if (!st.active) {
        const d = Math.max(Math.abs(ev.clientX - st.x0), Math.abs(ev.clientY - st.y0));
        if (st.touch) { if (d > 12) stop(false); return; }
        if (d <= 5) return;
        lineDragStart(st);
        if (!st.active) { stop(false); return; }
      }
      lineDragMove(st, ev.clientY);
    };
    const up = (ev) => { if (ev.pointerId === st.pid) stop(true); };
    const cancel = (ev) => { if (ev.pointerId === st.pid) stop(false); };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    if (st.touch) {
      st.timer = setTimeout(() => {
        if (ldrag.current !== st) return;
        lineDragStart(st);
        if (st.active) { if (navigator.vibrate) navigator.vibrate(8); lineDragMove(st, st.y0); }
      }, 280);
    }
  };

  /* ---------- images ---------- */
  /* L'envoi est asynchrone : au retour, le document a pu changer (frappe, autre doc). On repart donc
     de l'état courant (setData fonctionnel) et on vise le doc d'origine, pas le doc actif. */
  const addImages = async (id, files) => {
    const pics = [...(files || [])].filter((f) => f && /^image\//.test(f.type));
    if (!pics.length || locked || !id) return;
    const docId = data.activeDoc;
    showToast(pics.length > 1 ? "Ajout des images…" : "Ajout de l'image…", true);
    const paths = [];
    for (const f of pics) {
      try { paths.push(await saveImage(f)); } catch (e) {}
    }
    if (!paths.length) { showToast("Image non enregistrée", true); return; }
    if (dataRef.current) { hist.current.past.push(dataRef.current); hist.current.future = []; }
    setData((d) => {
      const dc = d.docs[docId];
      if (!dc || !dc.items || !dc.items[id]) return d;
      const it = dc.items[id];
      return {
        ...d,
        docs: { ...d.docs, [docId]: { ...dc, items: { ...dc.items, [id]: { ...it, imgs: [...(it.imgs || []), ...paths] } } } },
      };
    });
    showToast(paths.length < pics.length ? "Une image n'a pas pu être envoyée" : (paths.length > 1 ? "Images ajoutées" : "Image ajoutée"), true);
  };

  /* Retire l'image de la ligne. Le fichier reste dans le bucket : ⌘Z doit pouvoir la faire revenir. */
  const removeImage = (id, path) => {
    if (locked || !items || !items[id]) return;
    pushHistory(true);
    const its = cloneItems();
    const rest = (its[id].imgs || []).filter((x) => x !== path);
    setItem(its, id, { imgs: rest.length ? rest : undefined });
    commit(its);
    setViewImg(null);
    showToast("Image retirée");
  };

  useEffect(() => {
    if (!viewImg) return;
    const esc = (e) => { if (e.key === "Escape") setViewImg(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [viewImg]);

  /* collage multi-lignes : on réutilise le parseur Markdown */
  const onRowPaste = (e, id) => {
    if (locked) return;
    /* une image dans le presse-papiers (capture d'écran, copie depuis une page) : elle s'attache à la ligne */
    const pasted = [...(e.clipboardData.files || [])].filter((f) => /^image\//.test(f.type));
    if (pasted.length) { e.preventDefault(); addImages(id, pasted); return; }
    const t = e.clipboardData.getData("text/plain");
    if (!t || t.indexOf("\n") < 0) return; // une seule ligne : collage natif
    e.preventDefault();
    insertPastedLines(id, t, e.clipboardData.getData("text/html"));
  };

  /* Le clavier Google colle depuis sa barre en tapant le texte d'un coup, sans événement « coller » :
     un texte inséré qui contient des retours à la ligne est donc traité comme un collage. */
  const onRowChange = (e, id) => {
    const before = items[id].text;
    const after = e.target.value;
    let start = 0;
    while (start < before.length && before[start] === after[start]) start++;
    let end = 0;
    while (end < before.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
    const inserted = after.slice(start, after.length - end);
    if (inserted.includes("\n") && insertPastedLines(id, inserted)) return;
    grow(e.target);
    setText(id, after);
  };

  /* range les lignes collées sous la ligne `id` ; rend false s'il n'y avait aucune ligne à ranger */
  const insertPastedLines = (id, t, html) => {
    const rich = html && /<li[\s>]/i.test(html) ? parseHtmlList(html) : null;
    const parsed = rich && rich.items[rich.rootId].children.length ? rich : parseOutline(t);
    const kids = parsed.items[parsed.rootId].children;
    if (!kids.length) return false;
    pushHistory(true);
    const its = { ...items };
    Object.values(parsed.items).forEach((it) => { if (it.id !== parsed.rootId) its[it.id] = it; });

    const cur = items[id];
    const dropEmpty = id !== zoomId && !cur.text.trim() && cur.children.length === 0;
    const pid = id === zoomId ? zoomId : (parents[id] || zoomId);
    const children = [...its[pid].children];
    const at = id === zoomId ? children.length : children.indexOf(id) + 1;
    children.splice(at, 0, ...kids);
    its[pid] = { ...its[pid], children };
    if (dropEmpty) {
      its[pid] = { ...its[pid], children: its[pid].children.filter((c) => c !== id) };
      delete its[id];
    }
    commit(its);
    const last = kids[kids.length - 1];
    setActiveId(last);
    focusReq.current = { key: last, caret: null };
    return true;
  };

  /* ---------- mutations (tableau) ---------- */
  const commitTable = (patch) => setData((d) => ({
    ...d,
    docs: { ...d.docs, [d.activeDoc]: { ...d.docs[d.activeDoc], ...patch, mtime: Date.now() } },
  }));

  const setTableTitle = (title) => { pushHistory(false); commitTable({ title }); };
  /* tableau ou kanban : changer de vue n'écrit que doc.view, sauf s'il faut créer la colonne « Statut ».
     Verrouillé, on peut quand même regarder en kanban, mais rien ne se crée. */
  const setTableView = (v) => {
    const dt = data.docs[data.activeDoc];
    if (!dt || (v || undefined) === dt.view) return;
    if (v === "board" && locked && boardNeedsCols(dt)) { showToast("Déverrouille pour créer la colonne « Statut »", true); return; }
    tbCommit(data.activeDoc, (d) => (v === "board" ? toBoard(d) : { ...d, view: undefined }), true);
  };
  /* tout le reste du tableau vit dans Table.jsx ; il écrit ici, dans l'historique global (⌘Z) */
  const tbCommit = (docId, fn, force) => {
    const now = Date.now();
    if (dataRef.current && (force || now - lastPush.current >= 800)) {
      hist.current.past.push(dataRef.current);
      if (hist.current.past.length > 100) hist.current.past.shift();
      hist.current.future = [];
      lastPush.current = force ? 0 : now;
    }
    setData((d) => {
      const dt = d.docs[docId];
      if (!dt || dt.kind !== "table") return d;
      return { ...d, docs: { ...d.docs, [docId]: fn(dt) } };
    });
  };

  /* ---------- mutations (sidebar) ---------- */
  /* ouvrir un document l'ajoute aux onglets s'il n'y est pas déjà */
  const withTab = (d, id) => {
    const t = d.tabs || [];
    return t.includes(id) ? t : [...t, id];
  };

  /* bascule vers un document déjà chargé : zoom mémorisé, recherche remise à zéro */
  const focusDoc = (id, patch) => {
    const target = data.docs[id];
    if (!target) return;
    zoomMem.current[data.activeDoc] = zoomId;
    const mem = zoomMem.current[id];
    setData((d) => ({ ...d, activeDoc: id, ...(typeof patch === "function" ? patch(d) : {}) }));
    setZoomId(!outl(target) ? null : (mem && target.items[mem] ? mem : target.rootId));
    setQuery("");
    setSel([]);
    setActiveId(null);
    setNoteEditId(null);
    setMenuId(null);
    setMovePickId(null);
  };

  /* bouton maison : aucun document affiché, l'écran d'accueil prend la place. Rien n'est fermé ni
     supprimé, les onglets restent. */
  const goHome = () => {
    if (data.activeDoc) {
      zoomMem.current[data.activeDoc] = zoomId;
      setData((d) => ({ ...d, activeDoc: null }));
      setQuery("");
      setSel([]);
      setActiveId(null);
      setNoteEditId(null);
      setRowMenu(null);
    }
    setMenuId(null);
    setMovePickId(null);
    setAcctOpen(false);
    closeSbOverlay();
  };

  const openDoc = (id) => {
    if (!data.docs[id]) return;
    focusDoc(id, (d) => ({ tabs: withTab(d, id) }));
    closeSbOverlay();
  };

  const closeTab = (e, id) => {
    if (e) e.stopPropagation();
    const cur = tabs;
    if (cur.length <= 1) return;             // le dernier onglet reste : il faut bien un document ouvert
    const rest = cur.filter((x) => x !== id);
    if (id !== data.activeDoc) { setData((d) => ({ ...d, tabs: (d.tabs || []).filter((x) => x !== id) })); return; }
    const nid = rest[Math.min(cur.indexOf(id), rest.length - 1)];
    focusDoc(nid, () => ({ tabs: rest }));
  };

  const newDoc = (parentId, kind) => {
    pushHistory(true);
    const nd = kind === "table" ? makeTable("") : kind === "canvas" ? makeCanvas("") : makeDoc("");
    const nid = uid();
    zoomMem.current[data.activeDoc] = zoomId;
    setData((d) => {
      const nodes = { ...d.sidebar.nodes, [nid]: { id: nid, type: "doc", children: [] } };
      let order = d.sidebar.order;
      if (parentId && nodes[parentId]) {
        nodes[parentId] = { ...nodes[parentId], children: [...nodes[parentId].children, nid], collapsed: false };
      } else {
        order = [...order, nid];
      }
      return { ...d, sidebar: { order, nodes }, docs: { ...d.docs, [nid]: nd }, tabs: [...(d.tabs || []), nid], activeDoc: nid };
    });
    setZoomId(outl(nd) ? nd.rootId : null);
    setQuery("");
    setActiveId(null);
    setMenuId(null);
    setMovePickId(null);
    closeSbOverlay();
    focusReq.current = { key: "title", caret: 0 };
  };

  const newFolder = (parentId) => {
    pushHistory(true);
    const nid = uid();
    setData((d) => {
      const nodes = { ...d.sidebar.nodes, [nid]: { id: nid, type: "folder", name: "", children: [], collapsed: false } };
      let order = d.sidebar.order;
      if (parentId && nodes[parentId]) {
        nodes[parentId] = { ...nodes[parentId], children: [...nodes[parentId].children, nid], collapsed: false };
      } else {
        order = [...order, nid];
      }
      return { ...d, sidebar: { order, nodes } };
    });
    setMenuId(null);
    setMovePickId(null);
    setRenameId(nid);
    setRenameVal("");
  };

  const toggleSbCollapse = (id) => {
    setData((d) => {
      const n = d.sidebar.nodes[id];
      return { ...d, sidebar: { ...d.sidebar, nodes: { ...d.sidebar.nodes, [id]: { ...n, collapsed: !n.collapsed } } } };
    });
  };

  const commitRename = () => {
    if (!renameId) return;
    const n = data.sidebar.nodes[renameId];
    if (!n) { setRenameId(null); return; }
    pushHistory(true);
    if (n.type === "folder") {
      const name = renameVal.trim() || "Dossier";
      setData((d) => ({
        ...d,
        sidebar: { ...d.sidebar, nodes: { ...d.sidebar.nodes, [renameId]: { ...d.sidebar.nodes[renameId], name } } },
      }));
    } else {
      const dd = data.docs[renameId];
      const patched = !outl(dd)
        ? { ...dd, title: renameVal }
        : { ...dd, items: { ...dd.items, [dd.rootId]: { ...dd.items[dd.rootId], text: renameVal } } };
      setData((d) => ({ ...d, docs: { ...d.docs, [renameId]: patched } }));
    }
    setRenameId(null);
  };

  const deleteNode = (id) => {
    const n = data.sidebar.nodes[id];
    if (!n) return;
    pushHistory(true);
    /* plus de bandeau « mis à la corbeille » : la corbeille du panneau
       et ⌘Z suffisent pour revenir en arrière */
    const deadNodes = [];
    const deadDocs = [];
    const walk = (x) => {
      const nx = data.sidebar.nodes[x];
      deadNodes.push(x);
      if (nx.type === "doc") deadDocs.push(x);
      nx.children.forEach(walk);
    };
    walk(id);

    /* corbeille : on emporte le sous-arbre entier (nœuds + documents) pour pouvoir le restaurer tel quel */
    const entry = {
      id: uid(),
      root: id,
      type: n.type,
      name: n.type === "doc" ? docTitle(id) : (n.name || "Dossier"),
      at: Date.now(),
      count: deadDocs.length,
      nodes: {},
      docs: {},
    };
    deadNodes.forEach((x) => { entry.nodes[x] = data.sidebar.nodes[x]; });
    deadDocs.forEach((x) => { entry.docs[x] = data.docs[x]; });

    const nodes = { ...data.sidebar.nodes };
    deadNodes.forEach((x) => delete nodes[x]);
    const docs = { ...data.docs };
    deadDocs.forEach((x) => delete docs[x]);
    let order = data.sidebar.order;
    const pid = sbParents[id];
    if (pid && nodes[pid]) nodes[pid] = { ...nodes[pid], children: nodes[pid].children.filter((c) => c !== id) };
    else order = order.filter((c) => c !== id);

    let activeDoc = data.activeDoc;
    if (deadDocs.includes(activeDoc) || !docs[activeDoc]) {
      /* plus aucun document : `activeDoc: null`, et l'écran d'accueil (.blank) prend la place.
         On ne recrée surtout pas un document fantôme — l'espace vide est un état légitime. */
      activeDoc = firstDocId({ order, nodes }, docs);
      setZoomId(activeDoc && outl(docs[activeDoc]) ? docs[activeDoc].rootId : null);
      setActiveId(null);
      setQuery("");
    }
    /* les onglets des documents supprimés se referment */
    let nextTabs = (data.tabs || []).filter((x) => docs[x]);
    if (activeDoc && !nextTabs.includes(activeDoc)) nextTabs = [...nextTabs, activeDoc];

    /* plus aucun document, et le tiroir recouvre le contenu (mobile) : on le referme, sinon l'écran
       vide resterait caché derrière. */
    if (!activeDoc && !isDock) setSbOpen(false);

    setData({ ...data, sidebar: { order, nodes }, docs, activeDoc, tabs: nextTabs, trash: [entry, ...(data.trash || [])] });
    setMenuId(null);
    setMovePickId(null);
    if (deadNodes.includes(pickId)) setPickId(null);
  };

  /* ---------- corbeille ---------- */
  const restoreTrash = (eid) => {
    const e = (data.trash || []).find((t) => t.id === eid);
    if (!e) return;
    pushHistory(true);
    /* plus de bandeau « Restauré » : le document réapparaît dans le panneau */
    /* on revenait d'un espace vide : le document restauré s'ouvre, sinon rien ne s'afficherait */
    const reopen = !data.activeDoc ? Object.keys(e.docs || {})[0] : null;
    setData((d) => ({
      ...d,
      /* on restaure à la racine : le dossier d'origine peut lui-même avoir été supprimé */
      sidebar: { order: [...d.sidebar.order, e.root], nodes: { ...d.sidebar.nodes, ...e.nodes } },
      docs: { ...d.docs, ...e.docs },
      trash: d.trash.filter((t) => t.id !== eid),
      ...(reopen ? { activeDoc: reopen, tabs: [reopen] } : null),
    }));
    if (reopen) setZoomId(outl(e.docs[reopen]) ? e.docs[reopen].rootId : null);
    setMenuId(null);
  };

  const purgeTrash = (eid) => {
    pushHistory(true);
    setData((d) => ({ ...d, trash: d.trash.filter((t) => t.id !== eid) }));
  };

  /* sans bandeau : Ctrl+Z reste le seul retour, pas au téléphone */
  const emptyTrash = () => {
    pushHistory(true);
    setData((d) => ({ ...d, trash: [] }));
  };

  const moveNode = (id, destId) => {
    if (destId === id) return;
    if (destId) {
      let cur = destId;
      while (cur) { if (cur === id) return; cur = sbParents[cur]; }
    }
    pushHistory(true);
    const nodes = { ...data.sidebar.nodes };
    let order = data.sidebar.order;
    const pid = sbParents[id];
    if (pid && nodes[pid]) nodes[pid] = { ...nodes[pid], children: nodes[pid].children.filter((c) => c !== id) };
    else order = order.filter((c) => c !== id);
    if (destId && nodes[destId]) {
      nodes[destId] = { ...nodes[destId], children: [...nodes[destId].children, id], collapsed: false };
    } else {
      order = [...order, id];
    }
    setData({ ...data, sidebar: { order, nodes } });
    setMenuId(null);
    setMovePickId(null);
  };

  /* ---------- panneau : épingler ---------- */
  const togglePin = (id) => {
    const n = data.sidebar.nodes[id];
    if (!n) return;
    pushHistory(true);
    setData((d) => ({
      ...d,
      sidebar: {
        ...d.sidebar,
        /* `undefined` plutôt que `false` : on ne laisse pas de champ mort dans les données */
        nodes: { ...d.sidebar.nodes, [id]: { ...d.sidebar.nodes[id], pinned: n.pinned ? undefined : true } },
      },
    }));
    setMenuId(null);
  };

  /* dérouler un nœud et tous ses parents, pour qu'il devienne visible dans l'arbre */
  const revealNode = (id) => {
    setData((d) => {
      const nodes = { ...d.sidebar.nodes };
      const open = (x) => { if (nodes[x] && nodes[x].collapsed) nodes[x] = { ...nodes[x], collapsed: false }; };
      open(id);
      let p = sbParents[id];
      while (p) { open(p); p = sbParents[p]; }
      return { ...d, sidebar: { ...d.sidebar, nodes } };
    });
    if (!isDock) setSbOpen(true);
  };

  /* ---------- panneau : réordonner / déplacer ---------- */
  const sbSibs = (id) => {
    const pid = sbParents[id];
    return pid && data.sidebar.nodes[pid] ? data.sidebar.nodes[pid].children : data.sidebar.order;
  };

  const isSbAncestor = (a, b) => { let c = b; while (c) { if (c === a) return true; c = sbParents[c]; } return false; };

  /* place `id` dans `destId` (null = racine), juste avant `beforeId` (null = à la fin).
     Une référence plutôt qu'un index : pas d'arithmétique à faire après le détachement. */
  const placeNode = (id, destId, beforeId) => {
    if (!data.sidebar.nodes[id]) return;
    if (destId === id || beforeId === id) return;                 // sur soi-même : rien à faire
    if (destId && isSbAncestor(id, destId)) return;               // un dossier ne rentre pas dans lui-même
    const dest = destId ? data.sidebar.nodes[destId] : null;
    if (destId && (!dest || dest.type !== "folder")) return;      // seuls les dossiers accueillent des enfants
    pushHistory(true);
    const nodes = { ...data.sidebar.nodes };
    let order = [...data.sidebar.order];
    const pid = sbParents[id];
    if (pid && nodes[pid]) nodes[pid] = { ...nodes[pid], children: nodes[pid].children.filter((c) => c !== id) };
    else order = order.filter((c) => c !== id);

    if (destId) {
      const kids = [...nodes[destId].children];
      const at = beforeId ? kids.indexOf(beforeId) : -1;
      if (at < 0) kids.push(id); else kids.splice(at, 0, id);
      nodes[destId] = { ...nodes[destId], children: kids, collapsed: false };
    } else {
      const at = beforeId ? order.indexOf(beforeId) : -1;
      if (at < 0) order.push(id); else order.splice(at, 0, id);
    }
    setData({ ...data, sidebar: { order, nodes } });
  };

  /* monter / descendre d'un cran parmi ses frères */
  const bumpNode = (id, dir) => {
    const sibs = sbSibs(id);
    const i = sibs.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    pushHistory(true);
    const arr = [...sibs];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    const pid = sbParents[id];
    setData((d) => (pid
      ? { ...d, sidebar: { ...d.sidebar, nodes: { ...d.sidebar.nodes, [pid]: { ...d.sidebar.nodes[pid], children: arr } } } }
      : { ...d, sidebar: { ...d.sidebar, order: arr } }));
  };

  /* ranger dans le dossier juste au-dessus */
  const nestIn = (id) => {
    const sibs = sbSibs(id);
    const i = sibs.indexOf(id);
    if (i <= 0) return;
    const prev = data.sidebar.nodes[sibs[i - 1]];
    if (!prev || prev.type !== "folder") return;
    placeNode(id, prev.id, null);
  };

  /* sortir du dossier : se replace juste après lui, au niveau du dessus */
  const nestOut = (id) => {
    const pid = sbParents[id];
    if (!pid) return;
    const gid = sbParents[pid] || null;
    const gsibs = gid && data.sidebar.nodes[gid] ? data.sidebar.nodes[gid].children : data.sidebar.order;
    const i = gsibs.indexOf(pid);
    placeNode(id, gid, gsibs[i + 1] || null);
  };

  const canNestIn = (id) => {
    const sibs = sbSibs(id);
    const i = sibs.indexOf(id);
    const prev = i > 0 ? data.sidebar.nodes[sibs[i - 1]] : null;
    return !!(prev && prev.type === "folder");
  };

  /* glisser-déposer, en Pointer Events : les mêmes gestes marchent à la souris et au doigt.
     Un simple tap (sans glissement) sélectionne le nœud → la barre de déplacement apparaît,
     c'est le chemin de secours sur téléphone, où un glisser précis est pénible. */
  const onGripDown = (e, id) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    sbDrag.current = { id, x0: e.clientX, y0: e.clientY, active: false };
    sbDrop.current = null;
  };

  const onGripMove = (e) => {
    const st = sbDrag.current;
    if (!st) return;
    if (!st.active) {
      if (Math.abs(e.clientX - st.x0) + Math.abs(e.clientY - st.y0) < 6) return;
      st.active = true;
      setDragId(st.id);
      setMenuId(null);
    }

    const tree = treeRef.current;
    if (tree) {
      const tr = tree.getBoundingClientRect();
      if (e.clientY < tr.top + 28) tree.scrollTop -= 10;
      else if (e.clientY > tr.bottom - 28) tree.scrollTop += 10;
    }

    let hit = null;
    for (const rid of Object.keys(rowEls.current)) {
      const el = rowEls.current[rid];
      if (!el || rid === st.id || isSbAncestor(st.id, rid)) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom) { hit = { id: rid, r }; break; }
    }
    if (!hit) { sbDrop.current = null; setDropHint(null); return; }

    const n = data.sidebar.nodes[hit.id];
    const rel = (e.clientY - hit.r.top) / Math.max(hit.r.height, 1);
    /* un dossier a une zone centrale « déposer dedans » ; un document n'a qu'avant / après */
    const pos = n.type === "folder"
      ? (rel < 0.3 ? "before" : rel > 0.7 ? "after" : "in")
      : (rel < 0.5 ? "before" : "after");

    if (pos === "in") {
      sbDrop.current = { parent: hit.id, before: null };
    } else {
      const p = sbParents[hit.id] || null;
      const sibs = p && data.sidebar.nodes[p] ? data.sidebar.nodes[p].children : data.sidebar.order;
      const i = sibs.indexOf(hit.id);
      sbDrop.current = { parent: p, before: pos === "before" ? hit.id : (sibs[i + 1] || null) };
    }
    setDropHint({ id: hit.id, pos });
  };

  const onGripUp = () => {
    const st = sbDrag.current;
    const drop = sbDrop.current;
    sbDrag.current = null;
    sbDrop.current = null;
    setDragId(null);
    setDropHint(null);
    if (!st) return;
    if (!st.active) {
      setPickId((p) => (p === st.id ? null : st.id));
      setMenuId(null);
      setRenameId(null);
      return;
    }
    if (drop) placeNode(st.id, drop.parent, drop.before);
  };

  const onGripCancel = () => {
    sbDrag.current = null;
    sbDrop.current = null;
    setDragId(null);
    setDropHint(null);
  };

  /* Sans poignée : on tient directement le nom du document. Souris : glisser. Doigt : appui long,
     sinon le geste est un défilement de la liste. Un simple clic ouvre toujours le document. */
  const onSbHold = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (sbDrag.current) return;
    const touch = e.pointerType === "touch";
    const st = { id, x0: e.clientX, y0: e.clientY, active: false, armed: !touch };
    sbDrag.current = st;
    sbDrop.current = null;
    const off = () => {
      clearTimeout(st.timer);
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    const mv = (ev) => {
      if (sbDrag.current !== st) { off(); return; }
      if (!st.armed) {
        if (Math.abs(ev.clientX - st.x0) + Math.abs(ev.clientY - st.y0) > 10) { off(); onGripCancel(); }
        return;
      }
      onGripMove(ev);
    };
    const up = () => {
      off();
      if (sbDrag.current !== st) return;
      if (!st.active) { onGripCancel(); return; }
      sbClickBlock.current = true;
      setTimeout(() => { sbClickBlock.current = false; }, 60);
      onGripUp();
    };
    const cancel = () => { off(); if (sbDrag.current === st) onGripCancel(); };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    if (touch) {
      st.timer = setTimeout(() => {
        if (sbDrag.current !== st) return;
        st.armed = true;
        st.active = true;
        setDragId(id);
        setMenuId(null);
        if (navigator.vibrate) navigator.vibrate(8);
      }, 350);
    }
  };
  /* au doigt, une fois le document saisi, la liste ne doit plus défiler sous lui */
  useEffect(() => {
    const el = treeRef.current;
    if (!el) return undefined;
    const hold = (ev) => { if (sbDrag.current && sbDrag.current.active) ev.preventDefault(); };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => el.removeEventListener("touchmove", hold);
  }, [!!data]);

  /* ---------- quick switcher : navigation ---------- */
  const goTo = (r) => {
    const q = swQ;
    setSwitcherOpen(false);
    setSwQ("");
    if (r.type === "doc") { openDoc(r.docId); return; }
    /* ligne de tableau : on ouvre le tableau et on laisse la recherche filtrer dessus */
    if (r.type === "row") { openDoc(r.docId); setQuery(q); return; }
    /* carte d'un canvas : on ouvre le canvas, qui centre la carte */
    if (r.type === "card") { openDoc(r.docId); setCvFocus({ id: r.nodeId, t: Date.now() }); return; }
    const dd = data.docs[r.docId];
    let pid = dd.rootId;
    for (const it of Object.values(dd.items)) {
      if (it.children.includes(r.itemId)) { pid = it.id; break; }
    }
    zoomMem.current[data.activeDoc] = zoomId;
    setData((d) => ({ ...d, activeDoc: r.docId, tabs: withTab(d, r.docId) }));
    setZoomId(pid);
    setQuery("");
    setNoteEditId(null);
    closeSbOverlay();
    setActiveId(r.itemId);
    focusReq.current = { key: r.itemId, caret: null };
  };

  const onSwKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSwIdx((i) => Math.min(i + 1, Math.max(swResults.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSwIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (swResults[swIdx]) goTo(swResults[swIdx]); }
    else if (e.key === "Escape") { setSwitcherOpen(false); }
  };

  /* ---------- keyboard (outliner) ---------- */
  const focusNeighbor = (id, dir) => {
    const i = visibleIds.indexOf(id);
    const j = i + dir;
    if (j < 0) { focusKey("title", null); return; }
    if (j >= visibleIds.length) return;
    const t = visibleIds[j];
    setActiveId(t);
    focusKey(t, dir < 0 ? null : 0);
  };

  const onRowKeyDown = (e, id) => {
    const el = e.target;
    /* 1er ⌘A : le texte de la ligne (natif). 2e (tout est déjà pris) : toutes les lignes. */
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      if (el.value.length && el.selectionStart === 0 && el.selectionEnd === el.value.length) {
        e.preventDefault();
        setSel(visibleIds);
        el.blur();
      }
      return;
    }
    if (locked) {
      if (e.key === "ArrowUp" && !e.altKey) { e.preventDefault(); focusNeighbor(id, -1); }
      else if (e.key === "ArrowDown" && !e.altKey) { e.preventDefault(); focusNeighbor(id, 1); }
      return;
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); toggleCheck(id); }
    else if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); openNote(id); }
    else if (e.key === "Enter") { e.preventDefault(); handleEnter(id, el); }
    else if (e.key === "Tab") {
      e.preventDefault();
      e.shiftKey ? outdent(id, el.selectionStart) : indent(id, el.selectionStart);
    }
    else if (e.key === "Backspace" && el.selectionStart === 0 && el.selectionEnd === 0) {
      e.preventDefault();
      mergeBack(id);
    }
    else if (e.key === "ArrowUp" && e.altKey) { e.preventDefault(); move(id, -1, el.selectionStart); }
    else if (e.key === "ArrowDown" && e.altKey) { e.preventDefault(); move(id, 1, el.selectionStart); }
    else if (e.key === "ArrowUp" && el.selectionStart === 0 && el.selectionEnd === 0) {
      e.preventDefault(); focusNeighbor(id, -1);
    }
    else if (e.key === "ArrowDown" && el.selectionStart === el.value.length && el.selectionEnd === el.value.length) {
      e.preventDefault(); focusNeighbor(id, 1);
    }
    else if (e.key === "Escape") { el.blur(); }
  };

  /* Échap, ou ⌫ / Suppr dans une note vide : la note se ferme, le curseur remonte au bout du texte (back).
     Touche maintenue (repeat) ignorée : vider une note ne doit pas entamer la ligne du dessus. */
  const onNoteKeyDown = (e, back) => {
    const erase = (e.key === "Backspace" || e.key === "Delete") && !e.target.value && !e.repeat && !e.ctrlKey && !e.metaKey;
    if (e.key !== "Escape" && !erase) return;
    e.preventDefault();
    setNoteEditId(null);
    focusKey(back, null);
  };

  const onTitleKeyDown = (e) => {
    if (locked) {
      if (e.key === "ArrowDown" && visibleIds[0]) { e.preventDefault(); setActiveId(visibleIds[0]); focusKey(visibleIds[0], 0); }
      return;
    }
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); openNote(zoomId); }
    else if (e.key === "Enter") {
      e.preventDefault();
      /* page neuve : on descend dans sa 1re ligne vide au lieu d'en créer une seconde */
      const f = items[items[zoomId].children[0]];
      const blank = f && !f.text && !f.note && !f.children.length && !(f.imgs || []).length;
      if (blank && refs.current[f.id]) { setActiveId(f.id); focusKey(f.id, 0); }
      else addChild(true);
    }
    else if (e.key === "ArrowDown" && e.target.selectionStart === e.target.value.length) {
      if (visibleIds[0]) { e.preventDefault(); setActiveId(visibleIds[0]); focusKey(visibleIds[0], 0); }
    }
  };

  /* ---------- render ---------- */
  /* Ces retours anticipés sont APRÈS tous les hooks : ils ne changent jamais l'ordre des hooks. */
  if (!data) return <div className="loading">…<style>{themeCss()}</style></div>;
  /* `doc` peut être null : aucun document n'existe. Ce n'est pas un chargement, c'est l'écran vide. */
  if (isOutline && (!zoomId || !items[zoomId])) {
    return <div className="loading">…<style>{themeCss()}</style></div>;
  }

  const zoomNode = isOutline ? items[zoomId] : null;
  const passKid = (c) => (filterSet ? filterSet.has(c) : !(hideDone && items[c].checked === true));
  const topKids = zoomNode ? zoomNode.children.filter(passKid) : [];
  const act = isOutline && activeId && items && items[activeId] ? activeId : null;
  const caretOf = () => (act && refs.current[act] ? refs.current[act].selectionStart : null);
  const qNorm = query.trim().toLowerCase();

  const renderItem = (id) => {
    const it = items[id];
    const hasKids = it.children.length > 0;
    const open = filterSet ? true : !it.collapsed;
    const kids = hasKids ? it.children.filter(passKid) : [];
    return (
      <div className={"node" + (selSet.has(id) ? " selnode" : "")} key={id} data-id={id}>
        <div
          className={
            "row" + (matchSet && matchSet.has(id) ? " hit" : "")
            + (activeId === id ? " active" : "")
            + (hasKids && !open ? " packedrow" : "")
            + (it.checked === true ? " done" : "")
            + (it.color ? " c" + it.color : "")
          }
          onMouseDown={(e) => onRowMouseDown(e, id)}
          onMouseEnter={() => onRowMouseEnter(id)}
        >
          {/* gouttière façon Dynalist : loupe pour entrer dans l'item, +/− pour la ramification */}
          <div className={"gutter" + (hasKids ? "" : " solo")}>
            {deskMouse && !locked && (
              <button
                tabIndex={-1}
                className={"gmenu" + (rowMenu && rowMenu.id === id ? " on" : "")}
                title="Menu de la ligne"
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onClick={(e) => openRowMenu(e, id)}
              >
                <MenuIcon size={15} />
              </button>
            )}
            <button tabIndex={-1} className="gzoom" title="Entrer dans cet item" onClick={() => zoomTo(id)}>
              <ZoomIn size={15} />
            </button>
            {hasKids ? (
              <button
                tabIndex={-1}
                className="gfold"
                onClick={() => toggleFold(id)}
                aria-label={open ? "Replier" : "Déplier"}
                title={open ? "Replier" : "Déplier"}
              >
                {open ? <Minus size={16} /> : <Plus size={16} />}
              </button>
            ) : (
              <span className="gfold ghost-slot" />
            )}
          </div>
          <button
            tabIndex={-1}
            className={"bullet" + (hasKids && !open ? " packed" : "")}
            title="Cliquer : entrer dans la ligne · maintenir : la déplacer"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => onBulletHold(e, id)}
            onClick={() => { if (!bulletClickBlock.current) zoomTo(id); }}
          >
            <span />
          </button>
          {it.checked !== undefined && !it.nobox && (
            <button tabIndex={-1} className={"ckb" + (it.checked ? " on" : "")} onClick={() => toggleCheck(id)} aria-label="Cocher">
              {it.checked && <Check size={11} strokeWidth={3} />}
            </button>
          )}
          <textarea
            rows={1}
            className="txt"
            ref={bindRef(id)}
            value={it.text}
            placeholder=""
            readOnly={locked}
            onFocus={() => { if (!dragging.current) setSel([]); setActiveId(id); }}
            onChange={(e) => onRowChange(e, id)}
            onKeyDown={(e) => onRowKeyDown(e, id)}
            onPaste={(e) => onRowPaste(e, id)}
          />
          {/* au doigt : le ☰ de la ligne où l'on écrit, au bout de la ligne */}
          {!deskMouse && !locked && activeId === id && (
            <button
              tabIndex={-1}
              className={"rmob" + (rowMenu && rowMenu.id === id ? " on" : "")}
              aria-label="Menu de la ligne"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => openRowMenu(e, id)}
            >
              <MenuIcon size={18} />
            </button>
          )}
        </div>
        {it.note && noteEditId !== id && (
          <NoteLines text={it.note} className="notearea" onOpen={locked ? undefined : () => openNote(id)} />
        )}
        {noteEditId === id && (
          <div className="notewrap">
            <NoteLines text={it.note} className="notearea" ghost />
            <textarea
              rows={1}
              className="notearea noteinput"
              ref={bindRef("note:" + id)}
              value={it.note}
              readOnly={locked}
              onFocus={() => setActiveId(id)}
              onChange={(e) => { grow(e.target); setNote(id, e.target.value); }}
              onKeyDown={(e) => onNoteKeyDown(e, id)}
              onBlur={() => setNoteEditId((c) => (c === id ? null : c))}
            />
          </div>
        )}
        {(() => {
          const links = linksOf(it.text + " " + (it.note || ""));
          const imgs = it.imgs || [];
          if (!links.length && !imgs.length) return null;
          return (
            <div className="attach">
              {imgs.length > 0 && (
                <div className="imgs">
                  {imgs.map((path) => (
                    <button key={path} className="imgbtn" title="Agrandir" onClick={() => setViewImg({ id, path })}>
                      <OnyxImg path={path} className="thumb" />
                    </button>
                  ))}
                </div>
              )}
              {links.length > 0 && (
                <div className="lnks">
                  {links.map((l) => (
                    <a key={l.href} className="lnk" href={l.href} target="_blank" rel="noopener noreferrer" title={l.href}>
                      <ExternalLink size={13} /><span>{l.host}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
        {hasKids && open && kids.length > 0 && (
          <div className={"kidswrap" + (foldAnim && foldAnim.id === id ? " k" + foldAnim.dir : "")}>
            <div className="kids">{kids.map(renderItem)}</div>
          </div>
        )}
      </div>
    );
  };

  const renderTable = () => (
    <>
      <Mtime at={doc.mtime} />
      <textarea
        rows={1}
        className="title"
        ref={bindRef("title")}
        value={doc.title}
        placeholder="Sans titre"
        readOnly={locked}
        onChange={(e) => { grow(e.target); setTableTitle(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (tableApi.current) tableApi.current.focusFirst();
        }}
      />
      {/* deux vues des mêmes données : le kanban range les lignes selon une colonne Étiquette */}
      <div className="tviews" role="tablist">
        <button role="tab" aria-selected={doc.view !== "board"} className={doc.view !== "board" ? "on" : ""} onClick={() => setTableView(null)}>
          <Table size={14} /> Tableau
        </button>
        <button role="tab" aria-selected={doc.view === "board"} className={doc.view === "board" ? "on" : ""} onClick={() => setTableView("board")}>
          <Kanban size={14} /> Kanban
        </button>
      </div>
      {/* le tableau a déjà son filet du haut : le trait ne sert qu'au kanban */}
      {doc.view === "board" && <div className="divider" />}
      {doc.view === "board" ? (
        <BoardView
          key={data.activeDoc}
          doc={doc}
          docId={data.activeDoc}
          locked={locked}
          query={query}
          touch={touchOnly}
          onCommit={(fn, force) => tbCommit(data.activeDoc, fn, force)}
        />
      ) : (
        <TableView
          ref={tableApi}
          key={data.activeDoc}
          doc={doc}
          docId={data.activeDoc}
          locked={locked}
          query={query}
          touch={touchOnly}
          theme={theme}
          onCommit={(fn, force) => tbCommit(data.activeDoc, fn, force)}
          onToast={toastDel}
        />
      )}

    </>
  );

  const renderSbNode = (id, depth) => {
    const n = data.sidebar.nodes[id];
    if (!n) return null;
    const isDoc = n.type === "doc";
    const isActive = isDoc && data.activeDoc === id;
    const open = !n.collapsed;
    const d = isDoc ? data.docs[id] : null;
    const rawName = isDoc ? (outl(d) ? d.items[d.rootId].text : d.title) : (n.name || "");
    const hint = dropHint && dropHint.id === id ? " drop" + dropHint.pos : "";
    return (
      <div key={id}>
        <div
          ref={(el) => { if (el) rowEls.current[id] = el; else delete rowEls.current[id]; }}
          className={"sbrow" + (isActive ? " on" : "") + (pickId === id ? " pick" : "") + (dragId === id ? " dragging" : "") + hint}
          style={{ paddingLeft: depth * 14 }}
        >
          <button
            className="sbmain"
            onPointerDown={(e) => onSbHold(e, id)}
            onContextMenu={(e) => { if (sbDrag.current) e.preventDefault(); }}
            onClick={() => { if (sbClickBlock.current) return; if (isDoc) openDoc(id); else toggleSbCollapse(id); }}
            onDoubleClick={() => { setRenameId(id); setRenameVal(rawName); setMenuId(null); setMovePickId(null); }}
          >
            {/* flèche des dossiers à gauche, collée au nom ; un document garde le créneau vide pour l'alignement */}
            <span className="sbslot">{!isDoc && <ChevronRight size={12} className={"sbchev" + (open ? " open" : "")} />}</span>
            {isDoc
              ? <DocIcon d={d} size={14} />
              : open ? <FolderOpen size={14} /> : <Folder size={14} />}
            <span className="sbname">{isDoc ? docTitle(id) : n.name || "Dossier"}</span>
            {/* indice .md : discret au point de disparaître si on ne le cherche pas */}
            {isDoc && d && d.origin === "md" && <span className="sbmd" title="Importé depuis un .md">md</span>}
            {n.pinned && <Pin size={10} className="sbpinmark" />}
          </button>
          <button
            className="sbmore"
            aria-label="Options"
            onClick={() => { setMenuId((m) => (m === id ? null : id)); setMovePickId(null); setRenameId(null); }}
          >
            <MoreHorizontal size={14} />
          </button>
        </div>

        {renameId === id && (
          <div className="sbrename" style={{ paddingLeft: 8 + depth * 14 }}>
            <input
              autoFocus
              value={renameVal}
              placeholder={isDoc ? "Sans titre" : "Nom du dossier"}
              onChange={(e) => setRenameVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                else if (e.key === "Escape") setRenameId(null);
              }}
              onBlur={commitRename}
            />
          </div>
        )}

        {menuId === id && renameId !== id && (
          <div className="sbmenu" style={{ marginLeft: 8 + depth * 14 }}>
            {movePickId === id ? (
              <>
                <div className="sbmenulabel">Déplacer vers</div>
                <button onClick={() => moveNode(id, null)}><CornerDownRight size={13} /> Racine</button>
                {folderTargets(id).map((f) => (
                  <button key={f.id} style={{ paddingLeft: 8 + (f.depth + 1) * 12 }} onClick={() => moveNode(id, f.id)}>
                    <Folder size={13} /> {f.name}
                  </button>
                ))}
              </>
            ) : (
              <>
                {!isDoc && <button onClick={() => newDoc(id)}><FilePlus size={13} /> Nouveau document</button>}
                {!isDoc && <button onClick={() => newFolder(id)}><FolderPlus size={13} /> Nouveau dossier</button>}
                {!isDoc && <button onClick={() => newDoc(id, "table")}><Table size={13} /> Nouveau tableau</button>}
                {!isDoc && !touchOnly && <button onClick={() => newDoc(id, "canvas")}><LayoutDashboard size={13} /> Nouveau canvas</button>}
                <button onClick={() => { setRenameId(id); setRenameVal(rawName); setMenuId(id); }}>
                  <Pencil size={13} /> Renommer
                </button>
                <button onClick={() => togglePin(id)}>
                  {n.pinned ? <><PinOff size={13} /> Détacher</> : <><Pin size={13} /> Épingler</>}
                </button>
                <button onClick={() => setMovePickId(id)}><CornerDownRight size={13} /> Déplacer vers…</button>
                <button className="del" onClick={() => deleteNode(id)}><Trash2 size={13} /> Supprimer</button>
              </>
            )}
          </div>
        )}

        {!isDoc && open && n.children.map((c) => renderSbNode(c, depth + 1))}
      </div>
    );
  };

  return (
    <div
      className={"onyx" + (docked ? " docked" : "") + (framed ? " tabbed" : "") + (dragSel ? " dragsel" : "") + (isCanvas ? " cvmode" : "")}>
      <style>{themeCss()}</style>

      {/* une seule rangée : plus de recherche ni de ligne au-dessus des onglets.
          Le bouton du panneau vit dans le panneau ; panneau fermé, il revient ici, sinon plus rien ne le rouvre au doigt. */}
      <div className={"topbar" + (tabs.length > 1 || framed ? "" : " notabs")}>
      <header>
        {!sbOpen && (
          <button className="hamburger" aria-label="Documents" title="Documents (⌘B)" onClick={() => setSbOpen(true)}>
            <PanelLeft size={17} />
          </button>
        )}
        {/* onglets : n'apparaissent qu'à partir de deux documents ouverts — un seul onglet ne sert à rien.
            La barre reste là, vide : c'est elle qui pousse les boutons à droite. */}
        <div className="tabbar" ref={tabBarMount}>
          {tabs.length > 1 && tabs.map((id) => {
            const td = data.docs[id];
            return (
              <div
                key={id}
                className={"tab" + (id === data.activeDoc ? " on" : "")}
                onPointerDown={(e) => tabPointerDown(e, id)}
                onContextMenu={(e) => { if (tdrag.current) e.preventDefault(); }}
              >
                <button className="tabmain" onClick={() => { if (!tabClickBlock.current) openDoc(id); }} title={docTitle(id)}>
                  <DocIcon d={td} size={13} />
                  <span>{docTitle(id)}</span>
                </button>
                <button className="tabx" aria-label="Fermer l'onglet" title="Fermer" onClick={(e) => closeTab(e, id)}>
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
        {/* sur PC, Ctrl+K suffit ; au doigt, ce bouton est le seul chemin vers le switcher */}
        <button className="hamburger swbtn" title="Quick switcher (⌘K)" onClick={() => { setSwQ(""); setSwIdx(0); setSwitcherOpen(true); }}>
          <Command size={16} />
        </button>
        <button
          className={"hamburger" + (locked ? " lockon" : "")}
          title={locked ? "Déverrouiller l'édition" : "Verrouiller (mode lecture)"}
          onClick={toggleLock}
        >
          {locked ? <Lock size={16} /> : <Unlock size={16} />}
        </button>
        <div className={"save " + saveState + (flash ? " flash" : "")} title="Sauvegarde automatique (⌘S pour forcer)">
          <span className="dot" />
          {/* les deux mots sont superposés, un seul visible : la place reste la même, rien ne bouge
              dans la barre à chaque frappe. L'erreur, elle, doit se voir. */}
          {saveState === "error" ? <span className="lbl">Erreur de sauvegarde</span> : (
            <span className="lbl swap">
              <span className={saveState === "saving" ? "on" : ""}>Enregistrement…</span>
              <span className={saveState !== "saving" ? "on" : ""}>Sauvegardé</span>
            </span>
          )}
        </div>
      </header>
      <div className="tabthumb" ref={tabThumbRef} />
      </div>

      {sbOpen && !isDock && (
        <div className="scrim" onClick={() => { setSbOpen(false); setMenuId(null); setMovePickId(null); }} />
      )}
      <aside className={"sidebar" + (sbOpen ? " open" : "")}>
        <div className="sbhead">
          {/* plus de titre « Documents » : les boutons suffisent */}
          <div className="sbactions">
            <button className={!data.activeDoc ? "on" : ""} onClick={goHome} title="Accueil" aria-label="Accueil"><Home size={15} /></button>
            <span className="sbsep" />
            <button onClick={() => newDoc(null)} title="Nouveau document"><FilePlus size={15} /></button>
            <button onClick={() => newFolder(null)} title="Nouveau dossier"><FolderPlus size={15} /></button>
            <button onClick={() => newDoc(null, "table")} title="Nouveau tableau"><Table size={15} /></button>
            {/* au doigt le canvas est en lecture seule : en créer un vide ne servirait à rien */}
            {!touchOnly && <button onClick={() => newDoc(null, "canvas")} title="Nouveau canvas"><LayoutDashboard size={15} /></button>}
            <button ref={acctBtnRef} className={acctOpen ? "on" : ""} onClick={() => setAcctOpen((o) => !o)} title="Réglages" aria-expanded={acctOpen}><Settings size={15} /></button>
          </div>
          <button className="hamburger on" aria-label="Fermer le panneau" title="Fermer le panneau (⌘B)" onClick={() => { setSbOpen(false); setMenuId(null); setMovePickId(null); }}>
            <PanelLeft size={17} />
          </button>
        </div>
        {/* export, import, thème : rangés ici pour ne pas traîner en bas du panneau */}
        {acctOpen && (
          <div className="sbmenu acct" ref={acctRef}>
            <button onClick={() => { setAcctOpen(false); setExportMode("json"); setExportOpen(true); closeSbOverlay(); }}><Download size={14} /> Exporter</button>
            <button onClick={() => { setAcctOpen(false); setImportVal(""); setImportErr(false); setImportOpen(true); closeSbOverlay(); }}><Upload size={14} /> Importer</button>
            <div className="sbmenulabel">Thème</div>
            <button className={theme === "dark" ? "on" : ""} onClick={() => { pickTheme("dark"); setAcctOpen(false); }}><Moon size={14} /> Sombre{theme === "dark" && <Check size={14} className="themeon" />}</button>
            <button className={theme === "night" ? "on" : ""} onClick={() => { pickTheme("night"); setAcctOpen(false); }}><MoonStar size={14} /> Nuit{theme === "night" && <Check size={14} className="themeon" />}</button>
            <button className={theme === "light" ? "on" : ""} onClick={() => { pickTheme("light"); setAcctOpen(false); }}><Sun size={14} /> Clair{theme === "light" && <Check size={14} className="themeon" />}</button>
            <button className={theme === "dynalist" ? "on" : ""} onClick={() => { pickTheme("dynalist"); setAcctOpen(false); }}><List size={14} /> Dynalist{theme === "dynalist" && <Check size={14} className="themeon" />}</button>
          </div>
        )}
        <div className="sbtree" ref={treeRef}>
          {/* raccourci vers les épinglés — le nœud reste par ailleurs à sa place dans l'arbre */}
          {pinnedIds.length > 0 && (
            <div className="pinbox">
              <div className="pinhead">Épinglés</div>
              {pinnedIds.map((id) => {
                const n = data.sidebar.nodes[id];
                const isDoc = n.type === "doc";
                const pd = isDoc ? data.docs[id] : null;
                return (
                  <div key={id} className={"sbrow pinrow" + (isDoc && data.activeDoc === id ? " on" : "")}>
                    <button className="sbmain" onClick={() => (isDoc ? openDoc(id) : revealNode(id))}>
                      <span className="sbslot" />
                      {isDoc
                        ? <DocIcon d={pd} size={14} />
                        : <Folder size={14} />}
                      <span className="sbname">{nodeName(id)}</span>
                      {isDoc && pd && pd.origin === "md" && <span className="sbmd">md</span>}
                    </button>
                    <button className="sbunpin" aria-label="Détacher" title="Détacher" onClick={() => togglePin(id)}>
                      <PinOff size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {data.sidebar.order.map((id) => renderSbNode(id, 0))}
        </div>

        {(data.trash || []).length > 0 && (
          <div className="trash">
            <button className="trashhead" onClick={() => setTrashOpen((o) => !o)}>
              <ChevronRight size={12} className={"sbchev" + (trashOpen ? " open" : "")} />
              <Trash2 size={13} />
              <span>Corbeille</span>
              <span className="tcount">{data.trash.length}</span>
            </button>
            {trashOpen && (
              <div className="trashlist">
                {data.trash.map((t) => (
                  <div className="trow" key={t.id}>
                    {t.type === "doc" ? <FileText size={13} /> : <Folder size={13} />}
                    <span className="tname" title={t.name}>{t.name}</span>
                    <button onClick={() => restoreTrash(t.id)} title="Restaurer"><RotateCcw size={13} /></button>
                    <button className="del" onClick={() => purgeTrash(t.id)} title="Supprimer définitivement">
                      <X size={13} />
                    </button>
                  </div>
                ))}
                <button className="tempty" onClick={emptyTrash}>Vider la corbeille</button>
              </div>
            )}
          </div>
        )}

      </aside>

      <main>
        {/* plus de barre de recherche : un filtre posé par Ctrl+K (ligne de tableau) doit pouvoir s'enlever.
            Un #tag, lui, s'enlève en recliquant sa pastille. */}
        {qNorm && !tags.some((x) => x.t === qNorm) && (
          <div className="tagbar">
            <button className="tagchip on" onClick={() => setQuery("")} title="Enlever le filtre">
              Filtre : {query.trim()} <X size={13} />
            </button>
          </div>
        )}
        {!doc ? (
          /* zéro document : le texte EST le bouton. Trois lignes cliquables, visibles au repos,
             hautes de 44 px — c'est le seul chemin de sortie, il ne peut pas dépendre d'un survol. */
          <div className="blank" style={{ "--topo": topoBg(light) }}>
            <div className="blanktitle">{hasDocs ? "Accueil" : "Aucun document"}</div>
            {/* pas de « Aucun document ouvert. » : le titre suffit */}
            {hasDocs ? <div className="blankgap" /> : <div className="blanksub">Cet espace est vide.</div>}
            {hasDocs && !sbOpen && (
              <button className="blankact" onClick={() => setSbOpen(true)}>
                <PanelLeft size={16} /> Voir mes documents
              </button>
            )}
            {/* même ordre que dans le panneau : document, dossier, tableau, canvas */}
            <button className="blankact" onClick={() => newDoc(null)}>
              <FilePlus size={16} /> Créer un document
            </button>
            <button className="blankact" onClick={() => { setSbOpen(true); newFolder(null); }}>
              <FolderPlus size={16} /> Créer un dossier
            </button>
            <button className="blankact" onClick={() => newDoc(null, "table")}>
              <Table size={16} /> Créer un tableau
            </button>
            {!touchOnly && (
              <button className="blankact" onClick={() => newDoc(null, "canvas")}>
                <LayoutDashboard size={16} /> Créer un canvas
              </button>
            )}
          </div>
        ) : isTable ? renderTable() : isCanvas ? (
          <Canvas
            key={data.activeDoc}
            doc={doc}
            docId={data.activeDoc}
            editable={!locked && !touchOnly}
            query={query}
            focus={cvFocus}
            onCommit={(fn, force) => cvCommit(data.activeDoc, fn, force)}
            onUpload={(f) => saveImage(f)}
            onToast={(m) => showToast(m, true)}
            titleRef={bindPlain("title")}
            theme={theme}
          />
        ) : (
          <>
        {crumbs.length > 0 && (
          <div className="crumbs">
            {crumbs.map((cid, i) => (
              <span className="crumbwrap" key={cid}>
                {i > 0 && <ChevronRight size={12} className="sep" />}
                <button className="crumb" onClick={() => { setZoomId(cid); setQuery(""); }}>
                  {items[cid].text || "Sans titre"}
                </button>
              </span>
            ))}
          </div>
        )}

        <Mtime at={doc.mtime} />
        <textarea
          rows={1}
          className="title"
          ref={bindRef("title")}
          value={zoomNode.text}
          placeholder="Sans titre"
          readOnly={locked}
          onChange={(e) => { grow(e.target); setText(zoomId, e.target.value); }}
          onKeyDown={onTitleKeyDown}
        />
        {zoomNode.note && noteEditId !== zoomId && (
          <NoteLines text={zoomNode.note} className="titlenote" onOpen={locked ? undefined : () => openNote(zoomId)} />
        )}
        {noteEditId === zoomId && (
          <div className="notewrap">
            <NoteLines text={zoomNode.note} className="titlenote" ghost />
            <textarea
              rows={1}
              className="titlenote noteinput"
              ref={bindRef("note:" + zoomId)}
              value={zoomNode.note}
              readOnly={locked}
              onChange={(e) => { grow(e.target); setNote(zoomId, e.target.value); }}
              onKeyDown={(e) => onNoteKeyDown(e, "title")}
              onBlur={() => setNoteEditId((c) => (c === zoomId ? null : c))}
            />
          </div>
        )}
        <div className="divider" />

        {tags.length > 0 && (
          <div className="tagbar">
            {tags.map(({ t, c }) => (
              <button
                key={t}
                className={"tagchip" + (qNorm === t ? " on" : "")}
                onClick={() => setQuery(qNorm === t ? "" : t)}
              >
                {t}<span>{c}</span>
              </button>
            ))}
          </div>
        )}

        {topKids.map(renderItem)}

        {filterSet && topKids.length === 0 && (
          <div className="empty">Aucun résultat pour « {query.trim()} »</div>
        )}
        {/* pas de bouton « Ajouter une note » : Entrée suffit. Depuis le titre, Entrée crée la
            première ligne d'un document vide (onTitleKeyDown → addChild) — le seul cas que le
            bouton couvrait encore. Le bouton du tableau (« Ajouter une ligne ») reste, lui :
            une ligne de tableau ne se crée pas depuis le titre. */}

          </>
        )}
      </main>

      {undo && (
        <div className="toast">
          {undo.label}
          {!undo.noUndo && (
            <button onClick={undoGlobal}>
              <Undo2 size={13} /> Annuler
            </button>
          )}
        </div>
      )}

      {switcherOpen && (
        <div className="modalwrap" onClick={() => setSwitcherOpen(false)}>
          <div className="switcher" onClick={(e) => e.stopPropagation()}>
            <div className="swinput">
              <Search size={15} />
              <input
                autoFocus
                value={swQ}
                onChange={(e) => { setSwQ(e.target.value); setSwIdx(0); }}
                placeholder="Aller à… (documents & notes)"
                onKeyDown={onSwKeyDown}
              />
            </div>
            <div className="swlist">
              {swResults.map((r, i) => (
                <button
                  key={(r.itemId || r.docId) + i}
                  className={"swrow" + (i === swIdx ? " sel" : "")}
                  onClick={() => goTo(r)}
                  onMouseEnter={() => setSwIdx(i)}
                >
                  {r.type === "doc" ? <FileText size={14} /> : <ChevronRight size={14} />}
                  <span className="swlabel">{r.label || "Sans titre"}</span>
                  {r.sub && <span className="swsub">{r.sub}</span>}
                </button>
              ))}
              {swResults.length === 0 && <div className="swempty">Aucun résultat</div>}
            </div>
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="modalwrap" onClick={() => setExportOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="mhead">
              <span>Exporter</span>
              <button className="xbtn" onClick={() => setExportOpen(false)}><X size={15} /></button>
            </div>
            <div className="mtabs">
              <button className={exportMode === "json" ? "on" : ""} onClick={() => setExportMode("json")}>Backup JSON (tout)</button>
              <button className={exportMode === "md" ? "on" : ""} onClick={() => setExportMode("md")}>Markdown (ce document)</button>
            </div>
            <textarea readOnly ref={exportRef} className="mtext" value={exportText} />
            <div className="mnote">Les images ne sont pas dans l'export : garde les originaux.</div>
            <div className="mrow">
              <button className="mbtn" onClick={copyExport}><Copy size={14} /> {copied ? "Copié ✓" : "Copier"}</button>
              <button className="mbtn" onClick={download}><Download size={14} /> Télécharger</button>
            </div>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="modalwrap" onClick={() => setImportOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="mhead">
              <span>Importer</span>
              <button className="xbtn" onClick={() => setImportOpen(false)}><X size={15} /></button>
            </div>

            <button className="mbtn primary mfile" onClick={() => fileRef.current && fileRef.current.click()}>
              <FileUp size={15} /> Choisir un fichier .md ou .csv
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".md,.markdown,.txt,.json,.csv,.tsv"
              style={{ display: "none" }}
              onChange={onPickFile}
            />
            <div className="mnote">
              Le Markdown arrive comme un <b>nouveau document</b>, à côté des autres : titres, listes et cases à
              cocher deviennent des lignes. Un <b>.csv</b> (export Notion, Excel, Sheets) arrive comme un
              <b>nouveau tableau</b>. Rien n'est écrasé.
            </div>

            <div className="msep"><span>ou restaurer un backup JSON</span></div>
            <div className="mnote">Colle un backup JSON Onyx. Remplace tout — annulable avec ⌘Z.</div>
            <textarea
              className="mtext"
              value={importVal}
              onChange={(e) => { setImportVal(e.target.value); setImportErr(false); }}
              placeholder='{"v":2, …}'
            />
            {importErr && <div className="merr">JSON invalide ou format non reconnu.</div>}
            <div className="mrow">
              <button className="mbtn primary" onClick={doImport}><Upload size={14} /> Importer</button>
            </div>
          </div>
        </div>
      )}

      {/* menu ☰ de la ligne : sous le ☰ sur ordi, en bas de l'écran au doigt. Empêcher le pointerdown garde le
          curseur dans la ligne : le clavier du téléphone reste ouvert. */}
      {rowMenu && isOutline && !locked && items && items[rowMenu.id] && (
        <div
          className={"rowmenu" + (deskMouse ? "" : " sheet")}
          style={deskMouse ? rowMenuStyle(rowMenu) : undefined}
          onPointerDown={(e) => e.preventDefault()}
        >
          {!deskMouse && (
            /* indenter / désindenter laissent le menu ouvert : on peut décaler de plusieurs crans d'affilée */
            <div className="rmmove">
              <button onClick={() => outdent(rowMenu.id, caretOf())}><ChevronsLeft size={19} /> Désindenter</button>
              <button onClick={() => indent(rowMenu.id, caretOf())}><ChevronsRight size={19} /> Indenter</button>
              <button onClick={() => rmDo(() => openNote(rowMenu.id))}><StickyNote size={19} /> Note</button>
            </div>
          )}
          <div className="rmcolors">
            <button className="pal p0" onClick={() => rmDo(() => setColor(rowMenu.id, 0))} title="Sans couleur"><X size={12} /></button>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <button key={n} className={"pal p" + n} onClick={() => rmDo(() => setColor(rowMenu.id, n))} title="Surligner" />
            ))}
          </div>
          <button onClick={() => rmDo(() => toggleCheck(rowMenu.id))}><Strikethrough size={15} /> Barrer la ligne {deskMouse && <kbd>Ctrl ↵</kbd>}</button>
          <button onClick={() => rmDo(() => toggleTask(rowMenu.id))}><CheckSquare size={15} /> Case à cocher</button>
          {!deskMouse && (
            /* au doigt, une sélection ne peut pas traverser plusieurs lignes : seul chemin pour copier */
            <>
              <button onClick={() => rmDo(() => copyLines([rowMenu.id]))}><Copy size={15} /> Copier</button>
              <button onClick={() => rmDo(() => copyLines(items[zoomId].children))}><Copy size={15} /> Copier toute la page</button>
            </>
          )}
          <button onClick={() => { picFor.current = rowMenu.id; setRowMenu(null); if (picRef.current) picRef.current.click(); }}>
            <ImagePlus size={15} /> Ajouter une image
          </button>
          {/* même geste que Ctrl+Shift+⌫ : la ligne et ses sous-lignes */}
          <button className="rmdel" onClick={() => rmDo(() => removeSubtree(rowMenu.id))}>
            <Trash2 size={15} /> Supprimer {deskMouse && <kbd>Ctrl+Shift+⌫</kbd>}
          </button>
        </div>
      )}

      {/* l'image choisie va à la ligne dont on a ouvert le menu ☰ */}
      {isOutline && !locked && (
        <input
          ref={picRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const fs = [...e.target.files];
            const id = picFor.current || act;
            e.target.value = ""; picFor.current = null;
            addImages(id, fs);
          }}
        />
      )}


      <div className="dropline" ref={dropLineRef} />

      {viewImg && (
        <div className="modalwrap imgview" onClick={() => setViewImg(null)}>
          <OnyxImg path={viewImg.path} className="imgfull" />
          <div className="imgbar" onClick={(e) => e.stopPropagation()}>
            {!locked && (
              <button className="mbtn" onClick={() => removeImage(viewImg.id, viewImg.path)}><Trash2 size={14} /> Retirer</button>
            )}
            <button className="mbtn primary" onClick={() => setViewImg(null)}><X size={14} /> Fermer</button>
          </div>
        </div>
      )}
    </div>
  );
}

const css = `
* { box-sizing: border-box; }
html, body { margin: 0; }
:root {
  --accent-hi: #dcebe1;
  --accent: #a9c7b3;
  --accent-mid: #7fa98d;
  --accent-solid: #47705a;
  --accent-solid-hover: #528066;
  --accent-surface: #2b342f;
  --accent-surface-2: #35433b;
  --r-xs: 3px;
  --r: 6px;
  --r-lg: 10px;
  --fs-xs: 11px;
  --fs-s: 12px;
  --fs-m: 13px;
  --fs-l: 15px;
  --fs-xl: 20px;
  --fs-xxl: 26px;
}

.onyx {
  min-height: 100vh;
  background: #1e1e1e;
  color: #dcddde;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.onyx textarea, .onyx input, .onyx button { font-family: inherit; }
/* clavier : le focus doit se voir sur tout ce qui se clique */
.onyx button:focus-visible { outline: 2px solid var(--accent-mid); outline-offset: 1px; }
.onyx ::selection { background: rgba(143, 179, 154, .32); }

/* une seule rangée collée en haut : onglets à gauche, boutons à droite.
   Fond de la barre d'onglets, un peu plus sombre que la page : l'onglet actif ressort. */
.topbar {
  position: sticky; top: 0; z-index: 20;
  background: #151515;
  border-top: 1px solid #282828;
  /* trait du bas en ombre intérieure, pas en bordure : la barre d'onglets (qui défile, donc coupe ce qui dépasse)
     ne laissait pas l'onglet actif descendre sur une bordure, le trait passait sous lui */
  box-shadow: inset 0 -1px 0 #282828;
}
/* sans onglet affiché et sans cadre (panneau fermé, téléphone), le fond sombre ne fait plus ressortir rien :
   il faisait tache. Panneau ancré, la barre garde la couleur du cadre. */
.topbar.notabs { background: #1e1e1e; border-top-color: transparent; box-shadow: inset 0 -1px 0 #2c2c2c; }
header {
  display: flex; align-items: center; gap: 6px;
  min-height: 46px; padding: 0 12px 0 8px;
}

/* ---------- onglets ---------- */
.tabbar {
  flex: 1; min-width: 0; align-self: stretch;
  display: flex; align-items: flex-end; gap: 0; padding: 8px 6px 0;
  overflow-x: auto; scrollbar-width: none;
}
/* fine barre des onglets, posée sur le bas de la rangée : visible au survol seulement */
.tabthumb {
  position: absolute; bottom: 0; height: 4px; border-radius: 2px; z-index: 3;
  background: #4a4a4a; opacity: 0; transition: opacity .15s, background .15s; cursor: pointer; touch-action: none;
}
.topbar:hover .tabthumb, .tabthumb.drag { opacity: 1; }
.tabthumb:hover, .tabthumb.drag { background: #6a6a6a; }
@media (hover: none) { .tabthumb { display: none; } }
/* Ctrl+K suffit au clavier : le bouton ne sert qu'au doigt */
.hamburger.swbtn { display: none; }
@media (hover: none) { .hamburger.swbtn { display: flex; } }
.tabbar::-webkit-scrollbar { display: none; }
/* Onglets « v.2 » : la barre est plus sombre que la page ;
   les onglets au repos n'ont pas de fond, celui qu'on survole devient une pilule. L'actif, couleur exacte
   de la page, a de grands coins arrondis et s'évase par deux oreilles (::before / ::after) qui recouvrent
   le trait du bas : il s'emboîte dans la barre et plonge dans la page. */
.tab {
  position: relative;
  /* beaucoup d'onglets : ils rétrécissent d'abord (comme Chrome), puis la barre défile */
  flex: 0 1 auto; display: flex; align-items: center; max-width: 230px; min-width: 96px;
  margin: 0 2px 6px; background: transparent;
  border-radius: 12px;
  transition: background .14s, color .14s;
}
.tab:hover { background: #272727; }
.tab.on {
  background: #1e1e1e; z-index: 2; margin-bottom: 0;
  border-radius: 14px 14px 0 0;
}
/* les deux oreilles : un carré transparent à coin arrondi, dont l'ombre pleine (couleur de
   l'onglet) évase la base vers l'extérieur — le creux laisse voir la barre derrière. */
/* oreilles peintes en dégradé radial : couleur de la page hors d'un quart de cercle. L'ancienne
   ombre décalée de 5 px laissait un trou de 2 à 3 px au pied de l'onglet, contre son bord. */
/* 15 px de large pour 14 de courbe : elles mordent d'un pixel sous l'onglet, sinon un écran zoomé (175 %)
   laisse une fente entre l'oreille et le bord */
.tab.on::before, .tab.on::after {
  content: ""; position: absolute; bottom: 0; width: 15px; height: 14px; pointer-events: none;
}
.tab.on::before { left: -14px; background: radial-gradient(circle at 0 0, transparent 13.5px, #1e1e1e 14px); }
.tab.on::after  { right: -14px; background: radial-gradient(circle at 100% 0, transparent 13.5px, #1e1e1e 14px); }
.tabmain {
  display: flex; align-items: center; gap: 7px; min-width: 0;
  background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-m); padding: 10px 6px 10px 14px;
}
.tabmain svg { flex: 0 0 auto; color: #767676; }
.tabmain span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tab.on .tabmain { color: #f0f0f0; font-weight: 500; }
.tab.on .tabmain svg { color: #f0f0f0; }
/* la croix reste visible au repos : au doigt, un bouton qui n'apparaît qu'au survol n'existe pas */
.tabx {
  display: flex; align-items: center; justify-content: center;
  background: none; border: none; cursor: pointer;
  color: #767676; padding: 8px 9px 8px 4px; margin: 0 3px 0 0; border-radius: var(--r);
  transition: color .12s, background .12s;
}
.tabx:hover { color: #ec8a8a; background: rgba(224, 123, 123, .13); }
.hamburger {
  display: flex; background: none; border: none; cursor: pointer;
  color: #a9a9a9; padding: 6px; border-radius: var(--r);
}
.hamburger:hover { background: #2a2a2a; color: var(--accent); }
.hamburger.lockon { color: var(--accent); background: var(--accent-surface); }
.hamburger.on { color: var(--accent); }
.xbtn { background: none; border: none; color: #777; cursor: pointer; padding: 0; display: flex; }
.xbtn:hover { color: var(--accent); }
/* Sauvegarde : discrète. Gris d'aide, petit point vert éteint ; pendant
   l'enregistrement le point respire au lieu de virer au jaune, et le mot change sans changer de place. */
.save {
  margin-left: auto; display: flex; align-items: center; gap: 6px;
  font-size: var(--fs-xs); color: #767676; white-space: nowrap;
  padding: 4px 8px; border-radius: var(--r);
  border: 1px solid transparent; transition: border-color .25s, color .25s;
}
.save .dot { width: 6px; height: 6px; border-radius: 50%; background: #5f8f74; transition: background .2s; }
.save.saving .dot { animation: savebreath 1s ease-in-out infinite alternate; }
@keyframes savebreath { from { opacity: 1; } to { opacity: .3; } }
.save.error { color: #e08a8a; }
.save.error .dot { background: #d35c5c; }
.save .lbl.swap { display: inline-grid; }
.save .lbl.swap > span { grid-area: 1 / 1; visibility: hidden; text-align: right; }
.save .lbl.swap > span.on { visibility: visible; }
/* ⌘S : confirmation visible, sinon rien ne dit que le raccourci a fait quelque chose */
.save.flash { color: #9fdcbc; border-color: rgba(76, 175, 125, .45); }

.scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, .45); z-index: 39; }
.sidebar {
  position: fixed; top: 0; bottom: 0; left: 0; z-index: 40;
  width: 248px; max-width: 82vw;
  /* « le cadre » : le panneau a la couleur de la barre
     d'onglets ; les deux forment un cadre sombre où la page se pose, coin arrondi (.topbar::after plus bas) */
  background: #151515; border-right: 1px solid #282828;
  display: flex; flex-direction: column;
  transform: translateX(-100%);
  transition: transform .2s ease;
}
.sidebar.open { transform: translateX(0); box-shadow: 14px 0 44px rgba(0, 0, 0, .45); }
/* même hauteur que la barre d'onglets : les boutons sont sur la ligne des onglets */
.sbhead {
  display: flex; align-items: center; justify-content: space-between;
  min-height: 52px; padding: 4px 8px 0 10px;
  font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .8px; color: #8f8f8f;
}
/* petit téléphone : cinq boutons de 40 px passent d'abord, le mot « Documents » se raccourcit */
.sbhead > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbactions { display: flex; gap: 2px; flex: 0 0 auto; }
.sbactions button {
  display: flex; background: none; border: none; cursor: pointer;
  color: #9a9a9a; padding: 5px; border-radius: var(--r);
}
.sbactions button:hover { background: #242424; color: var(--accent); }
/* Accueil à part des boutons de création */
.sbsep { width: 1px; height: 16px; background: #2e2e2e; margin: 0 5px; align-self: center; flex: 0 0 auto; }
.sbtree { flex: 1; overflow-y: auto; padding: 4px 6px 16px; }
/* le document ouvert a la couleur de la page qu'on lit, comme l'onglet actif */
.sbrow { display: flex; align-items: center; border-radius: 8px; transition: background .12s; }
.sbrow:hover { background: #1b1b1b; }
.sbrow.on { background: #1e1e1e; box-shadow: inset 0 0 0 1px #2a2a2a; }
.sbrow.on .sbname { color: #e6e6e6; }
.sbrow.on svg { color: var(--accent); }
.sbslot { flex: 0 0 12px; display: flex; justify-content: center; }
.sbmain {
  flex: 1; min-width: 0;
  display: flex; align-items: center; gap: 7px;
  background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-m); text-align: left;
  padding: 6px 4px 6px 4px;
}
.sbmain svg { color: #767676; flex: 0 0 auto; }
.sbname { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sbchev { color: #767676; transition: transform .15s; flex: 0 0 auto; }
.sbchev.open { transform: rotate(90deg); }
.sbmore {
  display: flex; background: none; border: none; cursor: pointer;
  color: #767676; padding: 6px; border-radius: var(--r); opacity: 0;
  transition: opacity .12s;
}
.sbrow:hover .sbmore, .sbrow.on .sbmore { opacity: .7; }
.sbmore:focus-visible { opacity: 1; }
.sbmore:hover { background: #313131; color: var(--accent); }

/* ---------- panneau : déplacer, épingler, indice .md ---------- */
/* poignée visible au repos (pas d'opacity: 0 : au doigt, invisible = inexistant).
   touch-action: none — sur la poignée le geste appartient au glisser, pas au défilement. */
.sbgrip {
  flex: 0 0 18px; align-self: stretch; min-height: 28px;
  display: flex; align-items: center; justify-content: center;
  background: none; border: none; padding: 0; cursor: grab;
  color: #767676; border-radius: var(--r); touch-action: none;
}
.sbgrip:hover { color: var(--accent); background: #303030; }
.sbrow.dragging { opacity: .45; }
.sbrow.dragging .sbgrip { cursor: grabbing; }
/* cibles de dépôt — après .on et :hover, sinon la ligne active mangerait le repère */
.sbrow.dropbefore { box-shadow: inset 0 2px 0 var(--accent-mid); }
.sbrow.dropafter { box-shadow: inset 0 -2px 0 var(--accent-mid); }
.sbrow.dropin { background: rgba(143, 179, 154, .2); box-shadow: inset 0 0 0 1px var(--accent-mid); }
.sbrow.pick { background: rgba(143, 179, 154, .16); box-shadow: inset 0 0 0 1px var(--accent-mid); }

/* indice .md : lisible si on le cherche, invisible si on ne le cherche pas */
.sbmd {
  flex: 0 0 auto; font-size: var(--fs-xs); letter-spacing: .5px; text-transform: uppercase;
  color: #8f8f8f; border: 1px solid #353535; border-radius: var(--r-xs);
  padding: 0 3px; line-height: 14px;
}
.sbmain .sbpinmark { color: var(--accent-mid); }

.pinbox { padding-bottom: 6px; margin-bottom: 4px; border-bottom: 1px solid #262626; }
.pinhead {
  font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .8px;
  color: #8f8f8f; padding: 4px 6px 4px 8px;
}
.pinrow .sbmain { padding-left: 8px; }
.sbunpin {
  display: flex; background: none; border: none; cursor: pointer;
  color: #767676; padding: 6px; border-radius: var(--r);
}
.sbunpin:hover { color: var(--accent); background: #303030; }

/* barre de déplacement : le chemin sans glisser. Un téléphone n'a ni Tab, ni Alt — ni glisser précis. */
.movebar {
  border-top: 1px solid #2c2c2c; background: #232323;
  padding: 8px; display: flex; flex-direction: column; gap: 7px;
}
.mvname { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--accent); font-size: var(--fs-s); }
.mvname svg { flex: 0 0 auto; color: #8a8a8a; }
.mvname span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mvbtns { display: flex; gap: 4px; }
.mvbtns button {
  flex: 1; height: 38px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  background: #2c2c2c; border: 1px solid var(--accent-surface-2); border-radius: var(--r);
  color: var(--accent-hi); cursor: pointer;
}
.mvbtns button:hover:not(:disabled) { background: var(--accent-surface-2); }
.mvbtns button:disabled { opacity: .3; cursor: default; }
.mvbtns .mvdone { background: var(--accent-solid); border-color: var(--accent-mid); }
.sbrename { padding: 2px 6px 6px; }
.sbrename input {
  width: 100%; background: #1b1b1b; border: 1px solid var(--accent-mid); border-radius: var(--r);
  color: #e6e6e6; font-size: var(--fs-m); padding: 6px 8px; outline: none;
}
.sbmenu {
  margin: 2px 8px 6px;
  background: #2b2b2b; border: 1px solid #3b3b3b; border-radius: var(--r);
  padding: 4px;
}
.sbmenulabel { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .7px; color: var(--accent-solid); padding: 5px 8px 3px; }
.sbmenu button {
  display: flex; align-items: center; gap: 8px; width: 100%;
  background: none; border: none; cursor: pointer;
  color: #c4c4c4; font-size: var(--fs-m); text-align: left;
  padding: 7px 8px; border-radius: var(--r);
}
.sbmenu button:hover { background: #343434; color: var(--accent-hi); }
.sbmenu .del:hover { color: #e07b7b; background: #382b2b; }
/* ---------- corbeille ---------- */
.trash { border-top: 1px solid #272727; padding: 6px; }
.trashhead {
  display: flex; align-items: center; gap: 7px; width: 100%;
  background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-s); padding: 6px; border-radius: var(--r);
}
.trashhead:hover { background: #242424; color: #a9a9a9; }
.trashhead span:first-of-type { flex: 1; text-align: left; }
.tcount {
  background: #2e2e2e; color: #8f8f8f; font-size: var(--fs-xs);
  padding: 1px 6px; border-radius: var(--r);
}
.trashlist { max-height: 200px; overflow-y: auto; padding: 2px 0 0; }
.trow {
  display: flex; align-items: center; gap: 7px;
  padding: 5px 6px; border-radius: var(--r); color: #8f8f8f; font-size: var(--fs-s);
}
.trow:hover { background: #242424; }
.trow > svg { flex: 0 0 auto; color: #767676; }
.tname { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.trow button {
  display: flex; background: none; border: none; cursor: pointer;
  color: #767676; padding: 4px; border-radius: var(--r); opacity: 0;
}
.trow:hover button { opacity: .8; }
.trow button:hover { color: var(--accent); background: #2f2f2f; opacity: 1; }
.trow .del:hover { color: #e07b7b; background: #382b2b; }
.tempty {
  width: 100%; background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-s); padding: 7px 6px; margin-top: 2px; border-radius: var(--r);
}
.tempty:hover { color: #e07b7b; background: #382b2b; }

.sbfoot {
  display: flex; gap: 4px; padding: 8px;
  border-top: 1px solid #272727;
}
.sbfoot button {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;
  background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-s); padding: 8px 6px; border-radius: var(--r);
}
.sbfoot button:hover { background: #262626; color: var(--accent); }

main { max-width: 760px; margin: 0 auto; padding: 22px 20px 130px; }
/* canvas : il prend toute la place sous l'en-tête, sans marge ni défilement de la page */
.onyx.cvmode { height: 100vh; height: 100dvh; display: flex; flex-direction: column; overflow: hidden; overflow: clip; }
/* clip et non hidden : hidden se laisse quand même défiler par le navigateur (focus, curseur), et tout le canvas
   glissait de quelques pixels sous la barre du haut, qui est collante */
.onyx.cvmode main { flex: 1; min-height: 0; width: 100%; max-width: none; margin: 0; padding: 0; position: relative; }

/* ancrage : le panneau pousse le contenu au lieu de le recouvrir → on peut écrire panneau ouvert.
   padding sur la racine : header (sticky) et main suivent, main reste centré dans la place restante.
   Les éléments en position:fixed (panneau, toast) sont relatifs au viewport : on les recale à la main. */
@media ${DOCK_MQ} {
  .onyx.docked { padding-left: 248px; }
  .onyx.docked .sidebar { box-shadow: none; }
  .onyx.docked .toast { margin-left: 124px; }
  /* le coin arrondi de la page, là où le panneau et la barre d'onglets se rejoignent : un carré posé sur les
     deux traits, sombre hors d'un quart de cercle dont le bord reprend la couleur des traits.
     Le cadre est là même sans onglet (Accueil compris) : seul le panneau fermé l'enlève. */
  .onyx.docked .topbar:not(.notabs)::after {
    /* 18 px de haut, un pixel au-dessus du trait : sur un écran zoomé (125 %, 150 %), le trait tombe à cheval
       sur deux rangées et dépassait au-dessus du coin. Le quart de cercle, lui, ne bouge pas. */
    content: ""; position: absolute; left: 0; top: calc(100% - 2px); width: 17px; height: 18px; pointer-events: none;
    background: radial-gradient(circle at 100% 100%, transparent 15.6px, #282828 16.1px, #282828 16.9px, #151515 17.4px);
  }
  /* le trait entre panneau et page ne part que du coin : à côté de la barre d'onglets, panneau et barre ne font
     qu'un. Le panneau (au-dessus de la barre) perd son bord ; la barre, collante, dessine le trait jusqu'en bas. */
  .onyx.docked.tabbed .sidebar { border-right-color: transparent; }
  /* pas de trait en haut : il s'arrêtait au panneau, et la barre de titre a maintenant la couleur du cadre */
  .onyx.docked.tabbed .topbar { border-top-color: transparent; }
  /* le premier onglet colle au bord de la page : actif, il épouse l'angle.
     Son bord gauche prolonge celui de la page, sans oreille ; le coin de la page s'efface et le trait part du
     pied de la barre. Avant, son oreille (15 px) tombait sur le quart de cercle (16 px) et faisait une vague. */
  .onyx.docked header, .onyx.docked .tabbar { padding-left: 0; }
  .onyx.docked .tab:first-child { margin-left: 0; }
  .onyx.docked .tab.on:first-child { box-shadow: inset 1px 0 0 #282828; }
  .onyx.docked .tab.on:first-child::before { display: none; }
  .onyx.docked .topbar:has(.tab.on:first-child)::after { display: none; }
  .onyx.docked .topbar:has(.tab.on:first-child)::before { top: 100%; }
  .onyx.docked .topbar:not(.notabs)::before {
    content: ""; position: absolute; left: 0; top: calc(100% + 15px); height: 100vh; width: 1px; background: #282828; pointer-events: none;
  }
}

.mtime { color: #6f6f6f; font-size: var(--fs-s); margin-bottom: 2px; }
.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 1px; margin-bottom: 4px; }
.crumbwrap { display: flex; align-items: center; }
.crumbs .sep { color: #767676; margin: 0 1px; }
.crumb { background: none; border: none; cursor: pointer; color: #8f8f8f; font-size: var(--fs-s); padding: 2px 5px; border-radius: var(--r-xs); }
.crumb:hover { color: var(--accent); background: #272727; }
.crumbwrap:last-child .crumb { color: var(--accent-hi); }

.title {
  width: 100%; background: transparent; border: none; outline: none; resize: none;
  color: #efefef; font-size: var(--fs-xxl); font-weight: 700; line-height: 1.25;
  padding: 4px 0 0; overflow: hidden; caret-color: var(--accent);
}
.title::placeholder { color: #777777; }
.titlenote {
  width: 100%; background: transparent; border: none; outline: none; resize: none;
  color: #8f8f8f; font-size: var(--fs-m); line-height: 1.5; padding: 2px 0 0 16px;
  overflow: hidden; caret-color: var(--accent);
}
.divider { height: 1px; background: #2c2c2c; margin: 12px 0 12px; }
/* Tableau / Kanban : deux onglets discrets sous le titre */
.tviews { display: flex; gap: 2px; margin-top: 6px; }
.tviews button {
  display: flex; align-items: center; gap: 6px; background: none; border: none; cursor: pointer;
  color: #8f8f8f; font: inherit; font-size: var(--fs-s); padding: 5px 9px; border-radius: var(--r);
}
.tviews button:hover { background: #262626; color: #cfcfcf; }
.tviews button.on { background: #2a2a2a; color: #e4e4e4; }
.tviews button.on svg { color: var(--accent); }
@media (hover: none) { .tviews button { min-height: 40px; padding: 0 12px; font-size: var(--fs-m); } }

.tagbar { display: flex; gap: 6px; overflow-x: auto; padding: 0 0 12px; scrollbar-width: none; }
.tagbar::-webkit-scrollbar { display: none; }
.tagchip {
  flex: 0 0 auto; display: flex; align-items: center; gap: 5px;
  background: #272727; border: 1px solid #363636; border-radius: var(--r);
  color: var(--accent); font-size: var(--fs-s); padding: 3px 10px; cursor: pointer;
  transition: background .12s, border-color .12s;
}
.tagchip span { color: var(--accent-solid); font-size: var(--fs-xs); }
.tagchip:hover { border-color: var(--accent-mid); }
.tagchip.on { background: rgba(143, 179, 154, .22); border-color: var(--accent-mid); color: var(--accent-hi); }
.tagchip.on span { color: var(--accent); }

/* ---------- tableau : son CSS vit dans Table.jsx ---------- */

.row { display: flex; align-items: flex-start; border-radius: var(--r); padding-right: 2px; transition: background .12s; }

/* sélection de lignes entières : deux <textarea> ne peuvent pas partager une sélection native.
   Le bleu est porté par .node (et non .row) pour englober la note, sinon elle troue le bloc. */
.selnode > .row, .selnode > .notearea { background: rgba(48, 103, 168, .38); }
.selnode > .row { border-radius: 0; }
.selnode > .notearea { color: #dbe6f2; width: 100%; margin-left: 0; padding-left: 84px; }
.selnode > .notearea.notedisp { padding-left: 68px; }
.selnode > .row .txt { color: #eef3fa; }
/* une ligne surlignée en couleur garderait son fond et masquerait le bleu */
.selnode > .row .txt { background: transparent; }
.selnode > .row.done .txt { color: #b9c6d4; }
.onyx.dragsel { user-select: none; }
.onyx.dragsel .txt, .onyx.dragsel .notearea { cursor: default; }
.row.hit .bullet span { background: var(--accent); }
.row.hit .txt { color: var(--accent-hi); }
.row.done .txt { text-decoration: line-through; text-decoration-color: #4d4d4d; color: #8f8f8f; }

/* surlignage couleur (style Dynalist, version sombre) — placé après .done : le fond reste, le barré aussi */
/* Surligneur : le fond s'arrête après le dernier mot (field-sizing, Chrome) et ne couvre
   que la hauteur des lignes de texte : l'espace vertical de la ligne passe du padding à la marge, le
   texte ne bouge pas d'un pixel. Il déborde de 4 px à gauche et à droite (marge négative à gauche
   compensée) pour ne pas coller aux lettres. Ailleurs que dans Chrome : fond sur toute la ligne. */
.row.c1 .txt, .row.c2 .txt, .row.c3 .txt, .row.c4 .txt, .row.c5 .txt, .row.c6 .txt {
  flex: 0 1 auto; field-sizing: content; min-width: 2ch; max-width: calc(100% + 4px);
  border-radius: var(--r-xs); padding: 0 4px; margin: 3px 0 3px -4px;
}
.row.c1 .txt { background: #5a2a26; }
.row.c2 .txt { background: #5e3d22; }
.row.c3 .txt { background: #55491f; }
.row.c4 .txt { background: #2c4a32; }
.row.c5 .txt { background: #26425c; }
.row.c6 .txt { background: #403a66; }
.row.done.c1 .txt, .row.done.c2 .txt, .row.done.c3 .txt,
.row.done.c4 .txt, .row.done.c5 .txt, .row.done.c6 .txt {
  color: rgba(242, 238, 230, .55); text-decoration-color: rgba(242, 238, 230, .45);
}

.bullet {
  flex: 0 0 22px; height: 27px; margin-top: 1px;
  display: flex; align-items: center; justify-content: center;
  background: none; border: none; padding: 0; cursor: pointer;
}
.bullet span { width: 6px; height: 6px; border-radius: 50%; background: #7c7c7c; transition: all .15s; }
.bullet:hover span { background: var(--accent); box-shadow: 0 0 0 4px rgba(143, 179, 154, .2); }
.bullet.packed span { background: var(--accent); box-shadow: 0 0 0 4px var(--accent-surface); }

.ckb {
  flex: 0 0 15px; width: 15px; height: 15px; margin: 6px 7px 0 1px;
  display: flex; align-items: center; justify-content: center;
  background: none; border: 1.5px solid #5a5a5a; border-radius: var(--r-xs);
  color: #fff; cursor: pointer; padding: 0;
  transition: background .12s, border-color .12s;
}
.ckb:hover { border-color: var(--accent); }
.ckb.on { background: var(--accent-solid); border-color: var(--accent-solid); }

.txt {
  flex: 1; min-width: 0;
  background: transparent; border: none; outline: none; resize: none;
  color: #dcddde; font-size: 16px; line-height: 1.55; padding: 3px 0;
  overflow: hidden; caret-color: var(--accent);
}
.txt::placeholder { color: #777777; }

/* gouttière (façon Dynalist) : loupe = entrer dans l'item, +/− = replier la ramification.
   Toujours visibles : cachées derrière un survol elles étaient introuvables, et sur
   tactile un survol n'existe pas.

   Le − était en #616161 sur #1e1e1e : 2,8:1 de contraste, donc invisible. Le + replié,
   lui, était violet vif. D'où l'impression que « ça replie une fois puis ça ne marche
   plus » : le mécanisme basculait bien, mais la cible de 23 px du − ne se voyait pas et
   on la ratait. Le repli porte donc maintenant une PASTILLE, visible au repos, dans les
   deux sens. Ne pas redescendre ces couleurs. */
.gutter { flex: 0 0 46px; height: 27px; margin-top: 1px; display: flex; align-items: center; }
/* Ligne sans sous-texte : pas de +/− à montrer, la loupe glisse dans son créneau (contre la
   puce) et c'est le créneau de gauche qui reste vide — le trou part dans la marge au lieu de
   béer entre la loupe et la puce. La gouttière garde sa largeur : puce et texte restent alignés. */
.gutter.solo { flex-direction: row-reverse; }
.gzoom, .gfold {
  flex: 0 0 23px; height: 24px;
  display: flex; align-items: center; justify-content: center;
  background: none; border: none; padding: 0; cursor: pointer;
  border-radius: var(--r);
  transition: color .12s, background .12s;
}
.gzoom { color: #7d7d7d; }
.row:hover .gzoom { color: #a8a8a8; }
.gzoom:hover { color: var(--accent); background: #303030; }

/* Le créneau de repli d'une ligne SANS enfant est un <span class="ghost-slot">, pas un
   <button>. Tout le décor du repli est donc scopé sur "button.gfold" — sinon le survol
   peignait une pastille sur ce créneau vide, et une ligne sans sous-texte semblait
   pliable. Ne jamais styler ".gfold" nu. */
.ghost-slot { cursor: default; pointer-events: none; }
button.gfold { background: #2c2c2c; color: #b0b0b0; }
button.gfold:hover { color: var(--accent-hi); background: var(--accent-surface-2); }
/* branche repliée : le + doit sauter aux yeux, c'est le seul indice de contenu caché */
.row.packedrow button.gfold { color: var(--accent-hi); background: var(--accent-surface-2); }
.row.packedrow button.gfold:hover { color: #fff; background: var(--accent-surface-2); }

/* tactile : 23 px est sous le minimum touchable (~44 px), les taps tombaient à côté */
@media (hover: none), (max-width: 899px) {
  .gutter { flex: 0 0 58px; }
  .gzoom, .gfold { flex: 0 0 29px; height: 29px; }
  .gzoom { color: #949494; }
  button.gfold { color: #c4c4c4; background: #303030; }
  .row.packedrow button.gfold { color: var(--accent-hi); background: var(--accent-surface-2); }
}

/* la note s'aligne sous le texte : gouttière (46) + puce (22) */
.notearea {
  display: block; width: calc(100% - 72px); margin: 0 0 3px 68px;
  background: transparent; border: none;
  outline: none; resize: none;
  color: #8f8f8f; font-size: var(--fs-m); line-height: 1.5;
  padding: 1px 0 1px 16px; overflow: hidden; caret-color: var(--accent);
}
/* au repos : le tiret prend la place des 16 px, le texte reste au même endroit qu'en saisie */
.notearea.notedisp, .titlenote.notedisp { padding-left: 0; cursor: text; }
.nline { display: flex; }
.ndash { flex: 0 0 16px; color: #6f6f6f; }
.ntxt { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
/* saisie : la copie à tirets dessous, le textarea transparent dessus, mêmes retours à la ligne */
.notewrap { position: relative; }
.noteghost { position: absolute; top: 0; left: 0; pointer-events: none; }
.noteghost .ntxt { color: transparent; }
.noteinput { position: relative; overflow-wrap: anywhere; }

/* ---------- pièces d'une ligne : images et liens ---------- */
/* alignées sous le texte, comme la note : gouttière (46) + puce (22) */
.attach { margin: 2px 0 6px 68px; display: flex; flex-direction: column; gap: 6px; }
.imgs, .lnks { display: flex; flex-wrap: wrap; gap: 6px; }
.imgbtn {
  display: flex; padding: 0; background: #262626; border: 1px solid #2c2c2c; border-radius: var(--r);
  overflow: hidden; cursor: zoom-in; transition: border-color .12s;
}
.imgbtn:hover { border-color: var(--accent-mid); }
.thumb { display: block; height: 120px; max-width: 100%; width: auto; object-fit: cover; }
.thumb.imgwait { width: 160px; background: #262626; }
.thumb.imgko {
  display: flex; align-items: center; justify-content: center; width: 200px; padding: 0 12px;
  color: #8f8f8f; font-size: var(--fs-s); text-align: center;
}
.lnk {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%;
  background: #262626; border: 1px solid #2c2c2c; border-radius: var(--r);
  color: var(--accent); font-size: var(--fs-s); text-decoration: none; padding: 4px 8px;
  transition: border-color .12s, color .12s;
}
.lnk span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lnk svg { flex: 0 0 auto; }
.lnk:hover { border-color: var(--accent-mid); color: var(--accent-hi); }
.lnk:focus-visible { outline: 2px solid var(--accent-mid); outline-offset: 1px; }

/* image en grand : toucher à côté ferme */
.modalwrap.imgview { flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px; background: rgba(0, 0, 0, .86); cursor: zoom-out; }
.imgfull { max-width: 100%; max-height: calc(100dvh - 110px); object-fit: contain; border-radius: var(--r); cursor: default; }
.imgfull.imgwait { width: 120px; height: 120px; background: #262626; }
.imgfull.imgko { color: #dcddde; font-size: var(--fs-m); }
.imgbar { display: flex; gap: 8px; cursor: default; }

.kids { margin-left: 10px; padding-left: 10px; border-left: 1px solid #2b2b2b; }

.ghost {
  display: flex; align-items: center; gap: 6px;
  background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-m); padding: 7px 6px; margin-top: 4px; border-radius: var(--r);
}
.ghost:hover { color: var(--accent); background: #252525; }
.empty { color: #8f8f8f; font-size: var(--fs-m); padding: 14px 4px; }

/* écran vide (aucun document) : le texte est le bouton */
/* centré dans la hauteur visible sous l'en-tête ; la marge négative annule le grand bas de <main> */
.blank {
  padding: 0 4px; text-align: center;
  min-height: calc(100dvh - 190px); margin-bottom: -108px;
  display: flex; flex-direction: column; justify-content: center;
}
/* le relief couvre toute la zone de droite (pas le panneau ancré), derrière les boutons, sans prendre les clics */
.blank::before {
  content: ""; position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 0; pointer-events: none;
  background: var(--topo) center / cover no-repeat;
  /* le relief s'efface au milieu, là où sont les boutons ; « black » et pas un code couleur : la feuille
     claire calculée ne doit pas l'inverser */
  -webkit-mask-image: radial-gradient(ellipse 48% 58% at 50% 42%, transparent 30%, black 85%);
  mask-image: radial-gradient(ellipse 48% 58% at 50% 42%, transparent 30%, black 85%);
}
.onyx.docked .blank::before { left: 248px; }
/* Le relief derrière les documents a été retiré : fond uni.
   Il reste seulement sur l'accueil. */
.blank > * { position: relative; z-index: 1; }
.blanktitle { color: var(--accent-hi); font-size: var(--fs-xl); font-weight: 650; }
.blanksub { color: #8f8f8f; font-size: var(--fs-m); margin: 6px 0 24px; }
.blankgap { height: 22px; }
.blankact {
  display: flex; align-items: center; justify-content: center; gap: 9px;
  width: 100%; max-width: 280px; min-height: 44px; margin: 0 auto;
  background: none; border: none; cursor: pointer;
  color: var(--accent); font-size: var(--fs-l); padding: 8px 12px; border-radius: var(--r);
}
.blankact:hover { color: var(--accent-hi); background: #272727; }
.foot { margin-top: 28px; font-size: var(--fs-s); color: #8f8f8f; display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.donetoggle {
  display: flex; align-items: center; gap: 5px;
  background: none; border: none; cursor: pointer;
  color: #8f8f8f; font-size: var(--fs-s); padding: 2px 4px; border-radius: var(--r);
}
.donetoggle:hover { color: var(--accent); background: #252525; }

.pal {
  width: 22px; height: 22px; border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, .14);
  cursor: pointer; padding: 0; transition: transform .1s;
}
.pal:hover { transform: scale(1.15); }
.p0 { background: #2a2a2a; color: #8a8a8a; display: flex; align-items: center; justify-content: center; }
.p1 { background: #5a2a26; }
.p2 { background: #5e3d22; }
.p3 { background: #55491f; }
.p4 { background: #2c4a32; }
.p5 { background: #26425c; }
.p6 { background: #403a66; }

.toast {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: 78px; z-index: 31;
  display: flex; align-items: center; gap: 10px;
  background: #2b2b2b; border: 1px solid var(--accent-surface-2);
  color: var(--accent-hi); font-size: var(--fs-m); padding: 8px 12px; border-radius: var(--r-lg);
  box-shadow: 0 6px 24px rgba(0, 0, 0, .45);
}
.toast button {
  display: flex; align-items: center; gap: 5px;
  background: var(--accent-surface-2); border: none; color: var(--accent-hi);
  border-radius: var(--r); padding: 5px 10px; cursor: pointer; font-size: var(--fs-s);
}
.toast button:hover { background: var(--accent-surface-2); }

.modalwrap {
  position: fixed; inset: 0; z-index: 50;
  background: rgba(0, 0, 0, .5);
  display: flex; align-items: flex-start; justify-content: center;
  padding: 60px 14px 20px;
}
.switcher {
  width: 100%; max-width: 560px; max-height: 70vh;
  background: #252525; border: 1px solid #3b3b3b; border-radius: var(--r-lg);
  box-shadow: 0 20px 60px rgba(0, 0, 0, .6);
  display: flex; flex-direction: column; overflow: hidden;
}
.swinput {
  display: flex; align-items: center; gap: 9px;
  padding: 12px 14px; border-bottom: 1px solid #333333; color: #8f8f8f;
}
.swinput input { flex: 1; background: none; border: none; outline: none; color: #e6e6e6; font-size: var(--fs-l); }
.swlist { overflow-y: auto; padding: 6px; }
.swrow {
  display: flex; align-items: center; gap: 9px; width: 100%;
  background: none; border: none; cursor: pointer; text-align: left;
  color: #cacaca; font-size: var(--fs-m); padding: 9px 10px; border-radius: var(--r);
}
.swrow.sel { background: rgba(143, 179, 154, .15); color: var(--accent-hi); }
.swrow svg { flex: 0 0 auto; color: var(--accent-solid); }
.swlabel { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.swsub { flex: 0 0 auto; max-width: 35%; font-size: var(--fs-xs); color: var(--accent-solid); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.swempty { padding: 16px; color: #8f8f8f; font-size: var(--fs-m); }

.modal {
  width: 100%; max-width: 600px; max-height: 82vh;
  background: #252525; border: 1px solid #3b3b3b; border-radius: var(--r-lg);
  box-shadow: 0 20px 60px rgba(0, 0, 0, .6);
  display: flex; flex-direction: column; gap: 10px; padding: 14px;
}
.mhead { display: flex; align-items: center; justify-content: space-between; font-size: var(--fs-l); font-weight: 600; color: #e6e6e6; }
.mtabs { display: flex; gap: 6px; }
.mtabs button {
  background: #1f1f1f; border: 1px solid #333333; border-radius: var(--r);
  color: #9b9b9b; font-size: var(--fs-s); padding: 6px 10px; cursor: pointer;
}
.mtabs button.on { background: rgba(143, 179, 154, .18); border-color: var(--accent-mid); color: var(--accent-hi); }
.mnote { font-size: var(--fs-s); color: #909090; line-height: 1.55; }
.mnote b { color: #c4c4c4; font-weight: 600; }
.merr { font-size: var(--fs-s); color: #e07b7b; }
.mfile { justify-content: center; padding: 11px; }
.msep { display: flex; align-items: center; gap: 10px; color: #8f8f8f; font-size: var(--fs-xs); margin-top: 4px; }
.msep::before, .msep::after { content: ""; flex: 1; height: 1px; background: #333333; }
.mtext {
  flex: 1; min-height: 200px; width: 100%;
  background: #1c1c1c; border: 1px solid #333333; border-radius: var(--r);
  color: #cacaca; font-size: var(--fs-s); line-height: 1.5;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  padding: 10px; resize: none; outline: none; white-space: pre; overflow: auto;
}
.mtext:focus { border-color: var(--accent-mid); }
.mrow { display: flex; gap: 8px; justify-content: flex-end; }
.mbtn {
  display: flex; align-items: center; gap: 7px;
  background: #2f2f2f; border: 1px solid #3e3e3e; border-radius: var(--r);
  color: var(--accent-hi); font-size: var(--fs-m); padding: 8px 12px; cursor: pointer;
}
.mbtn:hover { background: #393939; }
.mbtn.primary { background: var(--accent-solid); border-color: var(--accent-mid); color: #ededed; }
.mbtn.primary:hover { background: var(--accent-solid-hover); }

.loading { min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #1e1e1e; color: #8f8f8f; }

@media (hover: none), (max-width: 899px) {
  /* la note suit la gouttière élargie : 58 + puce 22 */
  .notearea { width: calc(100% - 84px); margin-left: 80px; }
  .attach { margin-left: 80px; }
  .selnode > .notearea { padding-left: 96px; }
  .selnode > .notearea.notedisp { padding-left: 80px; }
  .gzoom svg, .gfold svg { width: 15px; height: 15px; }
}

/* Tactile : il n'y a pas de survol. Tout ce qui n'apparaissait qu'au :hover était
   simplement introuvable au doigt — y compris la copie d'une cellule et le menu •••. */
@media (hover: none) {
  .sbmore { opacity: .75; }
  .trow button { opacity: .8; }
  .sbrow { min-height: 40px; }
  .sbgrip { flex: 0 0 30px; color: #767676; }
  .sbunpin, .sbmore { padding: 9px 7px; }
  /* la croix prend toute la hauteur de l'onglet : à 32 px elle se ratait au doigt */
  .tabmain { padding: 11px 2px 11px 10px; }
  .tabx { align-self: stretch; padding: 0 10px 0 6px; }
}

@media (max-width: 540px) {
  main { padding: 16px 12px 140px; }
  .save .lbl, .save .lbl.swap { display: none; }
  .save.error .lbl { display: inline; }
  .foot .hint { display: none; }
  /* écran étroit : la gouttière mangerait la moitié de la ligne */
  .gutter { flex: 0 0 52px; }
  .gzoom, .gfold { flex: 0 0 27px; height: 28px; }
  .notearea { width: calc(100% - 78px); margin-left: 74px; }
  .attach { margin-left: 74px; }
  .selnode > .notearea { padding-left: 90px; }
  .selnode > .notearea.notedisp { padding-left: 74px; }
  .kids { margin-left: 6px; padding-left: 6px; }
}
/* ---------- repli : pastille plus petite, ouverture en douceur ---------- */
/* La zone qui répond garde sa taille ; seule la pastille dessinée rétrécit (16 px, trait de 10). */
button.gfold, button.gfold:hover, .row.packedrow button.gfold, .row.packedrow button.gfold:hover { background: none; }
button.gfold svg {
  width: 16px; height: 16px; padding: 3px; border-radius: var(--r-xs);
  background: #2c2c2c; transition: background .12s;
}
button.gfold:hover svg, .row.packedrow button.gfold svg { background: var(--accent-surface-2); }
/* Ordi à la souris : comme Dynalist, loupe et +/− n'apparaissent qu'au survol de la ligne, en gris
   et sans pastille.
   Une branche repliée reste repérable au repos par l'anneau gris autour de sa puce.
   Tactile et petit écran : rien ne change, tout reste visible, il n'y a pas de survol. */
@media (hover: hover) and (min-width: 900px) {
  .gzoom, button.gfold { opacity: 0; transition: opacity .12s, color .12s, background .12s; }
  .row:hover .gzoom, .row:hover button.gfold, .gzoom:focus-visible, button.gfold:focus-visible { opacity: 1; }
  button.gfold, .row.packedrow button.gfold { color: #a8a8a8; }
  /* survol : seule l'icône s'éclaire, sans carré gris derrière */
  button.gfold:hover, .row.packedrow button.gfold:hover { color: #e6e6e6; background: none; }
  .gzoom:hover { color: #e6e6e6; background: none; }
  button.gfold svg, button.gfold:hover svg, .row.packedrow button.gfold svg { background: none; }
  /* branche repliée : anneau discret, la puce garde le gris des autres */
  .bullet.packed span { background: #7c7c7c; box-shadow: 0 0 0 3px #343434; }
  .bullet.packed:hover span { background: var(--accent); box-shadow: 0 0 0 4px rgba(143, 179, 154, .2); }
  /* ☰ dans la marge, à gauche de la loupe : la gouttière garde sa largeur, le texte ne bouge pas */
  .gutter { position: relative; }
  .gmenu {
    position: absolute; right: 100%; top: 0; bottom: 0; margin: auto 0;
    width: 23px; height: 24px;
    display: flex; align-items: center; justify-content: center;
    background: none; border: none; padding: 0; cursor: pointer;
    color: #7d7d7d; opacity: 0; transition: opacity .12s, color .12s;
  }
  /* croix d'onglet : carré de survol symétrique, croix au centre (avant 4 px à gauche, 9 à droite).
     La marge droite garde les 12 px entre la croix et le bord de l'onglet. */
  .tabx { padding: 6px; margin-right: 6px; }
  /* ligne sans sous-texte : la loupe a glissé contre la puce, le ☰ la suit (pas de trou entre les deux) */
  .gutter.solo .gmenu { right: auto; left: 0; }
  .row:hover .gmenu, .gmenu.on, .gmenu:focus-visible { opacity: 1; }
  .row:hover .gmenu { color: #a8a8a8; }
  .gmenu:hover, .gmenu.on { color: #e6e6e6; }
}
/* Ordi, comme Dynalist : les puces s'alignent sous le titre, la gouttière (46 px) et le ☰ passent dans
   la marge. Seulement s'il y a la place : il faut ~70 px à gauche de <main>,
   soit 760 + 2 × 57 px de large ; panneau ancré (248 px), dès 1140 px. Sinon, rien ne bouge. */
@media (hover: hover) and (min-width: 900px) {
  .onyx:not(.docked) main > .node { margin-left: -46px; }
}
@media (hover: hover) and (min-width: 1140px) {
  .onyx.docked main > .node { margin-left: -46px; }
}
/* panneau ancré et fenêtre étroite : <main> colle au panneau, ses 20 px de marge ne suffisent pas au ☰ (23 px) */
@media (hover: hover) and (min-width: 900px) and (max-width: 1023px) {
  .onyx.docked main { padding-left: 30px; }
}
.rowmenu {
  position: fixed; z-index: 40; min-width: 220px;
  background: rgba(38, 38, 38, .97);
  border: 1px solid #3b3b3b; border-radius: var(--r-lg); padding: 4px;
  box-shadow: 0 10px 34px rgba(0, 0, 0, .55);
}
.rmcolors {
  display: flex; gap: 8px; align-items: center;
  padding: 8px 8px 10px; margin-bottom: 4px; border-bottom: 1px solid #333;
}
.rowmenu > button {
  display: flex; align-items: center; gap: 9px; width: 100%;
  background: none; border: none; cursor: pointer;
  color: #c4c4c4; font-size: var(--fs-m); text-align: left;
  padding: 7px 8px; border-radius: var(--r);
}
.rowmenu > button:hover { background: #343434; color: var(--accent-hi); }
.rowmenu kbd { margin-left: auto; font: inherit; font-size: var(--fs-xs); color: #7d7d7d; }
/* Supprimer : à part, en bas, rouge seulement au survol (mêmes couleurs que « Supprimer » du panneau) */
.rowmenu > button.rmdel { margin-top: 4px; position: relative; }
.rowmenu > button.rmdel::before { content: ""; position: absolute; left: 4px; right: 4px; top: -3px; border-top: 1px solid #333; }
.rowmenu > button.rmdel:hover, .rowmenu > button.rmdel:active { color: #e07b7b; background: #382b2b; }
/* Au doigt : ☰ au bout de la ligne active (40 px touchables, marges négatives pour ne pas grandir la ligne) */
.rmob {
  flex: 0 0 40px; height: 40px; margin: -3px -8px -3px 2px; align-self: flex-start;
  display: flex; align-items: center; justify-content: center;
  background: none; border: none; padding: 0; border-radius: var(--r); cursor: pointer;
  color: #949494; -webkit-tap-highlight-color: transparent;
}
.rmob.on { color: var(--accent); }
/* ... et son menu monte du bas de l'écran, au-dessus du clavier, gros boutons pour le pouce */
.rowmenu.sheet {
  left: 0; right: 0; bottom: 0; min-width: 0;
  border-width: 1px 0 0; border-radius: 14px 14px 0 0;
  padding: 10px 10px calc(10px + env(safe-area-inset-bottom));
}
.rmmove { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding-bottom: 6px; }
.rmmove button {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px;
  min-height: 60px; background: #2c2c2c; border: none; border-radius: var(--r);
  color: #c4c4c4; font-size: var(--fs-s); cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.rmmove button:active { background: #363636; color: var(--accent-hi); }
.rowmenu.sheet .rmcolors { justify-content: space-between; padding: 10px 6px 12px; }
.rowmenu.sheet .pal { width: 36px; height: 36px; }
.rowmenu.sheet > button { min-height: 48px; font-size: var(--fs-l); gap: 12px; }
/* hauteur animée sans la connaître : une grille dont la rangée passe de 0fr à 1fr */
.kidswrap { display: grid; grid-template-rows: 1fr; }
.kidswrap > .kids { min-height: 0; }
.kidswrap.kopen > .kids, .kidswrap.kclose > .kids { overflow: hidden; }
.kidswrap.kopen { animation: kopen .14s ease-out; }
.kidswrap.kclose { animation: kclose .11s ease-in forwards; }
@keyframes kopen { from { grid-template-rows: 0fr; opacity: 0; } }
@keyframes kclose { to { grid-template-rows: 0fr; opacity: 0; } }

/* ---------- lignes et documents déplaçables ---------- */
.bullet { touch-action: none; cursor: grab; }
.dropline {
  display: none; position: fixed; z-index: 45; height: 2px; border-radius: 1px;
  background: var(--accent-mid); pointer-events: none;
}
.dropline::before {
  content: ""; position: absolute; left: -3px; top: -3px; width: 8px; height: 8px;
  border-radius: 50%; background: var(--accent-mid);
}
.node.dragrow { opacity: .4; }
.onyx.linedrag, .onyx.linedrag * { cursor: grabbing !important; user-select: none; -webkit-user-select: none; }
.sbmain { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.sbrow.dragging, .sbrow.dragging .sbmain { cursor: grabbing; }

/* ---------- onglets déplaçables ---------- */
.tab { touch-action: pan-x; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.tabbar.sorting, .tabbar.sorting .tab, .tabbar.sorting .tab button { cursor: grabbing; }
.tabbar.sorting .tab { transition: transform .12s ease; }
.tabbar.sorting .tab.dragging {
  transition: none; z-index: 5; background: #2a2a2a;
  box-shadow: 0 6px 18px rgba(0, 0, 0, .5), inset 0 2px 0 var(--accent-mid);
}
.tabbar.sorting .tab.dragging::before, .tabbar.sorting .tab.dragging::after { display: none; }

/* ---------- menu réglages du panneau ---------- */
.sbactions button.on { background: #2a2a2a; color: var(--accent); }
.sbmenu.acct { margin: 0 8px 8px; }
/* choix du thème : une coche au bout du thème actif */
.sbmenu .themeon { margin-left: auto; color: var(--accent); }

/* ---------- mobile ---------- */
/* Pas de flash gris au toucher, pas de texte regonflé par le navigateur, pas d'attente de
   double-tap sur les boutons. La poignée de glisser garde son touch-action: none. */
.onyx { -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
.onyx button:not(.sbgrip) { touch-action: manipulation; }
/* dvh : la hauteur suit la barre d'adresse mobile qui se replie, 100vh la dépassait */
.onyx, .loading { min-height: 100dvh; }
/* app installée, plein écran : rien sous l'encoche ni sous la barre de gestes */
.topbar { padding-top: env(safe-area-inset-top); }
.sidebar { padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
.toast { bottom: calc(78px + env(safe-area-inset-bottom)); }

/* Au doigt : tout ce qui se touche fait au moins 40 px. */
@media (hover: none), (max-width: 540px) {
  .hamburger, .sbactions button, .sbunpin, .sbmore, .trow button {
    min-width: 40px; min-height: 40px; align-items: center; justify-content: center;
  }
  .xbtn { min-width: 32px; min-height: 32px; align-items: center; justify-content: center; }
  .sbrow { min-height: 44px; }
  .sbmain { font-size: var(--fs-l); padding-top: 10px; padding-bottom: 10px; }
  .sbmenu button { min-height: 44px; font-size: var(--fs-l); }
  .sbfoot button { min-height: 44px; font-size: var(--fs-m); }
  .trashhead, .trow, .tempty, .ghost, .donetoggle { min-height: 40px; }
  .crumb { padding: 8px 6px; font-size: var(--fs-m); }
  .tagchip { min-height: 36px; padding: 6px 12px; font-size: var(--fs-m); }
  .lnk { min-height: 40px; padding: 8px 12px; font-size: var(--fs-m); }
  .mbtn, .mtabs button { min-height: 44px; font-size: var(--fs-m); }
  .swrow { min-height: 44px; }
  /* la case fait 15 px : la zone qui répond est plus grande que le dessin */
  .ckb { position: relative; }
  .ckb::after { content: ""; position: absolute; inset: -10px -3px; }
}

@media (max-width: 540px) {
  header { padding: 0 6px 0 4px; gap: 2px; }
  main { padding-bottom: calc(140px + env(safe-area-inset-bottom)); }
  .sidebar { width: min(320px, 86vw); max-width: none; }
  /* 16 px dans tout ce qui se tape : lisible au bras tendu, et iOS ne zoome pas au focus */
  .sbrename input, .td input, .swinput input { font-size: 16px; }
  /* le texte des lignes en 18 px, plus clair, puces plus grosses : à 16 px gris il paraissait fin
     à côté de Dynalist */
  .txt { font-size: 18px; color: #ececec; }
  .bullet span { width: 8px; height: 8px; background: #a8a8a8; }
  .notearea { font-size: var(--fs-l); }
  /* lignes plus hautes (40 px au lieu de 31) : la gouttière et la puce suivent pour rester
     centrées sur la première ligne de texte. Note : gouttière 60 + puce 22. */
  .txt { padding: 6px 0; }
  .row.c1 .txt, .row.c2 .txt, .row.c3 .txt, .row.c4 .txt, .row.c5 .txt, .row.c6 .txt { padding: 0 4px; margin: 6px 0 6px -4px; }
  .gutter { flex: 0 0 60px; height: 38px; }
  .gzoom, .gfold { flex: 0 0 30px; height: 37px; }
  .bullet { height: 38px; }
  .ckb { margin-top: 12px; }
  .notearea { width: calc(100% - 86px); margin-left: 82px; }
  .attach { margin-left: 82px; }
  .thumb { height: 96px; }
  .selnode > .notearea { padding-left: 98px; }
  .selnode > .notearea.notedisp { padding-left: 82px; }
  .modalwrap { padding: 16px 10px; }
  .modal, .switcher { max-height: 88dvh; }
}

/* Téléphone : la loupe disparaît, toucher la puce fait déjà « entrer dans la ligne ».
   La gouttière ne garde que le +/−, le texte se rapproche du bord gauche de 30 px.
   Note et pièces jointes suivent : gouttière 30 + puce 22. */
@media (hover: none), (max-width: 899px) {
  .gzoom { display: none; }
  .gutter, .gutter.solo { flex: 0 0 30px; }
  .notearea { width: calc(100% - 56px); margin-left: 52px; }
  .attach { margin-left: 52px; }
  .selnode > .notearea { padding-left: 68px; }
  .selnode > .notearea.notedisp { padding-left: 52px; }
}

@media (prefers-reduced-motion: reduce) {
  .onyx *, .sidebar { transition: none !important; animation: none !important; }
}
`;
