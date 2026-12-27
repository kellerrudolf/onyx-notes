/* Canvas : un tableau infini de cartes, d'images et de cadres reliés par des flèches.
   Fichier à part parce que tout y est propre au canvas (React Flow, ses nœuds, son CSS) : App.jsx ne
   fait que le monter et lui passer `onCommit`, qui écrit dans les notes et dans l'historique global.

   Données (dans data.docs[id]) :
   { kind: "canvas", title, nodes: [Node], edges: [Edge] }
   Node = { id, type: "text" | "image" | "group", x, y, w, h, text?, path?, label?, color? }
   Edge = { id, from, to, fs?, ts?, label? }   // fs / ts = côté de départ / d'arrivée : t r b l
   Champ absent = valeur par défaut (pas de couleur, pas de texte, pas d'étiquette).

   Le zoom et la position de la vue ne vont PAS dans les notes (sinon chaque déplacement repartirait
   au serveur) : ils restent sur l'appareil, dans `onyx-canvas-view`.

   Pendant un glisser, React Flow travaille sur une copie locale des nœuds ; on n'écrit dans les notes
   qu'au lâcher. Sinon le gros composant d'App se re-rendrait à chaque mouvement de souris. */
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Handle, Position, NodeResizer, MiniMap,
  BaseEdge, EdgeLabelRenderer, getBezierPath, MarkerType, ConnectionMode, useReactFlow,
  applyNodeChanges, applyEdgeChanges,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { StickyNote, ImagePlus, Frame, Maximize, Trash2, X, Scan, ClipboardPaste, Map as MapIcon, Bold, Italic, AlignCenter, Pencil, Check, Hand, Type, Highlighter, Eraser, Captions } from "lucide-react";
import { imageUrl } from "./storage";
import { themed, themedColor, paper } from "./theme";

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const VIEW_KEY = "onyx-canvas-view";
/* écran sans souris (téléphone) : là, le pincement à deux doigts reste celui de React Flow */
const TOUCH = typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(hover: none)").matches;
const CARD_W = 260;
const CARD_H = 44; // une ligne de texte et ses marges
const round = (v) => Math.round(v);
const EMPTY = []; // même tableau à chaque rendu : un [] neuf relancerait les effets en boucle
const RF_TYPE = { text: "cvtext", image: "cvimage", group: "cvgroup", draw: "cvdraw", pt: "cvpt" };
const SUB = "~sub";             // c.editing = id + SUB : on écrit le sous-texte de la carte
const DEF_SIZE = 14;            // taille du texte d'une carte sans réglage
const SIZES = [18, 24, 32];     // les trois tailles toutes prêtes de la barre
const PEN_W = [2, 4, 8];        // épaisseurs du stylo
const HL_W = [12, 20, 32];      // épaisseurs du surligneur
const PT = 12;                  // bout libre d'une flèche : un carré de 12, la pointe en son centre
const SIDE = { t: Position.Top, r: Position.Right, b: Position.Bottom, l: Position.Left };
const OPP = { t: "b", r: "l", b: "t", l: "r" };
const COLOR_NAMES = ["Sans couleur", "Rouge", "Orange", "Jaune", "Vert", "Bleu", "Violet"];
/* les six couleurs en clair, mêmes valeurs que .k1 à .k6 du CSS (les pointes de flèche en ont besoin en dur) */
const HEX = [null, "#c4675c", "#c98a52", "#bba453", "#6f9e7c", "#5f93c4", "#8b7fd0"];
const EDGE_GREY = "#6f6f6f";
const EDGE_ON = "#a9c7b3";
/* Copier une zone : la copie vit sur l'appareil (elle passe d'un canvas à l'autre). Dans le presse-papiers
   du système on écrit seulement une marque : Ctrl+V la reconnaît, et si entre-temps on a copié autre
   chose ailleurs, c'est cette autre chose qui se colle. */
const CLIP_KEY = "onyx-canvas-clip";
const CLIP_MARK = "onyx-canvas-clip:";
const readClip = () => {
  try { const c = JSON.parse(localStorage.getItem(CLIP_KEY)); return c && Array.isArray(c.nodes) && c.nodes.length ? c : null; } catch (e) { return null; }
};
/* mini-carte : ouverte ou non, et sa taille, propres à l'appareil */
const MAP_KEY = "onyx-canvas-minimap";
const MAP_DEF = { open: false, w: 220, h: 150 };
const readMap = () => {
  try { return { ...MAP_DEF, ...(JSON.parse(localStorage.getItem(MAP_KEY)) || {}) }; } catch (e) { return MAP_DEF; }
};

const readView = (docId) => {
  try { return (JSON.parse(localStorage.getItem(VIEW_KEY)) || {})[docId] || null; } catch (e) { return null; }
};
const saveView = (docId, v) => {
  try {
    const all = JSON.parse(localStorage.getItem(VIEW_KEY)) || {};
    all[docId] = { x: round(v.x), y: round(v.y), zoom: Math.round(v.zoom * 1000) / 1000 };
    localStorage.setItem(VIEW_KEY, JSON.stringify(all));
  } catch (e) {}
};

/* recherche du haut : une carte qui ne contient pas le mot s'efface à moitié */
const nodeText = (n) => ((n.text || "") + " " + (n.sub || "") + " " + (n.label || "")).toLowerCase();

/* nœuds des notes -> nœuds React Flow. La sélection et la mesure viennent de l'état local précédent. */
function toNodes(list, prev, q, pick) {
  const old = {};
  prev.forEach((p) => { old[p.id] = p; });
  const groups = list.filter((n) => n.type === "group");
  const rest = list.filter((n) => n.type !== "group");
  /* les cadres d'abord : ils passent sous les cartes */
  return [...groups, ...rest].map((n) => ({
    id: n.id,
    type: RF_TYPE[n.type] || "cvtext",
    position: { x: n.x, y: n.y },
    width: n.w,
    height: n.h,
    zIndex: n.type === "group" ? 0 : n.type === "draw" ? 2 : n.type === "pt" ? 3 : 1,
    selected: pick ? pick.has(n.id) : !!(old[n.id] && old[n.id].selected),
    ...(old[n.id] && old[n.id].measured ? { measured: old[n.id].measured } : {}),
    className: n.type === "group" ? "cvgroupnode" : n.type === "draw" ? "cvdrawnode" : n.type === "pt" ? "cvptnode" : undefined,
    data: { n, dim: !!q && !nodeText(n).includes(q) },
  }));
}

function toEdges(list, prev, nodes) {
  const ids = new Set(nodes.map((n) => n.id));
  const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
  return list
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .map((e) => ({
      id: e.id,
      source: e.from,
      target: e.to,
      sourceHandle: e.fs || null,
      targetHandle: e.ts || null,
      type: "cv",
      selected: sel.has(e.id),
      data: { label: e.label || "", color: e.color },
    }));
}

/* ---------- texte d'une carte : un peu de Markdown, rendu en éléments React (jamais en HTML) ---------- */
const INLINE_RX = /(\*\*[^*\n]+\*\*|\*[^\s*](?:[^*\n]*[^\s*])?\*|(?:https?:\/\/|www\.)[^\s<>"'`]+|#[\p{L}\p{N}_-]+)/gu;
function inline(s, k) {
  const out = [];
  let last = 0;
  let m;
  INLINE_RX.lastIndex = 0;
  while ((m = INLINE_RX.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    const key = k + ":" + m.index;
    if (t.startsWith("**")) out.push(<b key={key}>{t.slice(2, -2)}</b>);
    else if (t.startsWith("*")) out.push(<i key={key}>{t.slice(1, -1)}</i>);
    else if (t.startsWith("#")) out.push(<span className="cvtag" key={key}>{t}</span>);
    else {
      const clean = t.replace(/[.,;:!?)\]}]+$/, "");
      const href = /^www\./i.test(clean) ? "https://" + clean : clean;
      let ok = false;
      try { const u = new URL(href); ok = u.protocol === "https:" || u.protocol === "http:"; } catch (e) {}
      if (ok) {
        out.push(
          <a key={key} className="nodrag nopan" href={href} target="_blank" rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>{clean}</a>
        );
        if (t.length > clean.length) out.push(t.slice(clean.length));
      } else out.push(t);
    }
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

function renderMd(text) {
  return text.split("\n").map((ln, i) => {
    let m;
    if ((m = ln.match(/^(#{1,3})\s+(.*)$/))) return <div key={i} className={"cvh" + m[1].length}>{inline(m[2], i)}</div>;
    if ((m = ln.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      const done = m[1] !== " ";
      return (
        <div key={i} className={"cvtask" + (done ? " done" : "")}>
          <span className="cvbox">{done ? "✓" : ""}</span><span>{inline(m[2], i)}</span>
        </div>
      );
    }
    if ((m = ln.match(/^(\s*)[-*]\s+(.*)$/))) {
      const depth = Math.min(4, Math.floor(m[1].length / 2));
      return <div key={i} className="cvli" style={{ marginLeft: depth * 14 }}>{inline(m[2], i)}</div>;
    }
    if (!ln.trim()) return <div key={i} className="cvgap" />;
    return <div key={i} className="cvp">{inline(ln, i)}</div>;
  });
}

/* ---------- nœuds ---------- */
const Ctx = createContext(null);
const kcls = (c) => (c ? " k" + c : "");

/* Quatre points d'accroche, visibles au survol d'une carte. Au doigt le canvas est en lecture seule :
   il n'y a rien à relier, donc pas besoin de les montrer sans survol. */
function Handles() {
  const c = useContext(Ctx);
  return ["t", "r", "b", "l"].map((s) => (
    <Handle key={s} id={s} type="source" position={SIDE[s]} isConnectable={c.editable} className="cvh" />
  ));
}

function Resizer({ id, selected, min, keep }) {
  const c = useContext(Ctx);
  if (!c.editable) return null;
  return (
    <NodeResizer
      isVisible={selected}
      minWidth={min[0]}
      minHeight={min[1]}
      keepAspectRatio={!!keep}
      onResizeEnd={(e, p) => c.patch(id, { x: round(p.x), y: round(p.y), w: round(p.width), h: round(p.height) }, true)}
    />
  );
}

/* Champ en cours de frappe. Sa valeur vit ICI tant qu'on écrit : elle ne peut pas attendre l'aller-retour
   par les notes (App, puis React Flow), sinon une frappe rapide est effacée entre-temps (vu au test : une
   lettre sur trois sautait). ⌘Z dans le champ annule la frappe du champ, pas tout le canvas. */
function Draft({ as, initial, onValue, onDone, enterDone, grow, growW, marks, onTab, ...rest }) {
  const [v, setV] = useState(initial || "");
  const ref = useRef(null);
  const Tag = as || "input";
  /* grow : le champ prend la hauteur de son texte, la carte se mesure ensuite sur lui */
  const size = (el) => {
    if (!el) return;
    if (growW) { el.style.width = "0px"; el.style.width = el.scrollWidth + 2 + "px"; } // texte libre : sans retour à la ligne
    if (grow) { el.style.height = "0px"; el.style.height = el.scrollHeight + "px"; }
  };
  useLayoutEffect(() => size(ref.current), []);
  const put = (nv, el) => { setV(nv); size(el); onValue(nv, el); };
  return (
    <Tag
      {...rest}
      ref={ref}
      autoFocus
      value={v}
      {...(Tag === "input" ? { size: Math.max(8, v.length + 1) } : {})}
      onFocus={(e) => { const el = e.target; el.setSelectionRange(el.value.length, el.value.length); }}
      onChange={(e) => put(e.target.value, e.target)}
      onBlur={onDone}
      onKeyDown={(e) => {
        const k = e.key.toLowerCase();
        const mod = e.ctrlKey || e.metaKey;
        if (mod && (k === "z" || k === "y")) e.stopPropagation();
        else if (marks && mod && (k === "b" || k === "i")) {
          /* Ctrl+B / Ctrl+I : entoure la sélection de ** ou * (le Markdown des cartes) */
          e.preventDefault();
          e.stopPropagation();
          const el = e.currentTarget;
          const m = k === "b" ? "**" : "*";
          const a = el.selectionStart, b = el.selectionEnd;
          const nv = v.slice(0, a) + m + v.slice(a, b) + m + v.slice(b);
          el.value = nv;
          el.setSelectionRange(a + m.length, b + m.length);
          put(nv, el);
        } else if (onTab && e.key === "Tab" && !e.shiftKey) { e.preventDefault(); onTab(); }
        else if (e.key === "Escape" || (enterDone && e.key === "Enter")) { e.preventDefault(); e.currentTarget.blur(); }
      }}
    />
  );
}

/* Carte : un texte (un peu de Markdown) et, en dessous, un sous-texte gris facultatif (n.sub).
   Réglages de la carte entière, absents = défaut : size (px), bold, italic, align ("center").
   Texte libre : le même nœud sans cadre ni fond, sans retour à la ligne automatique ;
   il prend la largeur et la hauteur de son texte, pas de sous-texte ni de poignées de taille. */
function TextNode({ id, data, selected }) {
  const c = useContext(Ctx);
  const n = data.n;
  const ed = c.editing === id ? "text" : c.editing === id + SUB ? "sub" : null;
  const body = useRef(null);
  /* La carte suit son contenu : elle grandit, et rétrécit quand on efface. Pour mesurer le contenu seul, on écrase un instant la hauteur du corps : sinon il
     fait toute la carte et ne dit jamais qu'il a moins besoin. */
  const free = !!n.free;
  const need = () => {
    const el = body.current;
    /* un champ en cours d'écriture se recale d'abord (sa taille de police a pu changer) */
    el.querySelectorAll("textarea").forEach((t) => {
      if (free) { t.style.width = "0px"; t.style.width = t.scrollWidth + 2 + "px"; }
      t.style.height = "0px"; t.style.height = t.scrollHeight + "px";
    });
    const keep = el.style.height;
    el.style.height = "0px";
    const h = Math.max(free ? 0 : CARD_H, Math.ceil(el.scrollHeight + 2));
    el.style.height = keep;
    if (!free) return { h };
    const cs = getComputedStyle(el);
    const inner = Math.max(...[...el.children].map((k) => k.offsetWidth), 8);
    return { h, w: Math.ceil(inner + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 2) };
  };
  const refit = (p) => {
    const m = need();
    if (m.h !== n.h) p.h = m.h;
    if (m.w && m.w !== n.w) p.w = m.w;
    return p;
  };
  const typed = useRef(false);
  const onValue = (key) => (v) => {
    typed.current = true;
    c.patch(id, refit({ [key]: key === "sub" ? v || undefined : v }), false);
  };
  /* taille, gras, italique ou sous-texte changés : la carte se recale aussi (pas au premier affichage,
     une carte agrandie à la main garde sa taille) */
  const fmt = [n.size, n.bold, n.italic, n.align, n.sub ? 1 : 0, ed === "sub" ? 1 : 0].join("|");
  const last = useRef(fmt);
  useLayoutEffect(() => {
    if (last.current === fmt) return;
    last.current = fmt;
    if (!c.editable || !body.current) return;
    const p = refit({});
    if (Object.keys(p).length) c.patch(id, p, false);
  }, [fmt]);
  /* En sortant de l'écriture, on se recale sur le texte affiché : les ** et * du Markdown prennent de
     la place dans le champ et plus à l'affichage (une ligne vide restait sous le texte). */
  useLayoutEffect(() => {
    if (ed || !typed.current || !body.current) return;
    typed.current = false;
    const p = refit({});
    if (Object.keys(p).length) c.patch(id, p, false);
  }, [ed]);
  const main = { fontWeight: n.bold ? 700 : undefined, fontStyle: n.italic ? "italic" : undefined };
  /* un clic dans la barre (taille précise) ne termine pas l'écriture : on y revient avec Entrée */
  const done = (key) => (e) => {
    if (e && e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".cvbar")) return;
    c.setEditing((x) => (x === key ? null : x));
  };
  return (
    <div
      className={"cvcard" + (free ? " free" : "") + kcls(n.color) + (selected ? " sel" : "") + (data.dim ? " cvdim" : "") + (ed ? " editing" : "") + (n.align === "center" ? " center" : "")}
      style={n.size ? { fontSize: n.size } : undefined}
    >
      {!free && <Resizer id={id} selected={selected && !ed} min={[120, 44]} />}
      <Handles />
      <div className="cvbody" ref={body}>
        {ed === "text" ? (
          <Draft
            as="textarea"
            grow
            growW={free}
            marks
            className="cvta nodrag nowheel nopan"
            style={main}
            initial={n.text}
            placeholder="Écris ici…"
            onValue={onValue("text")}
            onDone={done(id)}
            onTab={free ? undefined : () => c.setEditing(id + SUB)}
          />
        ) : (
          <div className="cvmain" style={main}>
            {n.text ? renderMd(n.text) : ed ? null : <span className="cvph">{c.editable ? "Double-clique pour écrire" : ""}</span>}
          </div>
        )}
        {free ? null : ed === "sub" ? (
          <Draft
            as="textarea"
            grow
            className="cvta cvsub nodrag nowheel nopan"
            initial={n.sub}
            placeholder="Sous-texte…"
            onValue={onValue("sub")}
            onDone={done(id + SUB)}
          />
        ) : n.sub ? (
          <div className="cvsub" onDoubleClick={(e) => { if (c.editable) { e.stopPropagation(); c.setEditing(id + SUB); } }}>{n.sub}</div>
        ) : null}
      </div>
    </div>
  );
}

/* Trait de stylo : un chemin SVG (n.d) dessiné dans sa boîte d'origine vw × vh, étiré si on la
   redimensionne. Seul le trait capte la souris : on clique à travers le vide autour.
   n.fill : trait fait avec le stylo « encre » ; n.d est alors
   le CONTOUR du trait, à remplir. Gardé seulement pour afficher juste les traits déjà dessinés avec lui. */
function DrawNode({ id, data, selected }) {
  const n = data.n;
  return (
    <div className={"cvdraw" + kcls(n.color) + (n.hl ? " hl" : "") + (n.fill ? " fill" : "") + (selected ? " sel" : "") + (data.dim ? " cvdim" : "")}>
      <Resizer id={id} selected={selected} min={[8, 8]} />
      <svg viewBox={"0 0 " + (n.vw || n.w) + " " + (n.vh || n.h)} preserveAspectRatio="none">
        <path className="cvhit" d={n.d} style={{ strokeWidth: Math.max(14, (n.sw || 3) + 6) }} />
        <path className="cvink" d={n.d} style={n.fill ? undefined : { strokeWidth: n.sw || 3 }} />
      </svg>
    </div>
  );
}

/* Bout libre d'une flèche lâchée dans le vide : un point qu'on tire pour déplacer la pointe, et qu'on
   pose sur une carte pour y accrocher la flèche. Il ne se voit qu'au survol ou sélectionné. Ses quatre
   points d'accroche sont tous au centre : la flèche arrive par le côté qui fait face à son départ. */
function PtNode({ selected }) {
  return (
    <div className={"cvpt" + (selected ? " sel" : "")}>
      {["t", "r", "b", "l"].map((s) => (
        <Handle key={s} id={s} type="source" position={SIDE[s]} isConnectable={false} className="cvpth" />
      ))}
    </div>
  );
}

/* côté de la boîte r ({ x, y, w, h }) tourné vers le point p */
const sideOf = (r, p) => {
  const dx = (p.x - (r.x + r.w / 2)) / Math.max(1, r.w);
  const dy = (p.y - (r.y + r.h / 2)) / Math.max(1, r.h);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : (dy > 0 ? "b" : "t");
};
const mid = (n) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });

/* points -> chemin lissé (courbes passant par le milieu de chaque segment), arrondi au dixième */
const r1 = (v) => Math.round(v * 10) / 10;
function pathOf(ps) {
  let d = "M" + r1(ps[0].x) + " " + r1(ps[0].y);
  if (ps.length === 1) return d + "l0.01 0"; // un simple point
  for (let i = 1; i < ps.length - 1; i++) {
    d += "Q" + r1(ps[i].x) + " " + r1(ps[i].y) + " " + r1((ps[i].x + ps[i + 1].x) / 2) + " " + r1((ps[i].y + ps[i + 1].y) / 2);
  }
  const l = ps[ps.length - 1];
  return d + "L" + r1(l.x) + " " + r1(l.y);
}

function ImageNode({ id, data, selected }) {
  const n = data.n;
  const [src, setSrc] = useState(null);
  const [ko, setKo] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null); setKo(false);
    imageUrl(n.path).then((u) => { if (alive) setSrc(u); }).catch(() => { if (alive) setKo(true); });
    return () => { alive = false; };
  }, [n.path]);
  return (
    <div className={"cvimg" + kcls(n.color) + (selected ? " sel" : "") + (data.dim ? " cvdim" : "")}>
      <Resizer id={id} selected={selected} min={[60, 40]} keep />
      <Handles />
      {src ? <img src={src} alt="" draggable={false} />
        : <span className="cvimgwait">{ko ? "Image absente de ce navigateur" : ""}</span>}
    </div>
  );
}

/* Un cadre ne capte la souris que par son étiquette (et ses poignées de taille) : le reste laisse passer
   les clics vers le fond et les flèches qu'il contient. Le déplacer emporte ce qui est dedans. */
function GroupNode({ id, data, selected }) {
  const c = useContext(Ctx);
  const n = data.n;
  const editing = c.editing === id;
  return (
    <div className={"cvgroup" + kcls(n.color) + (selected ? " sel" : "") + (data.dim ? " cvdim" : "")}>
      <Resizer id={id} selected={selected} min={[160, 100]} />
      <div className="cvglabel" onDoubleClick={(e) => { if (c.editable) { e.stopPropagation(); c.setEditing(id); } }}>
        {editing ? (
          <Draft
            className="nodrag nopan"
            initial={n.label}
            placeholder="Nom du cadre"
            enterDone
            onValue={(v) => c.patch(id, { label: v || undefined }, false)}
            onDone={() => c.setEditing(null)}
          />
        ) : (
          <span>{n.label || "Cadre"}</span>
        )}
      </div>
    </div>
  );
}

function CvEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected, data }) {
  const c = useContext(Ctx);
  const [path, lx, ly] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const editing = c.edgeEdit === id;
  const label = (data && data.label) || "";
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{ stroke: c.col((data && HEX[data.color]) || (selected ? EDGE_ON : EDGE_GREY)), strokeWidth: selected ? 2.4 : 1.6 }}
      />
      {(label || editing) && (
        <EdgeLabelRenderer>
          <div
            className={"cvelabel nodrag nopan" + (selected ? " sel" : "")}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
            onDoubleClick={() => { if (c.editable) c.setEdgeEdit(id); }}
          >
            {editing ? (
              <Draft
                initial={label}
                placeholder="Étiquette"
                enterDone
                onValue={(v) => c.patchEdge(id, { label: v || undefined }, false)}
                onDone={() => c.setEdgeEdit(null)}
              />
            ) : label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = { cvtext: TextNode, cvimage: ImageNode, cvgroup: GroupNode, cvdraw: DrawNode, cvpt: PtNode };
const EDGE_TYPES = { cv: CvEdge };

const dims = (n) => ({
  w: n.width != null ? n.width : (n.measured && n.measured.width) || 0,
  h: n.height != null ? n.height : (n.measured && n.measured.height) || 0,
});

/* ---------- le canvas ---------- */
function CanvasInner({ doc, docId, editable, query, focus, onCommit, onUpload, onToast, titleRef, theme }) {
  const light = theme === "light";
  const col = themedColor;
  const rf = useReactFlow();
  const q = (query || "").trim().toLowerCase();
  const list = doc.nodes || EMPTY;
  const links = doc.edges || EMPTY;
  const [nodes, setNodes] = useState(() => toNodes(list, [], q));
  const [edges, setEdges] = useState(() => toEdges(links, [], list));
  const [editing, setEditing] = useState(null);
  const [edgeEdit, setEdgeEdit] = useState(null);
  const wrapRef = useRef(null);
  const fileRef = useRef(null);
  const dragKids = useRef(null);
  const pickNext = useRef(null);  // ids à sélectionner au prochain rendu (ce qu'on vient de coller)
  const ptr = useRef(null);       // dernière position de la souris sur le canvas, pour coller dessous
  const zoneStart = useRef(null);
  const [zoning, setZoning] = useState(false);
  const [zone, setZone] = useState(null);
  const [hasClip, setHasClip] = useState(() => !!readClip());
  const [map, setMap] = useState(readMap);
  const [tool, setTool] = useState("hand");    // "hand" : clic = sélectionner ; "text" : clic = écrire
  const [pen, setPen] = useState(null);       // stylo actif : { kind: "pen"|"hl"|"erase", c: couleur, w: rang de l'épaisseur }
  const panRef = useRef(null);                // vue en train d'être tirée sous le stylo
  const eraseRef = useRef(null);              // dernier point de la gomme
  const spaceRef = useRef(false);
  const [grab, setGrab] = useState(false);    // Espace tenu : la main remplace le stylo
  const [ink, setInk] = useState(null);       // trait en cours, en points d'écran
  const inkRef = useRef(null);
  const [sizeIn, setSizeIn] = useState(null); // taille précise en cours de frappe
  /* vue gardée sur l'appareil ; sinon on cadre le contenu. Un canvas vide démarre à 100 % : avec un
     cadrage automatique, la toute première carte ferait sauter la vue. */
  const saved = useRef(readView(docId) || (list.length ? null : { x: 0, y: 0, zoom: 1 }));
  /* les callbacks de React Flow et les envois d'images lisent toujours les dernières valeurs */
  const P = useRef(null);
  P.current = { doc, onCommit, onUpload, onToast, editable };

  useEffect(() => {
    const pick = pickNext.current;
    pickNext.current = null;
    setNodes((prev) => toNodes(list, prev, q, pick));
  }, [list, q]);
  useEffect(() => { setEdges((prev) => toEdges(links, prev, list)); }, [links, list]);
  useEffect(() => { if (!editable) { setEditing(null); setEdgeEdit(null); } }, [editable]);

  const commit = (fn, force) => P.current.onCommit(fn, force);
  const patch = (id, p, force) => commit((dc) => ({
    ...dc, nodes: (dc.nodes || []).map((n) => (n.id === id ? { ...n, ...p } : n)),
  }), force);
  const patchMany = (patches, force) => commit((dc) => ({
    ...dc, nodes: (dc.nodes || []).map((n) => (patches[n.id] ? { ...n, ...patches[n.id] } : n)),
  }), force);
  const patchEdge = (id, p, force) => commit((dc) => ({
    ...dc, edges: (dc.edges || []).map((e) => (e.id === id ? { ...e, ...p } : e)),
  }), force);

  /* centre de l'écran, en coordonnées du canvas */
  const center = () => {
    const r = wrapRef.current ? wrapRef.current.getBoundingClientRect() : { left: 0, top: 0, width: 800, height: 600 };
    return rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };

  const addNode = (n, edge) => {
    commit((dc) => ({
      ...dc,
      nodes: [...(dc.nodes || []), n],
      ...(edge ? { edges: [...(dc.edges || []), edge] } : {}),
    }), true);
    setNodes((ns) => ns.map((x) => (x.selected ? { ...x, selected: false } : x)));
  };

  /* Taille de départ selon le zoom : un texte neuf se lit toujours
     comme du 14 à l'écran ; dézoomé à 50 %, il part en 28 et sa carte est deux fois plus grande. */
  const startSize = () => Math.max(8, Math.min(96, Math.round(DEF_SIZE / rf.getZoom())));
  /* nouvelle carte centrée sur c */
  const addCard = (c, text) => {
    const sz = startSize();
    const k = sz / DEF_SIZE;
    const w = round(CARD_W * k);
    let h = round(CARD_H * k);
    if (text) h = Math.min(round(400 * k), h + round(22 * k) * (text.split("\n").length - 1));
    const n = { id: uid(), type: "text", x: round(c.x - w / 2), y: round(c.y - h / 2), w, h };
    if (sz !== DEF_SIZE) n.size = sz;
    if (text) n.text = text;
    addNode(n);
    if (!text) setEditing(n.id);
    return n.id;
  };
  /* texte libre posé là où on clique (mode texte), le début de la ligne sous le curseur */
  const addFree = (at) => {
    const sz = startSize();
    const h = Math.ceil(sz * 1.5) + 8;
    const n = { id: uid(), type: "text", free: true, x: round(at.x - 4), y: round(at.y - h / 2), w: round(sz * 4), h };
    if (sz !== DEF_SIZE) n.size = sz;
    addNode(n);
    setEditing(n.id);
  };

  const addCardAtCenter = () => {
    const c = center();
    addCard(c);
  };

  /* un cadre autour de la sélection, sinon au centre de l'écran */
  const addGroup = () => {
    const sel = rf.getNodes().filter((n) => n.selected && n.type !== "cvgroup");
    let box;
    if (sel.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      sel.forEach((n) => {
        const d = dims(n);
        x0 = Math.min(x0, n.position.x); y0 = Math.min(y0, n.position.y);
        x1 = Math.max(x1, n.position.x + d.w); y1 = Math.max(y1, n.position.y + d.h);
      });
      box = { x: x0 - 30, y: y0 - 30, w: x1 - x0 + 60, h: y1 - y0 + 60 };
    } else {
      const c = center();
      box = { x: c.x - 240, y: c.y - 150, w: 480, h: 300 };
    }
    const n = { id: uid(), type: "group", x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) };
    addNode(n);
    setEditing(n.id);
  };

  const addImages = async (files, at) => {
    const pics = [...(files || [])].filter((f) => f && /^image\//.test(f.type));
    if (!pics.length || !P.current.editable) return;
    const base = at || center();
    P.current.onToast(pics.length > 1 ? "Envoi des images…" : "Envoi de l'image…");
    let done = 0;
    for (const f of pics) {
      let w = 320, h = 220;
      try {
        const bm = await createImageBitmap(f);
        w = Math.min(360, bm.width);
        h = Math.round(w * bm.height / bm.width);
        if (bm.close) bm.close();
      } catch (e) {}
      let path;
      try { path = await P.current.onUpload(f); } catch (e) { continue; }
      const n = { id: uid(), type: "image", x: round(base.x - w / 2 + done * 24), y: round(base.y - h / 2 + done * 24), w, h, path };
      P.current.onCommit((dc) => ({ ...dc, nodes: [...(dc.nodes || []), n] }), true);
      done += 1;
    }
    P.current.onToast(!done ? "Image non enregistrée" : done < pics.length ? "Une image n'a pas pu être enregistrée" : done > 1 ? "Images ajoutées" : "Image ajoutée");
  };

  /* ---------- glisser : un cadre emporte ce qui est entièrement dedans ---------- */
  const onNodeDragStart = (e, node, dragged) => {
    const groups = dragged.filter((n) => n.type === "cvgroup");
    if (!groups.length) { dragKids.current = null; return; }
    const moving = new Set(dragged.map((n) => n.id));
    const kids = {};
    const all = rf.getNodes();
    groups.forEach((g) => {
      const gd = dims(g);
      const gx = g.position.x, gy = g.position.y;
      all.forEach((n) => {
        if (moving.has(n.id) || kids[n.id]) return;
        const d = dims(n);
        if (n.position.x >= gx && n.position.y >= gy && n.position.x + d.w <= gx + gd.w && n.position.y + d.h <= gy + gd.h) {
          kids[n.id] = { x: n.position.x, y: n.position.y, g: g.id, gx, gy };
        }
      });
    });
    dragKids.current = Object.keys(kids).length ? kids : null;
  };

  const kidPos = (kids, pos) => {
    const out = {};
    Object.entries(kids).forEach(([id, k]) => {
      const g = pos[k.g];
      if (g) out[id] = { x: k.x + g.x - k.gx, y: k.y + g.y - k.gy };
    });
    return out;
  };

  const onNodeDrag = (e, node, dragged) => {
    const kids = dragKids.current;
    if (!kids) return;
    const pos = {};
    dragged.forEach((n) => { pos[n.id] = n.position; });
    const next = kidPos(kids, pos);
    setNodes((ns) => ns.map((n) => (next[n.id] ? { ...n, position: next[n.id] } : n)));
  };

  const onNodeDragStop = (e, node, dragged) => {
    const pos = {};
    dragged.forEach((n) => { pos[n.id] = n.position; });
    const all = { ...pos, ...(dragKids.current ? kidPos(dragKids.current, pos) : {}) };
    dragKids.current = null;
    const patches = {};
    const cur = P.current.doc.nodes || [];
    Object.entries(all).forEach(([id, p]) => {
      const o = cur.find((n) => n.id === id);
      if (o && (o.x !== round(p.x) || o.y !== round(p.y))) patches[id] = { x: round(p.x), y: round(p.y) };
    });
    if (dragged.length === 1 && node.type === "cvpt") { dropPt(node.id, patches[node.id] || { x: round(node.position.x), y: round(node.position.y) }); return; }
    if (Object.keys(patches).length) patchMany(patches, true);
  };

  /* Bout libre lâché : sur une carte (ou une image), la flèche s'y accroche et le point disparaît ;
     ailleurs, il reste là et la flèche y arrive par le côté qui fait face à son départ. */
  const dropPt = (id, at) => {
    const c = { x: at.x + PT / 2, y: at.y + PT / 2 };
    const card = (P.current.doc.nodes || []).find((n) => (n.type === "text" || n.type === "image")
      && c.x >= n.x && c.x <= n.x + n.w && c.y >= n.y && c.y <= n.y + n.h);
    commit((dc) => {
      const ns = dc.nodes || [];
      const es = dc.edges || [];
      if (card) {
        const ts = sideOf(card, c);
        return {
          ...dc,
          nodes: ns.filter((n) => n.id !== id),
          edges: es.map((e) => (e.to === id ? { ...e, to: card.id, ts } : e.from === id ? { ...e, from: card.id, fs: ts } : e))
            .filter((e) => e.from !== e.to),
        };
      }
      const pt = { x: c.x, y: c.y, w: 0, h: 0 };
      return {
        ...dc,
        nodes: ns.map((n) => (n.id === id ? { ...n, ...at } : n)),
        edges: es.map((e) => {
          if (e.to !== id) return e;
          const s = ns.find((n) => n.id === e.from);
          return s ? { ...e, ts: sideOf(pt, mid(s)) } : e;
        }),
      };
    }, true);
  };

  /* ---------- flèches ---------- */
  const onConnect = (cn) => {
    if (!cn.source || !cn.target || cn.source === cn.target) return;
    const e = { id: uid(), from: cn.source, to: cn.target };
    if (cn.sourceHandle) e.fs = cn.sourceHandle;
    if (cn.targetHandle) e.ts = cn.targetHandle;
    commit((dc) => ({ ...dc, edges: [...(dc.edges || []), e] }), true);
  };

  /* Lâcher une flèche ailleurs que sur un point d'accroche : sur une carte, on la relie par son côté le
     plus proche ; dans le vide, elle s'arrête là, sur un bout libre. */
  const onConnectEnd = (event, st) => {
    if (!P.current.editable || !st || st.isValid || !st.fromNode) return;
    const pt = event.changedTouches ? event.changedTouches[0] : event;
    const p = rf.screenToFlowPosition({ x: pt.clientX, y: pt.clientY }, { snapToGrid: false });
    const fs = (st.fromHandle && st.fromHandle.id) || "r";
    const from = st.fromNode.id;
    const hit = event.target && event.target.closest ? event.target.closest(".react-flow__node") : null;
    const hitId = hit && hit.getAttribute("data-id");
    if (hitId) {
      if (hitId === from) return;
      const t = rf.getNode(hitId);
      if (!t || t.type === "cvgroup") return;
      const d = dims(t);
      const dx = (p.x - (t.position.x + d.w / 2)) / Math.max(1, d.w);
      const dy = (p.y - (t.position.y + d.h / 2)) / Math.max(1, d.h);
      const ts = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : (dy > 0 ? "b" : "t");
      onConnect({ source: from, target: hitId, sourceHandle: fs, targetHandle: ts });
      return;
    }
    const src = rf.getNode(from);
    const sd = dims(src);
    const n = { id: uid(), type: "pt", x: round(p.x - PT / 2), y: round(p.y - PT / 2), w: PT, h: PT };
    const ts = sideOf({ x: p.x, y: p.y, w: 0, h: 0 }, { x: src.position.x + sd.w / 2, y: src.position.y + sd.h / 2 });
    addNode(n, { id: uid(), from, to: n.id, fs, ts });
  };

  const onDelete = ({ nodes: dn, edges: de }) => {
    const nIds = new Set((dn || []).map((n) => n.id));
    const eIds = new Set((de || []).map((e) => e.id));
    if (!nIds.size && !eIds.size) return;
    commit((dc) => {
      const edges = (dc.edges || []).filter((e) => !eIds.has(e.id) && !nIds.has(e.from) && !nIds.has(e.to));
      /* un bout libre sans flèche ne sert plus à rien */
      const used = new Set();
      edges.forEach((e) => { used.add(e.from); used.add(e.to); });
      return { ...dc, edges, nodes: (dc.nodes || []).filter((n) => !nIds.has(n.id) && (n.type !== "pt" || used.has(n.id))) };
    }, true);
  };

  /* ---------- souris, clavier, presse-papiers ---------- */
  const onDoubleClick = (e) => {
    if (!P.current.editable) return;
    if (!e.target.classList || !e.target.classList.contains("react-flow__pane")) return;
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addCard(p);
  };

  const typing = (t) => t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT");

  /* coller : une image devient une image, du texte devient une carte */
  const onPaste = (e) => {
    if (!P.current.editable || typing(e.target)) return;
    const cd = e.clipboardData;
    if (!cd) return;
    const files = [...(cd.files || [])].filter((f) => /^image\//.test(f.type));
    if (files.length) { e.preventDefault(); addImages(files); return; }
    const t = (cd.getData("text/plain") || "").replace(/\r\n?/g, "\n").trim();
    const clip = readClip();
    /* une zone copiée : la marque est dans le presse-papiers, ou il est vide (écriture refusée) */
    if (clip && (t === CLIP_MARK + clip.at || !t)) { e.preventDefault(); pasteClip(clip, pointerAt()); return; }
    if (!t) return;
    e.preventDefault();
    const c = center();
    addCard(c, t);
  };

  const onDragOver = (e) => {
    if (P.current.editable && e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault();
  };
  const onDrop = (e) => {
    if (!P.current.editable || !e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    addImages(e.dataTransfer.files, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  /* ---------- copier une zone, coller ---------- */
  /* position de la souris si elle est sur le canvas, sinon rien (on collera au centre) */
  const pointerAt = () => {
    const pt = ptr.current;
    const r = wrapRef.current && wrapRef.current.getBoundingClientRect();
    if (!pt || !r || pt.x < r.left || pt.x > r.right || pt.y < r.top || pt.y > r.bottom) return null;
    return rf.screenToFlowPosition(pt);
  };

  /* tout ce dont le centre est dans le rectangle ; les flèches seulement si leurs deux bouts y sont */
  const copyZone = (a, b) => {
    const p0 = rf.screenToFlowPosition({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, { snapToGrid: false });
    const p1 = rf.screenToFlowPosition({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }, { snapToGrid: false });
    const all = P.current.doc.nodes || [];
    const picked = all.filter((n) => {
      const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
      return cx >= p0.x && cx <= p1.x && cy >= p0.y && cy <= p1.y;
    });
    if (!picked.length) { P.current.onToast("Rien dans la zone"); return; }
    const ids = new Set(picked.map((n) => n.id));
    const links = (P.current.doc.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to));
    const linked = new Set();
    links.forEach((e) => { linked.add(e.from); linked.add(e.to); });
    const clip = { at: Date.now(), nodes: picked.filter((n) => n.type !== "pt" || linked.has(n.id)), edges: links };
    try { localStorage.setItem(CLIP_KEY, JSON.stringify(clip)); } catch (e) {}
    setHasClip(true);
    try { if (navigator.clipboard) navigator.clipboard.writeText(CLIP_MARK + clip.at).catch(() => {}); } catch (e) {}
    P.current.onToast(picked.length + (picked.length > 1 ? " éléments copiés" : " élément copié") + " · Ctrl+V pour coller");
  };

  /* La copie arrive centrée sur `at` (la souris, sinon le centre de l'écran), avec de nouveaux
     identifiants ; elle est sélectionnée, prête à être déplacée. Les images gardent leur fichier. */
  const pasteClip = (clip, at) => {
    if (!clip || !P.current.editable) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    clip.nodes.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); });
    const dest = at || center();
    const dx = Math.round((dest.x - (x0 + x1) / 2) / 10) * 10;
    const dy = Math.round((dest.y - (y0 + y1) / 2) / 10) * 10;
    const idOf = {};
    const ns = clip.nodes.map((n) => { idOf[n.id] = uid(); return { ...n, id: idOf[n.id], x: n.x + dx, y: n.y + dy }; });
    const es = (clip.edges || []).filter((e) => idOf[e.from] && idOf[e.to])
      .map((e) => ({ ...e, id: uid(), from: idOf[e.from], to: idOf[e.to] }));
    pickNext.current = new Set(ns.map((n) => n.id));
    setEdges((list) => list.map((e) => (e.selected ? { ...e, selected: false } : e)));
    commit((dc) => ({ ...dc, nodes: [...(dc.nodes || []), ...ns], edges: [...(dc.edges || []), ...es] }), true);
  };

  /* le rectangle se tire dans un calque posé sur le canvas, le temps du geste */
  const zoneDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    zoneStart.current = { x: e.clientX, y: e.clientY };
    setZone({ a: zoneStart.current, b: zoneStart.current });
  };
  const zoneMove = (e) => {
    if (!zoneStart.current) return;
    setZone({ a: zoneStart.current, b: { x: e.clientX, y: e.clientY } });
  };
  const zoneUp = (e) => {
    const a = zoneStart.current;
    zoneStart.current = null;
    setZone(null);
    setZoning(false);
    if (!a) return;
    const b = { x: e.clientX, y: e.clientY };
    if (Math.abs(b.x - a.x) < 6 && Math.abs(b.y - a.y) < 6) return; // simple clic : on abandonne
    copyZone(a, b);
  };
  useEffect(() => {
    if (!zoning) return;
    const esc = (e) => { if (e.key === "Escape") { zoneStart.current = null; setZone(null); setZoning(false); } };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [zoning]);

  /* mini-carte : on tire son coin haut-gauche (elle est collée en bas à droite) */
  const saveMap = (m) => {
    setMap(m);
    try { localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch (e) {}
  };
  const mapGrip = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const r = wrapRef.current.getBoundingClientRect();
    const s0 = { x: e.clientX, y: e.clientY, w: map.w, h: map.h };
    const size = (ev) => ({
      ...map,
      w: Math.round(Math.max(140, Math.min(Math.min(640, r.width - 40), s0.w - (ev.clientX - s0.x)))),
      h: Math.round(Math.max(90, Math.min(Math.min(460, r.height - 160), s0.h - (ev.clientY - s0.y)))),
    });
    const move = (ev) => setMap(size(ev));
    const up = (ev) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      saveMap(size(ev));
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const mapColor = (n) => {
    const d = n.data && n.data.n;
    if (n.type === "cvdraw" || n.type === "cvpt") return "transparent";
    if (n.type === "cvgroup") return d && d.color ? col(HEX[d.color]) + "33" : (light ? "rgba(0, 0, 0, .05)" : "rgba(255, 255, 255, .07)");
    return d && d.color ? col(HEX[d.color]) : col("#5a5a5a");
  };

  /* En écrivant dans une carte, elle devient la sélection : la barre de mise en forme est là tout de suite. Un texte libre resté vide en sortant d'écriture disparaît. */
  const prevEd = useRef(null);
  const downEd = useRef(null); // on écrivait (carte ou étiquette) au moment de l'appui ?
  useEffect(() => {
    const prev = prevEd.current;
    prevEd.current = editing;
    const cur = editing ? editing.replace(SUB, "") : null;
    if (cur) {
      const nd = (P.current.doc.nodes || []).find((x) => x.id === cur);
      if (nd && nd.type === "text") setNodes((ns) => ns.map((x) => (x.selected === (x.id === cur) ? x : { ...x, selected: x.id === cur })));
    }
    const old = prev ? prev.replace(SUB, "") : null;
    if (!old || old === cur) return;
    const o = (P.current.doc.nodes || []).find((x) => x.id === old);
    if (o && o.free && !(o.text || "").trim()) {
      commit((dc) => ({
        ...dc,
        nodes: (dc.nodes || []).filter((x) => x.id !== old),
        edges: (dc.edges || []).filter((x) => x.from !== old && x.to !== old),
      }), true);
    }
  }, [editing]);

  /* ---------- stylo : un calque capte la souris, chaque trait devient un élément du canvas ---------- */
  const flowBox = () => wrapRef.current.querySelector(".react-flow").getBoundingClientRect();
  const penSizes = (k) => (k === "hl" ? HL_W : PEN_W);
  const usePen = (kind) => setPen((p) => ({ kind, c: kind === "hl" ? 3 : 0, w: 1, ...(p && p.kind === kind ? { c: p.c, w: p.w } : {}) }));
  /* la gomme efface les traits touchés ; entre deux mouvements on vérifie aussi le chemin parcouru */
  const eraseAt = (x, y) => {
    const ids = new Set();
    const l = eraseRef.current || { x, y };
    const steps = Math.max(1, Math.ceil(Math.hypot(x - l.x, y - l.y) / 4));
    for (let i = 1; i <= steps; i++) {
      document.elementsFromPoint(l.x + (x - l.x) * i / steps, l.y + (y - l.y) * i / steps).forEach((el) => {
        if (!el.classList || !el.classList.contains("cvhit")) return;
        const nd = el.closest(".react-flow__node");
        if (nd) ids.add(nd.getAttribute("data-id"));
      });
    }
    eraseRef.current = { x, y };
    if (ids.size) commit((dc) => ({ ...dc, nodes: (dc.nodes || []).filter((n) => !ids.has(n.id)) }), true);
  };
  const penDown = (e) => {
    e.currentTarget.focus({ preventScroll: true }); // Ctrl+V colle aussi sous le stylo
    /* clic droit, clic molette ou Espace tenu : on déplace la vue sans quitter le stylo */
    if (e.button === 1 || e.button === 2 || spaceRef.current) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      panRef.current = { x: e.clientX, y: e.clientY, v: rf.getViewport() };
      return;
    }
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pen.kind === "erase") { eraseRef.current = null; eraseAt(e.clientX, e.clientY); return; }
    const r = wrapRef.current.getBoundingClientRect();
    inkRef.current = { flow: [rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false })], scr: [{ x: e.clientX - r.left, y: e.clientY - r.top }] };
    setInk(inkRef.current.scr.slice());
  };
  const penMove = (e) => {
    const pn = panRef.current;
    if (pn) { rf.setViewport({ x: pn.v.x + e.clientX - pn.x, y: pn.v.y + e.clientY - pn.y, zoom: pn.v.zoom }); return; }
    if (eraseRef.current) { eraseAt(e.clientX, e.clientY); return; }
    const s = inkRef.current;
    if (!s) return;
    const f = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false });
    const l = s.flow[s.flow.length - 1];
    if (Math.hypot(f.x - l.x, f.y - l.y) < 1.5 / rf.getZoom()) return;
    const r = wrapRef.current.getBoundingClientRect();
    s.flow.push(f);
    s.scr.push({ x: e.clientX - r.left, y: e.clientY - r.top });
    setInk(s.scr.slice());
  };
  const penUp = () => {
    if (panRef.current) { panRef.current = null; keepView(0); return; }
    eraseRef.current = null;
    const s = inkRef.current;
    inkRef.current = null;
    setInk(null);
    if (!s || !pen) return;
    const sw = penSizes(pen.kind)[pen.w];
    const pad = sw / 2 + 2;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    s.flow.forEach((p) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    x0 = Math.floor(x0 - pad); y0 = Math.floor(y0 - pad);
    const w = Math.max(4, Math.ceil(x1 + pad) - x0), h = Math.max(4, Math.ceil(y1 + pad) - y0);
    const d = pathOf(s.flow.map((p) => ({ x: p.x - x0, y: p.y - y0 })));
    addNode({ id: uid(), type: "draw", x: x0, y: y0, w, h, d, vw: w, vh: h, sw, ...(pen.c ? { color: pen.c } : {}), ...(pen.kind === "hl" ? { hl: true } : {}) });
  };
  /* Zoom à la molette et au pincement du pavé tactile (Ctrl+molette), fait ici et pas par React Flow :
     deux fois plus doux que le sien, et le même sous le stylo.
     Écouteur natif non passif : sans preventDefault, Ctrl+molette zoomerait toute la page du navigateur. */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const wheel = (e) => {
      const t = e.target;
      if (t.closest && (t.closest(".react-flow__minimap") || t.closest(".cvtools") || t.closest(".cvbar") || (t.closest(".nowheel") && !e.ctrlKey))) return;
      e.preventDefault();
      const v = rf.getViewport();
      const r = flowBox();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const step = e.deltaMode === 1 ? 0.025 : e.deltaMode ? 0.5 : 0.001;
      const z = Math.min(2.5, Math.max(0.1, v.zoom * Math.pow(2, -e.deltaY * step)));
      if (z === v.zoom) return;
      rf.setViewport({ x: mx - (mx - v.x) * z / v.zoom, y: my - (my - v.y) * z / v.zoom, zoom: z });
      keepView(150);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    if (!pen) return;
    const down = (e) => {
      if (typing(e.target)) return;
      if (e.key === "Escape" && !zoneStart.current) setPen(null);
      else if (e.code === "Space") { e.preventDefault(); spaceRef.current = true; setGrab(true); }
    };
    const up = (e) => { if (e.code === "Space") { spaceRef.current = false; setGrab(false); } };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); spaceRef.current = false; setGrab(false); };
  }, [!!pen]);
  useEffect(() => { if (!editable) setPen(null); }, [editable]);

  /* Entrée sur une carte sélectionnée = l'écrire */
  const onKeyDown = (e) => {
    if (!P.current.editable || typing(e.target) || e.key !== "Enter") return;
    const sel = rf.getNodes().filter((n) => n.selected);
    if (sel.length === 1 && sel[0].type !== "cvimage") { e.preventDefault(); setEditing(sel[0].id); }
  };

  /* La vue se garde à la fin d'un geste (onMoveEnd). Les boutons de zoom animent la vue sans geste :
     on la garde après l'animation. Et en quittant le canvas, on garde la dernière. */
  const keepView = (ms) => setTimeout(() => saveView(docId, rf.getViewport()), ms);
  useEffect(() => () => saveView(docId, rf.getViewport()), []);

  /* ⌘K sur une carte : on la centre */
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => {
      const n = (P.current.doc.nodes || []).find((x) => x.id === focus.id);
      if (!n) return;
      rf.setCenter(n.x + n.w / 2, n.y + n.h / 2, { zoom: Math.max(rf.getZoom(), 0.9), duration: 300 });
      if (P.current.editable) setNodes((ns) => ns.map((x) => ({ ...x, selected: x.id === n.id })));
    }, 80);
    return () => clearTimeout(t);
  }, [focus]);

  const selNodes = nodes.filter((n) => n.selected);
  const selEdges = edges.filter((e) => e.selected);
  const view = useMemo(() => edges.map((e) => ({
    ...e,
    markerEnd: {
      type: MarkerType.ArrowClosed, width: 18, height: 18,
      color: col((e.data && HEX[e.data.color]) || (e.selected ? EDGE_ON : "#7a7a7a")),
    },
  })), [edges, theme]);
  /* la couleur va à tout ce qui est sélectionné : cartes, cadres, images et flèches */
  const setColor = (c) => {
    const v = c || undefined;
    const nIds = new Set(selNodes.map((n) => n.id));
    const eIds = new Set(selEdges.map((e) => e.id));
    commit((dc) => ({
      ...dc,
      nodes: (dc.nodes || []).map((n) => (nIds.has(n.id) ? { ...n, color: v } : n)),
      edges: (dc.edges || []).map((e) => (eIds.has(e.id) ? { ...e, color: v } : e)),
    }), true);
  };
  /* mise en forme : va aux cartes de texte sélectionnées (la carte entière) */
  const selCards = selNodes.filter((n) => n.type === "cvtext");
  const fmtOn = (k) => selCards.length > 0 && selCards.every((n) => n.data.n[k]);
  const setFmt = (k, v) => {
    const ids = new Set(selCards.map((n) => n.id));
    commit((dc) => ({ ...dc, nodes: (dc.nodes || []).map((n) => (ids.has(n.id) ? { ...n, [k]: v || undefined } : n)) }), true);
  };
  const curSize = selCards.length ? selCards[0].data.n.size || DEF_SIZE : DEF_SIZE;
  /* La taille s'applique pendant la frappe, dès que le nombre est valable : « 2 » puis « 24 » n'applique que 24. En quittant la case, un nombre hors limites est
     ramené entre 8 et 96. */
  const putSize = (v) => setFmt("size", v === DEF_SIZE ? undefined : v);
  const typeSize = (raw) => {
    setSizeIn(raw);
    const v = Number(raw);
    if (Number.isInteger(v) && v >= 8 && v <= 96 && v !== curSize) putSize(v);
  };
  const applySize = () => {
    if (sizeIn === null) return;
    const v = Math.round(Number(sizeIn));
    setSizeIn(null);
    if (v) { const sz = Math.max(8, Math.min(96, v)); if (sz !== curSize) putSize(sz); }
  };
  const removeSel = () => rf.deleteElements({ nodes: selNodes.map((n) => ({ id: n.id })), edges: selEdges.map((e) => ({ id: e.id })) });

  const ctx = { editable, editing, setEditing, edgeEdit, setEdgeEdit, patch, patchEdge, col };

  return (
    <Ctx.Provider value={ctx}>
      <div
        ref={wrapRef}
        className={"cvwrap" + (editable ? "" : " ro") + (tool === "text" && !pen ? " tooltext" : "")}
        onDoubleClick={onDoubleClick}
        onPaste={onPaste}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onKeyDown={onKeyDown}
        onPointerMove={(e) => { ptr.current = { x: e.clientX, y: e.clientY }; }}
        onPointerDownCapture={() => { downEd.current = editing || edgeEdit; }}
      >
        <input
          ref={titleRef}
          className="cvtitle"
          value={doc.title || ""}
          placeholder="Sans titre"
          readOnly={!editable}
          onChange={(e) => commit((dc) => ({ ...dc, title: e.target.value }), false)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur(); }}
        />
        <ReactFlow
          nodes={nodes}
          edges={view}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={(ch) => setNodes((ns) => applyNodeChanges(ch, ns))}
          onEdgesChange={(ch) => setEdges((es) => applyEdgeChanges(ch, es))}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onDelete={onDelete}
          onNodeDoubleClick={(e, n) => { if (editable && n.type === "cvtext") setEditing(n.id); }}
          onNodeClick={(e, n) => {
            if (!editable || tool !== "text" || n.type !== "cvtext") return;
            const t = e.target;
            setEditing(n.id + (t.closest && t.closest(".cvsub") ? SUB : ""));
          }}
          onEdgeDoubleClick={(e, ed) => { if (editable) setEdgeEdit(ed.id); }}
          onPaneClick={(e) => {
            /* l'écriture a déjà pris fin à l'appui (le champ perd la main) : on regarde l'état d'alors */
            const was = downEd.current;
            downEd.current = null;
            setEditing(null); setEdgeEdit(null);
            if (!was && editable && tool === "text" && !pen) addFree(rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false }));
          }}
          onMoveEnd={(e, v) => saveView(docId, v)}
          defaultViewport={saved.current || undefined}
          fitView={!saved.current}
          fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
          minZoom={0.1}
          maxZoom={2.5}
          colorMode={light ? "light" : "dark"}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={editable}
          nodesConnectable={editable}
          elementsSelectable={editable}
          nodesFocusable={editable}
          edgesFocusable={editable}
          deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
          zoomOnDoubleClick={false}
          /* molette et pincement du pavé tactile : notre zoom plus doux (plus haut). Au doigt, le pincement reste
             celui de React Flow. Une carte ne part qu'après 4 px : un clic qui tremble ne la déplace plus. */
          zoomOnScroll={false}
          zoomOnPinch={TOUCH}
          nodeDragThreshold={4}
          snapToGrid
          snapGrid={[10, 10]}
          elevateNodesOnSelect={false}
          connectionLineStyle={{ stroke: col("#7fa98d"), strokeWidth: 2 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color={light ? paper("#cfcfcf") : "#3a3a3a"} />
          {map.open && (
            <MiniMap
              pannable
              zoomable
              position="bottom-right"
              style={{ width: map.w, height: map.h }}
              nodeColor={mapColor}
              nodeStrokeWidth={0}
              nodeBorderRadius={6}
              bgColor={light ? "#ffffff" : "#181818"}
              maskColor={light ? "rgba(0, 0, 0, .07)" : "rgba(8, 8, 8, .6)"}
              maskStrokeColor={col("#7fa98d")}
              maskStrokeWidth={1.5}
              ariaLabel="Vue d'ensemble"
            />
          )}
        </ReactFlow>
        {map.open && (
          <div
            className="cvmapgrip"
            style={{
              right: "calc(" + (14 + map.w) + "px - var(--cvgrip) / 2)",
              bottom: "calc(var(--cvmapb) + " + map.h + "px - var(--cvgrip) / 2)",
            }}
            onPointerDown={mapGrip}
            title="Tirer pour agrandir ou rétrécir"
            aria-label="Taille de la vue d'ensemble"
          />
        )}

        {zoning && (
          <div className="cvzone" onPointerDown={zoneDown} onPointerMove={zoneMove} onPointerUp={zoneUp} onPointerCancel={zoneUp}>
            {zone && (() => {
              const r = wrapRef.current.getBoundingClientRect();
              return (
                <div
                  className="cvzrect"
                  style={{
                    left: Math.min(zone.a.x, zone.b.x) - r.left, top: Math.min(zone.a.y, zone.b.y) - r.top,
                    width: Math.abs(zone.b.x - zone.a.x), height: Math.abs(zone.b.y - zone.a.y),
                  }}
                />
              );
            })()}
          </div>
        )}

        {pen && !zoning && (
          <div
            className={"cvzone cvpen" + (pen.kind === "erase" ? " erase" : "") + (grab ? " grab" : "")}
            tabIndex={-1}
            onPointerDown={penDown}
            onPointerMove={penMove}
            onPointerUp={penUp}
            onPointerCancel={penUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            {ink && (
              <svg className="cvpenlive">
                <path
                  className={(pen.c ? "" : "cvinkdef") + (pen.kind === "hl" ? " hl" : "")}
                  d={pathOf(ink)}
                  style={{ strokeWidth: penSizes(pen.kind)[pen.w] * rf.getZoom(), ...(pen.c ? { stroke: col(HEX[pen.c]) } : {}) }}
                />
              </svg>
            )}
          </div>
        )}

        {!list.length && !pen && (
          <div className="cvempty">
            {editable ? "Double-clique n'importe où pour créer une carte" : "Ce canvas est vide"}
          </div>
        )}

        {editable && (
          <div className="cvbar" onMouseDown={(e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); }}>
            {zoning ? (
              <>
                <span className="cvhint">Tire un rectangle autour de ce que tu veux copier</span>
                <button onClick={() => { setZone(null); setZoning(false); }}>Annuler</button>
              </>
            ) : pen ? (
              <>
                <button className={pen.kind === "pen" ? "on" : ""} onClick={() => usePen("pen")} title="Stylo" aria-label="Stylo" aria-pressed={pen.kind === "pen"}><Pencil size={15} /></button>
                <button className={pen.kind === "hl" ? "on" : ""} onClick={() => usePen("hl")} title="Surligneur" aria-label="Surligneur" aria-pressed={pen.kind === "hl"}><Highlighter size={15} /></button>
                <button className={pen.kind === "erase" ? "on" : ""} onClick={() => usePen("erase")} title="Gomme : passe sur un trait pour l'effacer" aria-label="Gomme" aria-pressed={pen.kind === "erase"}><Eraser size={15} /></button>
                {pen.kind !== "erase" && (
                  <>
                    <span className="cvsep" />
                    {[0, 1, 2, 3, 4, 5, 6].map((c) => (
                      <button key={c} className={"cvsw" + kcls(c) + (pen.c === c ? " on" : "")} onClick={() => setPen({ ...pen, c })} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]} aria-pressed={pen.c === c}>
                        {c ? <span /> : <span className="cvswdef" />}
                      </button>
                    ))}
                    <span className="cvsep" />
                    {[0, 1, 2].map((i) => (
                      <button key={i} className={"cvpw" + (pen.w === i ? " on" : "")} onClick={() => setPen({ ...pen, w: i })} title={["Fin", "Moyen", "Épais"][i]} aria-label={["Trait fin", "Trait moyen", "Trait épais"][i]} aria-pressed={pen.w === i}>
                        <span style={{ width: 4 + i * 3, height: 4 + i * 3 }} />
                      </button>
                    ))}
                  </>
                )}
                <span className="cvsep" />
                <button onClick={() => setZoning(true)} title="Copier une zone : tire un rectangle, tout ce qui est dedans est copié"><Scan size={15} /> Copier</button>
                {hasClip && (
                  <button onClick={() => pasteClip(readClip(), null)} title="Coller la zone copiée (Ctrl+V)"><ClipboardPaste size={15} /> Coller</button>
                )}
                <span className="cvsep" />
                <button onClick={() => setPen(null)} title="Ranger le stylo (Échap). Clic droit ou Espace + glisser : déplacer la vue"><Check size={15} /> Terminé</button>
              </>
            ) : selNodes.length > 0 || selEdges.length > 0 ? (
              <>
                {[0, 1, 2, 3, 4, 5, 6].map((c) => (
                  <button key={c} className={"cvsw" + kcls(c)} onClick={() => setColor(c)} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]}>
                    {c ? <span /> : <X size={13} />}
                  </button>
                ))}
                {selCards.length > 0 && (
                  <>
                    <span className="cvsep" />
                    <button className={fmtOn("bold") ? "on" : ""} onClick={() => setFmt("bold", !fmtOn("bold"))} title="Gras (en écrivant : Ctrl+B sur des mots)" aria-label="Gras" aria-pressed={fmtOn("bold")}><Bold size={15} /></button>
                    <button className={fmtOn("italic") ? "on" : ""} onClick={() => setFmt("italic", !fmtOn("italic"))} title="Italique (en écrivant : Ctrl+I sur des mots)" aria-label="Italique" aria-pressed={fmtOn("italic")}><Italic size={15} /></button>
                    <button className={fmtOn("align") ? "on" : ""} onClick={() => setFmt("align", fmtOn("align") ? undefined : "center")} title="Centrer" aria-label="Centrer" aria-pressed={fmtOn("align")}><AlignCenter size={15} /></button>
                    <span className="cvsep" />
                    {SIZES.map((sz, i) => (
                      <button key={sz} className={"cvsz" + (curSize === sz ? " on" : "")} onClick={() => setFmt("size", curSize === sz ? undefined : sz)} title={curSize === sz ? "Revenir à la taille normale" : "Taille " + sz} aria-label={"Taille " + sz} aria-pressed={curSize === sz}>
                        <span style={{ fontSize: 11 + i * 3 }}>A</span>
                      </button>
                    ))}
                    <input
                      className="cvszin"
                      type="number"
                      min={8}
                      max={96}
                      value={sizeIn ?? curSize}
                      onChange={(e) => typeSize(e.target.value)}
                      onBlur={applySize}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== "Escape") return;
                        e.preventDefault();
                        /* on retourne écrire dans la carte si on y était, sinon on quitte la case */
                        const t = editing && wrapRef.current.querySelector(".react-flow textarea.cvta");
                        if (t) t.focus(); else e.currentTarget.blur();
                      }}
                      title="Taille précise, de 8 à 96 (normale : 14)"
                      aria-label="Taille du texte"
                    />
                    {selCards.length === 1 && !selCards[0].data.n.free && (
                      <button onClick={() => setEditing(selCards[0].id + SUB)} title="Sous-texte : une ligne grise sous le texte (en écrivant : Tab)" aria-label="Sous-texte"><Captions size={15} /></button>
                    )}
                  </>
                )}
                <span className="cvsep" />
                {selNodes.some((n) => n.type !== "cvgroup") && (
                  <button onClick={addGroup} title="Entourer d'un cadre" aria-label="Cadre"><Frame size={15} /></button>
                )}
                {!selNodes.length && selEdges.length === 1 && (
                  <button onClick={() => setEdgeEdit(selEdges[0].id)}>Étiquette</button>
                )}
                <button onClick={removeSel} title="Supprimer (Suppr)"><Trash2 size={15} /></button>
              </>
            ) : (
              <>
                <button onClick={addCardAtCenter} title="Nouvelle carte (ou double-clic sur le fond)"><StickyNote size={15} /> Carte</button>
                <button onClick={() => fileRef.current && fileRef.current.click()} title="Ajouter une image (ou coller, ou glisser un fichier)"><ImagePlus size={15} /> Image</button>
                <button onClick={addGroup} title="Nouveau cadre (autour des cartes sélectionnées)"><Frame size={15} /> Cadre</button>
                <span className="cvsep" />
                <button onClick={() => setZoning(true)} title="Copier une zone : tire un rectangle, tout ce qui est dedans est copié"><Scan size={15} /> Copier</button>
                {hasClip && (
                  <button onClick={() => pasteClip(readClip(), null)} title="Coller la zone copiée (Ctrl+V)"><ClipboardPaste size={15} /> Coller</button>
                )}
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: "none" }}
              onChange={(e) => { const f = e.target.files; addImages(f); e.target.value = ""; }}
            />
          </div>
        )}

        {editable && (
          <div className="cvtools">
            <button className={!pen && tool === "hand" ? "on" : ""} onClick={() => { setPen(null); setTool("hand"); }} title="Main : clic = sélectionner, double-clic = écrire" aria-label="Mode main" aria-pressed={!pen && tool === "hand"}><Hand size={15} /></button>
            <button className={!pen && tool === "text" ? "on" : ""} onClick={() => { setPen(null); setTool("text"); }} title="Texte : un clic sur une carte pour l'écrire" aria-label="Mode texte" aria-pressed={!pen && tool === "text"}><Type size={15} /></button>
            <button
              className={pen ? "on" : ""}
              onClick={() => { setEditing(null); setNodes((ns) => ns.map((x) => (x.selected ? { ...x, selected: false } : x))); if (!pen) usePen("pen"); }}
              title="Stylo, surligneur et gomme"
              aria-label="Stylo"
              aria-pressed={!!pen}
            ><Pencil size={15} /></button>
          </div>
        )}

        <div className="cvzoom">
          <button className={map.open ? "on" : ""} onClick={() => saveMap({ ...map, open: !map.open })} title={map.open ? "Fermer la vue d'ensemble" : "Vue d'ensemble"} aria-label="Vue d'ensemble" aria-pressed={map.open}><MapIcon size={15} /></button>
          <button onClick={() => { rf.fitView({ padding: 0.2, maxZoom: 1, duration: 250 }); keepView(300); }} title="Tout voir" aria-label="Tout voir"><Maximize size={15} /></button>
        </div>
      </div>
      <style>{themed(canvasCss)}</style>
    </Ctx.Provider>
  );
}

export default function Canvas(props) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

/* Six couleurs, les mêmes teintes que le surlignage, en version claire pour les bords et les étiquettes.
   Pas de backtick dans les commentaires de ce CSS (template literal). */
const canvasCss = `
.cvwrap { position: absolute; inset: 0; overflow: hidden; overflow: clip; container-type: inline-size; }
.cvwrap .react-flow {
  --xy-background-color-default: #1e1e1e;
  --xy-edge-stroke-default: #6f6f6f;
  --xy-connectionline-stroke-default: #7fa98d;
  --xy-selection-background-color-default: rgba(127, 169, 141, .08);
  --xy-selection-border-default: 1px dashed #7fa98d;
  background: #1e1e1e;
}
.cvwrap .react-flow__pane { cursor: grab; }
.cvwrap .react-flow__pane.dragging { cursor: grabbing; }
.cvwrap .react-flow__node:focus-visible { outline: 2px solid var(--accent-mid); outline-offset: 2px; border-radius: var(--r-lg); }

.k1 { --k: #c4675c; } .k2 { --k: #c98a52; } .k3 { --k: #bba453; }
.k4 { --k: #6f9e7c; } .k5 { --k: #5f93c4; } .k6 { --k: #8b7fd0; }

.cvtitle {
  position: absolute; top: 12px; left: 14px; z-index: 6;
  field-sizing: content; min-width: 9ch; max-width: calc(100% - 28px);
  background: rgba(30, 30, 30, .88); border: none; outline: none; border-radius: var(--r);
  color: #efefef; font-size: var(--fs-xl); font-weight: 700; padding: 4px 8px;
  caret-color: var(--accent);
}
.cvtitle::placeholder { color: #777777; }
.cvtitle:focus { box-shadow: 0 0 0 1px #363636; }

/* cartes */
.cvcard {
  width: 100%; height: 100%; position: relative;
  background: #252525; border: 1px solid #363636; border-radius: var(--r-lg);
  color: #dcddde; font-size: 14px; line-height: 1.5;
  box-shadow: 0 2px 10px rgba(0, 0, 0, .22);
  transition: border-color .12s, box-shadow .12s, opacity .12s;
}
.cvcard[class*=" k"] { border-color: var(--k); background: color-mix(in srgb, var(--k) 11%, #232323); }
.cvcard.sel { border-color: var(--accent-mid); box-shadow: 0 0 0 1px var(--accent-mid), 0 2px 10px rgba(0, 0, 0, .22); }
.cvcard[class*=" k"].sel { border-color: var(--k); box-shadow: 0 0 0 1px var(--k), 0 2px 10px rgba(0, 0, 0, .22); }
.cvcard.editing { cursor: text; }
.cvbody {
  height: 100%; overflow: auto; padding: 10px 14px; border-radius: var(--r-lg);
  scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; overflow-wrap: anywhere;
}
/* en écriture, le champ est dans le corps de la carte et prend la hauteur de son texte */
.cvta {
  display: block; width: 100%; min-height: 1.5em; resize: none; border: none; outline: none;
  background: transparent; color: inherit; font: inherit; line-height: 1.5; text-align: inherit;
  padding: 0; margin: 0; overflow: hidden; caret-color: var(--accent);
}
.cvcard.center { text-align: center; }
/* texte libre : ni cadre ni fond, une ligne par ligne écrite */
.cvcard.free, .cvcard.free[class*=" k"] { background: transparent; border-color: transparent; box-shadow: none; }
.cvcard.free[class*=" k"] { color: var(--k); }
.cvcard.free.sel, .cvcard.free.sel[class*=" k"] { border-color: transparent; box-shadow: none; outline: 1px dashed var(--accent-mid); outline-offset: 2px; }
.cvcard.free .cvbody { padding: 3px 4px; overflow: visible; }
.cvcard.free .cvmain { width: max-content; }
.cvcard.free .cvmain > div, .cvcard.free .cvta { white-space: pre; overflow-wrap: normal; }
.cvcard.center .cvtask { justify-content: center; }
/* sous-texte : une ligne grise, plus petite, sous le texte */
.cvsub {
  display: block; margin-top: 3px; font-size: .86em; line-height: 1.45; color: #8f8f8f;
  font-weight: 400; font-style: normal; white-space: pre-wrap;
}
textarea.cvsub { margin-top: 3px; }
.cvta::placeholder, .cvph { color: #777777; }
.cvh1 { font-size: 1.36em; font-weight: 700; color: #efefef; line-height: 1.3; margin: 2px 0 4px; }
.cvh2 { font-size: 1.15em; font-weight: 700; color: #efefef; line-height: 1.35; margin: 2px 0 3px; }
.cvh3 { font-size: 1em; font-weight: 600; color: var(--accent-hi); margin: 1px 0 2px; }
.cvli { position: relative; padding-left: 15px; }
.cvli::before {
  content: ""; position: absolute; left: 3px; top: .62em;
  width: 5px; height: 5px; border-radius: 50%; background: #8f8f8f;
}
.cvtask { display: flex; gap: 7px; align-items: flex-start; }
.cvbox {
  flex: 0 0 auto; width: 14px; height: 14px; margin-top: .22em;
  border: 1.5px solid #767676; border-radius: var(--r-xs);
  display: flex; align-items: center; justify-content: center; font-size: 10px; color: #fff;
}
.cvtask.done .cvbox { background: var(--accent-solid); border-color: var(--accent-solid); }
.cvtask.done > span:last-child { color: #8f8f8f; text-decoration: line-through; }
.cvgap { height: .55em; }
.cvbody b { color: #efefef; }
.cvbody a { color: var(--accent); text-decoration: underline; text-decoration-color: rgba(169, 199, 179, .4); text-underline-offset: 2px; }
.cvbody a:hover { text-decoration-color: var(--accent); }
/* en lecture seule (téléphone, cadenas) React Flow rend les cartes transparentes au toucher : le
   doigt déplace la vue. Les liens, eux, doivent rester touchables. */
.cvwrap .cvbody a { pointer-events: all; }
.cvtag { color: var(--accent); }
.cvdim { opacity: .25; }

/* images */
.cvimg {
  width: 100%; height: 100%; position: relative; border-radius: var(--r-lg);
  background: #252525; border: 1px solid #363636; box-shadow: 0 2px 10px rgba(0, 0, 0, .22);
}
.cvimg[class*=" k"] { border-color: var(--k); }
.cvimg.sel { border-color: var(--accent-mid); box-shadow: 0 0 0 1px var(--accent-mid); }
.cvimg img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: calc(var(--r-lg) - 1px); }
.cvimgwait {
  display: flex; align-items: center; justify-content: center; height: 100%;
  color: #8f8f8f; font-size: var(--fs-s); text-align: center; padding: 8px;
}

/* cadres : seuls l'étiquette et les poignées captent la souris */
.cvwrap .react-flow__node.cvgroupnode { pointer-events: none !important; }
/* traits de stylo : seul le trait (élargi par un tracé invisible) capte la souris */
.cvwrap .react-flow__node.cvdrawnode { pointer-events: none !important; }
.cvdrawnode .react-flow__resize-control { pointer-events: all; }
.cvdraw { width: 100%; height: 100%; }
.cvdraw svg { display: block; width: 100%; height: 100%; overflow: visible; }
.cvdraw path, .cvpenlive path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.cvdraw .cvink, .cvpenlive .cvinkdef { stroke: #dcddde; }
.cvdraw[class*=" k"] .cvink { stroke: var(--k); }
.cvdraw.fill .cvink { stroke: none; fill: #dcddde; }
.cvdraw.fill[class*=" k"] .cvink { fill: var(--k); }
.cvdraw .cvhit { stroke: transparent; stroke-width: 14px; pointer-events: stroke; cursor: grab; }
.cvdraw.sel { outline: 1px dashed var(--accent-mid); outline-offset: 3px; border-radius: 2px; }
.cvpen { cursor: crosshair; outline: none; }
.cvpen.erase { cursor: cell; }
.cvpen.grab { cursor: grab; }
.cvdraw.hl .cvink, .cvpenlive .hl { opacity: .38; }
.cvwrap.tooltext .cvcard, .cvwrap.tooltext .cvsub { cursor: text; }
/* bout libre d'une flèche : un point qui n'apparaît qu'au survol ou sélectionné */
.cvpt { position: relative; width: 100%; height: 100%; border-radius: 50%; cursor: move; }
.cvpt::after {
  content: ""; position: absolute; inset: 2px; border-radius: 50%;
  background: #1e1e1e; border: 2px solid var(--accent-mid); opacity: 0; transition: opacity .12s;
}
.cvwrap .react-flow__node.cvptnode:hover .cvpt::after, .cvpt.sel::after { opacity: 1; }
.cvwrap .react-flow__handle.cvpth {
  left: 50% !important; top: 50% !important; right: auto !important; bottom: auto !important;
  transform: translate(-50%, -50%); width: 1px; height: 1px; min-width: 0; min-height: 0;
  border: none; background: none; opacity: 0; pointer-events: none;
}
.cvwrap.ro .cvpt { cursor: default; }
.cvpenlive { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.cvgroupnode .cvglabel, .cvgroupnode .react-flow__resize-control { pointer-events: all; }
.cvgroup {
  width: 100%; height: 100%; position: relative;
  border: 1px solid #3c3c3c; border-radius: var(--r-lg); background: rgba(255, 255, 255, .025);
  transition: border-color .12s, opacity .12s;
}
.cvgroup[class*=" k"] {
  border-color: color-mix(in srgb, var(--k) 70%, transparent);
  background: color-mix(in srgb, var(--k) 7%, transparent);
}
.cvgroup.sel { border-color: var(--accent-mid); }
.cvglabel {
  position: absolute; left: 0; bottom: 100%; margin-bottom: 6px; max-width: 100%;
  background: #2c2c2c; color: #dcddde; font-size: 14px; font-weight: 600; line-height: 1.4;
  padding: 3px 9px; border-radius: var(--r-xs); cursor: grab;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cvgroup[class*=" k"] .cvglabel { background: var(--k); color: #151515; }
.cvglabel input {
  background: transparent; border: none; outline: none; color: inherit; font: inherit; padding: 0;
}
.cvglabel input::placeholder { color: inherit; opacity: .6; }
.cvwrap.ro .cvglabel { cursor: default; }

/* points d'accroche des flèches : au survol de la carte (ordinateur seulement, voir Handles) */
.cvwrap .react-flow__handle.cvh {
  width: 12px; height: 12px; min-width: 0; min-height: 0; border-radius: 50%;
  background: #1e1e1e; border: 2px solid var(--accent-mid); opacity: 0;
  transition: opacity .12s, transform .12s;
}
.cvwrap .react-flow__node:hover .cvh, .cvwrap .react-flow__node.selected .cvh { opacity: 1; }
.cvwrap .react-flow__handle.cvh:hover { background: var(--accent-mid); }
/* lecture seule : invisibles mais présents. React Flow a besoin de leur position pour tracer les flèches
   (avec display: none, plus aucune flèche ne s'affichait au téléphone). */
.cvwrap.ro .react-flow__handle.cvh { visibility: hidden; }

/* poignées de taille */
.cvwrap .react-flow__resize-control.handle {
  width: 9px; height: 9px; border: 1.5px solid var(--accent-mid); background: #1e1e1e; border-radius: 2px;
}
/* zone de prise plus large que le carré dessiné : 9 px se ratent à la souris */
.cvwrap .react-flow__resize-control.handle::after { content: ""; position: absolute; inset: -6px; }
.cvwrap .react-flow__resize-control.line { border-color: transparent; }
.cvwrap .react-flow__resize-control.line.left, .cvwrap .react-flow__resize-control.line.right { width: 8px; }
.cvwrap .react-flow__resize-control.line.top, .cvwrap .react-flow__resize-control.line.bottom { height: 8px; }

/* étiquettes des flèches */
.cvelabel {
  position: absolute; pointer-events: all; z-index: 2;
  background: #1e1e1e; color: #bdbdbd; font-size: var(--fs-m); line-height: 1.4;
  padding: 2px 8px; border: 1px solid #333; border-radius: var(--r-xs); white-space: nowrap;
}
.cvelabel.sel { border-color: var(--accent-mid); color: var(--accent-hi); }
.cvelabel input { background: transparent; border: none; outline: none; color: #efefef; font: inherit; padding: 0; }

.cvempty {
  position: absolute; inset: 0; z-index: 4; pointer-events: none;
  display: flex; align-items: center; justify-content: center; padding: 24px; text-align: center;
  color: #8f8f8f; font-size: var(--fs-m);
}

/* barres d'outils */
.cvwrap { --cvmapb: 66px; --cvgrip: 28px; }
.cvbar, .cvzoom, .cvtools {
  position: absolute; z-index: 8; display: flex; align-items: center; gap: 2px; padding: 4px;
  background: #252525; border: 1px solid #333; border-radius: var(--r-lg);
  box-shadow: 0 6px 24px rgba(0, 0, 0, .35);
}
.cvbar {
  left: 50%; bottom: calc(16px + env(safe-area-inset-bottom)); transform: translateX(-50%);
  width: max-content; max-width: calc(100% - 2 * 184px); flex-wrap: wrap; justify-content: center;
}
/* La barre ne passe jamais sous les panneaux des coins (outils à gauche, zoom à droite) : elle garde
   184 px de chaque côté. Canvas étroit : elle monte au-dessus d'eux et prend toute la largeur. */
@container (max-width: 860px) {
  .cvbar { bottom: calc(66px + env(safe-area-inset-bottom)); max-width: calc(100% - 24px); }
}
.cvzoom { right: 14px; bottom: calc(16px + env(safe-area-inset-bottom)); }
.cvtools { left: 14px; bottom: calc(16px + env(safe-area-inset-bottom)); }
.cvbar button, .cvzoom button, .cvtools button {
  display: flex; align-items: center; justify-content: center; gap: 6px; height: 34px; min-width: 34px;
  padding: 0 10px; background: none; border: none; border-radius: var(--r); cursor: pointer;
  color: #bdbdbd; font-size: var(--fs-m); white-space: nowrap;
}
.cvzoom button, .cvtools button { padding: 0; }
.cvbar button:hover, .cvzoom button:hover, .cvtools button:hover { background: #2e2e2e; color: var(--accent-hi); }
.cvsep { width: 1px; height: 20px; background: #363636; margin: 0 4px; }
.cvbar .cvsw { padding: 0; width: 30px; min-width: 30px; }
.cvsw span { width: 16px; height: 16px; border-radius: 50%; background: var(--k); }
.cvzoom button.on, .cvbar button.on, .cvtools button.on { background: var(--accent-surface); color: var(--accent-hi); }
.cvbar .cvsw.on { box-shadow: inset 0 0 0 1.5px var(--accent-mid); }
.cvswdef { background: #dcddde !important; }
.cvbar .cvsz, .cvbar .cvpw { padding: 0; width: 32px; min-width: 32px; }
.cvsz span { font-weight: 600; line-height: 1; }
.cvpw span { display: block; border-radius: 50%; background: currentColor; }
.cvszin {
  width: 52px; height: 30px; margin: 0 2px; padding: 0 4px 0 8px; border: 1px solid #363636; border-radius: var(--r);
  background: #1e1e1e; color: #dcddde; font: inherit; font-size: var(--fs-m);
}
.cvszin:focus { outline: none; border-color: var(--accent-mid); }
.cvhint { color: #8f8f8f; font-size: var(--fs-m); padding: 0 8px 0 6px; white-space: nowrap; }

/* copier une zone : calque en croix, rectangle en pointillés */
.cvzone { position: absolute; inset: 0; z-index: 7; cursor: crosshair; touch-action: none; }
.cvzrect {
  position: absolute; border: 1.5px dashed var(--accent-mid); border-radius: 2px;
  background: rgba(127, 169, 141, .08); pointer-events: none;
}

/* mini-carte, au-dessus des boutons de zoom ; on l'agrandit en tirant son coin haut-gauche */
.cvwrap .react-flow__panel.react-flow__minimap {
  margin: 0; right: 14px; bottom: calc(var(--cvmapb) + env(safe-area-inset-bottom));
  border: 1px solid #333; border-radius: var(--r-lg); overflow: hidden;
  box-shadow: 0 6px 24px rgba(0, 0, 0, .35);
}
.cvwrap .react-flow__minimap svg { display: block; }
/* la zone qui répond est centrée sur le coin de la mini-carte ; le petit angle dessiné part du centre */
.cvmapgrip {
  position: absolute; z-index: 6; width: var(--cvgrip); height: var(--cvgrip); cursor: nwse-resize; touch-action: none;
  margin-bottom: env(safe-area-inset-bottom);
}
.cvmapgrip::before {
  content: ""; position: absolute; left: calc(50% + 3px); top: calc(50% + 3px); width: 9px; height: 9px;
  border-left: 2px solid #8f8f8f; border-top: 2px solid #8f8f8f; border-top-left-radius: 3px;
}
.cvmapgrip:hover::before { border-color: var(--accent); }

@media (hover: none), (max-width: 899px) {
  .cvwrap { --cvmapb: 78px; }
  .cvzoom button { width: 44px; height: 44px; }
  .cvwrap { --cvgrip: 40px; }
}
`;
