/* Tableau.
   Fichier à part, comme le canvas : App.jsx garde le titre et monte <TableView>, qui écrit dans les notes
   par `onCommit(fn, force)` (historique global, ⌘Z).

   Données, inchangées pour les anciens tableaux (champ absent = valeur par défaut) :
   { kind: "table", title, cols: [Col], rows: [{ id, cells: { [colId]: string } }] }
   Col = { id, name, type?, width?, options? }
     type    : absent = texte | "number" | "check" | "date" | "select" | "url"
     width   : largeur en px réglée à la main (absente = automatique)
     options : étiquettes d'une colonne "select", [{ label, color }] (color = 0..5)
   Toutes les cellules restent du TEXTE : une case cochée = "1", une date = "AAAA-MM-JJ", une étiquette =
   son nom, une formule = "=…" (références enregistrées par identifiants, voir formula.js). Changer le type
   d'une colonne ne réécrit donc jamais les cellules : on peut revenir en arrière sans rien perdre.

   Le tri et la recherche ne changent que l'AFFICHAGE : l'ordre enregistré (et les numéros de ligne, qui
   servent aux formules) ne bouge que si on déplace une ligne. */
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Plus, Copy, Check, ChevronDown, ArrowUp, ArrowDown, Trash2, Type as TypeIcon, Hash, SquareCheck, Calendar,
  Tag, Link2, ExternalLink, ArrowLeftToLine, ArrowRightToLine, ChevronLeft, ChevronRight, ChevronUp,
  CopyPlus, X, MoveHorizontal, GripVertical,
} from "lucide-react";
import { evaluateTable, toStored, toDisplay, showValue, isError, parseNum, fmtNum, colLetter } from "./formula";
import { themed, themedColor } from "./theme";

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const TAG_BG = ["#5a2a26", "#5e3d22", "#55491f", "#2c4a32", "#26425c", "#403a66"]; // les fonds de surlignage (déjà dans FIXED)
const TYPES = [
  { id: "text", label: "Texte", Icon: TypeIcon },
  { id: "number", label: "Nombre", Icon: Hash },
  { id: "check", label: "Case à cocher", Icon: SquareCheck },
  { id: "date", label: "Date", Icon: Calendar },
  { id: "select", label: "Étiquette", Icon: Tag },
  { id: "url", label: "Lien", Icon: Link2 },
];
const MIN_W = 70, MAX_W = 900;
const GUT_W = 78, GUT_W_TOUCH = 34; // marge de gauche des contrôles de ligne (+, ⋮⋮, case), comme Notion
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TRUE_RX = /^(1|x|oui|vrai|true|yes|✓)$/i;
const typeOf = (c) => c.type || "text";
const isFormula = (v) => !!v && v[0] === "=" && v.length > 1;
const DATE_FMT = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : null;
const fmtDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return DATE_FMT && !Number.isNaN(dt.getTime()) ? DATE_FMT.format(dt) : iso;
};
const safeUrl = (v) => {
  const s = (v || "").trim();
  if (!s) return null;
  try {
    const u = new URL(/^www\./i.test(s) ? "https://" + s : s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch (e) { return null; }
};

/* Valeur affichée d'une cellule (formule calculée, nombre mis en forme, case, date…). Sert aussi à
   l'export Markdown et à la copie de plusieurs cellules. */
export function cellShown(col, raw, result) {
  const v = raw || "";
  if (isFormula(v)) return result === undefined ? "" : showValue(result);
  const t = typeOf(col);
  if (t === "check") return TRUE_RX.test(v.trim()) ? "✓" : "";
  if (t === "number") { const n = parseNum(v); return Number.isNaN(n) ? v : fmtNum(n); }
  if (t === "date" && ISO.test(v)) return fmtDate(v);
  return v;
}
/* pour App.jsx (export Markdown) : (row, col) -> texte affiché */
export function tableText(doc) {
  const res = evaluateTable(doc);
  return (r, c) => cellShown(c, r.cells[c.id], res.get(r.id + ":" + c.id));
}

/* valeur de tri : nombres, dates, cases, puis texte */
const sortKey = (col, raw, result) => {
  if (isFormula(raw)) {
    if (typeof result === "number") return { n: result };
    return { s: result === undefined || isError(result) ? "" : String(showValue(result)) };
  }
  const t = typeOf(col);
  if (t === "check") return { n: TRUE_RX.test((raw || "").trim()) ? 1 : 0 };
  if (t === "number") { const n = parseNum(raw); return Number.isNaN(n) ? { s: raw || "" } : { n }; }
  return { s: raw || "" };
};
const COLL = typeof Intl !== "undefined" ? new Intl.Collator("fr", { numeric: true, sensitivity: "base" }) : null;
const cmpKeys = (a, b) => {
  const ea = a.s === "", eb = b.s === "";
  if (ea !== eb) return ea ? 1 : -1; // les vides toujours à la fin
  if (a.n !== undefined && b.n !== undefined) return a.n - b.n;
  if (a.n !== undefined) return -1;
  if (b.n !== undefined) return 1;
  return COLL ? COLL.compare(a.s, b.s) : a.s.localeCompare(b.s);
};

/* TSV (Excel, Google Sheets, Notion) : tabulations, retours à la ligne, "guillemets" */
function parseTsv(text) {
  const rows = [];
  let row = [], cell = "", i = 0, q = false;
  const s = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  while (i < s.length) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i += 1; continue; }
      cell += ch; i += 1; continue;
    }
    if (ch === '"' && cell === "") { q = true; i += 1; continue; }
    if (ch === "\t") { row.push(cell); cell = ""; i += 1; continue; }
    if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i += 1; continue; }
    cell += ch; i += 1;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}
const toTsv = (grid) => grid.map((r) => r.map((v) => (/[\t\n"]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v)).join("\t")).join("\n");

/* ---------- une cellule ---------- */
const Cell = React.memo(function Cell(p) {
  const { col, raw, result, r, c, editing, draft, locked, insel, copied, tagMenuOpen } = p;
  const t = typeOf(col);
  const ta = useRef(null);
  const formula = isFormula(raw);
  /* au repos, les retours à la ligne s'affichent en espaces ; jamais en écriture, sinon ils seraient perdus */
  const text = editing ? draft : cellShown(col, raw, result).replace(/\n/g, " ");
  /* comme Notion : une seule ligne au repos ; la cellule en main s'ouvre par-dessus les rangées suivantes,
     sans les déplacer. --over = ce qui dépasse sous le tableau, sinon son défilement couperait le bas.
     Elle s'ouvre au relâchement du clic : ouverte dès l'appui, elle cacherait les cellules qu'on veut sélectionner. */
  const [held, setHeld] = useState(false);
  const open = editing && !insel && !held;
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "";
    if (!open) return;
    el.style.height = el.scrollHeight + "px";
    const wrap = el.closest(".tblwrap");
    const over = el.getBoundingClientRect().bottom - wrap.firstElementChild.getBoundingClientRect().bottom;
    wrap.style.setProperty("--over", Math.max(0, Math.ceil(over)) + "px");
    return () => wrap.style.removeProperty("--over");
  });
  const common = {
    "data-r": r, "data-c": c,
    onKeyDown: (e) => p.onKey(e, r, c),
    onFocus: () => p.onFocusCell(r, c),
    onBlur: () => p.onBlurCell(r, c),
    onPaste: (e) => p.onPaste(e, r, c),
  };
  const cls = "td" + (insel ? " insel" : "") + (t === "number" || (formula && typeof result === "number") ? " num" : "")
    + (formula && !editing && isError(result) ? " err" : "") + (formula && !editing ? " fx" : "");
  const down = (e) => {
    p.onCellDown(e, r, c);
    if (editing || e.pointerType === "touch") return;
    setHeld(true);
    const off = () => {
      setHeld(false);
      window.removeEventListener("pointerup", off);
      window.removeEventListener("pointercancel", off);
    };
    window.addEventListener("pointerup", off);
    window.addEventListener("pointercancel", off);
  };
  const enter = () => p.onCellEnter(r, c);

  /* une colonne passée en « case » garde ses textes : seule une cellule vide, cochée ou « 0 » devient une case
     (sinon un clic remplacerait le texte par une coche) */
  if (t === "check" && !formula && (!raw || TRUE_RX.test(raw.trim()) || raw.trim() === "0")) {
    const on = TRUE_RX.test((raw || "").trim());
    return (
      <div className={cls + " tdcheck"} onPointerDown={down} onPointerEnter={enter}>
        <button
          {...common}
          className={"tcheck" + (on ? " on" : "")}
          role="checkbox"
          aria-checked={on}
          aria-label="Case à cocher"
          onClick={() => { if (!locked) p.onSet(r, c, on ? "" : "1", true); }}
        >
          {on && <Check size={13} strokeWidth={3} />}
        </button>
      </div>
    );
  }
  if (t === "date" && !formula && (!raw || ISO.test(raw))) {
    return (
      <div className={cls + " tddate"} onPointerDown={down} onPointerEnter={enter}>
        <input
          {...common}
          type="date"
          required /* vide = :invalid, ce qui permet de cacher « jj/mm/aaaa » au repos (CSS) */
          value={raw || ""}
          readOnly={locked}
          onChange={(e) => p.onSet(r, c, e.target.value, true)}
        />
      </div>
    );
  }
  if (t === "select" && !formula) {
    const opt = (col.options || []).find((o) => o.label === raw);
    const bg = opt ? TAG_BG[opt.color % TAG_BG.length] : "#333333";
    return (
      <div className={cls + " tdsel"} onPointerDown={down} onPointerEnter={enter}>
        <button
          {...common}
          className={"tselbtn" + (tagMenuOpen ? " open" : "")}
          onClick={(e) => { if (!locked) p.onOpenTags(e.currentTarget, r, c); }}
          aria-label={raw ? "Étiquette : " + raw : "Choisir une étiquette"}
        >
          {raw ? <span className="tchip" style={{ background: themedColor(bg) }}>{raw}</span> : <span className="tph" />}
        </button>
      </div>
    );
  }
  const url = t === "url" && !formula ? safeUrl(raw) : null;
  return (
    <div className={cls + " tdtext" + (open ? " open" : "")} onPointerDown={down} onPointerEnter={enter}>
      <textarea
        {...common}
        ref={ta}
        rows={1}
        spellCheck={t === "text"}
        value={text}
        readOnly={locked}
        onChange={(e) => p.onDraft(r, c, e.target.value)}
      />
      {url && !editing && (
        <a className="tcellbtn" href={url} target="_blank" rel="noopener noreferrer" title="Ouvrir le lien" tabIndex={-1}
          onPointerDown={(e) => e.stopPropagation()}>
          <ExternalLink size={12} />
        </a>
      )}
      {raw && !editing && (
        <button className="tcellbtn" tabIndex={-1} title="Copier" onPointerDown={(e) => e.stopPropagation()}
          onClick={() => p.onCopy(cellShown(col, raw, result), r, c)}>
          {copied ? <Check size={12} /> : <Copy size={12} />}
        </button>
      )}
    </div>
  );
});

/* ---------- menu flottant ---------- */
export function Pop({ at, onClose, children, className }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y, vis: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, at.x));
    let top = at.y;
    if (top + h > window.innerHeight - 8) top = Math.max(8, (at.top !== undefined ? at.top : at.y) - h - 4);
    setPos({ left, top, vis: true });
  }, [at.x, at.y]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  return (
    <>
      <div className="tpopscrim" onPointerDown={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={ref} className={"tpop " + (className || "")} role="menu"
        style={{ left: pos.left, top: pos.top, visibility: pos.vis ? "visible" : "hidden" }}>
        {children}
      </div>
    </>
  );
}
export const Item = ({ Icon, label, onClick, danger, on, disabled }) => (
  <button className={"titem" + (danger ? " danger" : "") + (on ? " on" : "")} onClick={onClick} disabled={disabled} role="menuitem">
    {Icon ? <Icon size={14} /> : <span className="tdot" />}
    <span>{label}</span>
    {on && <Check size={13} className="ton" />}
  </button>
);

/* ---------- le tableau ---------- */
const TableView = forwardRef(function TableView({ doc, docId, locked, query, touch, theme, onCommit, onToast }, apiRef) {
  const root = useRef(null);
  const [edit, setEdit] = useState(null);        // { rid, cid, draft } cellule en cours d'écriture
  const [sel, setSel] = useState(null);          // { a: {r, c}, b: {r, c} } plage, en indices d'AFFICHAGE
  const [sort, setSort] = useState(null);        // { cid, dir: 1 | -1 }
  const [menu, setMenu] = useState(null);        // { kind: "col" | "row" | "tags", ... }
  const [liveW, setLiveW] = useState(null);      // { cid, w } pendant un redimensionnement
  const [drag, setDrag] = useState(null);        // { kind: "row" | "col", from, to, y | x }
  const [copied, setCopied] = useState(null);
  const [tagQ, setTagQ] = useState("");
  const [hoverRow, setHoverRow] = useState(null);     // ligne survolée : ses contrôles apparaissent dans la marge
  const [selRows, setSelRows] = useState(() => new Set()); // lignes cochées dans la marge
  const selDrag = useRef(null);
  const lastOrder = useRef([]);      // ordre affiché, figé pendant l'écriture (pas de ligne qui saute sous le curseur)
  const justDragged = useRef(false);
  const copyTimer = useRef(null);
  const pendingFocus = useRef(null);

  useEffect(() => { setEdit(null); setSel(null); setSort(null); setMenu(null); setSelRows(new Set()); }, [docId]);

  const results = useMemo(() => evaluateTable(doc), [doc]);
  const cols = doc.cols;
  const qn = (query || "").trim().toLowerCase();

  const freeze = !!edit;
  const view = useMemo(() => {
    let rows = doc.rows;
    const was = freeze ? new Map(lastOrder.current.map((id, i) => [id, i])) : null;
    if (qn) {
      rows = rows.filter((r) => (was && was.has(r.id)) || cols.some((c) => {
        const raw = r.cells[c.id] || "";
        return raw.toLowerCase().includes(qn) || cellShown(c, raw, results.get(r.id + ":" + c.id)).toLowerCase().includes(qn);
      }));
    }
    if (sort && was) {
      rows = [...rows].sort((a, b) => (was.has(a.id) ? was.get(a.id) : 1e9) - (was.has(b.id) ? was.get(b.id) : 1e9));
    } else if (sort) {
      const col = cols.find((c) => c.id === sort.cid);
      if (col) {
        rows = rows.map((r) => ({ r, k: sortKey(col, r.cells[col.id], results.get(r.id + ":" + col.id)) }))
          .sort((a, b) => {
            const ea = a.k.s === "" || (a.k.n === undefined && !a.k.s), eb = b.k.s === "" || (b.k.n === undefined && !b.k.s);
            if (ea !== eb) return ea ? 1 : -1;
            return cmpKeys(a.k, b.k) * sort.dir;
          })
          .map((x) => x.r);
      }
    }
    lastOrder.current = rows.map((r) => r.id);
    return rows;
  }, [doc.rows, cols, qn, sort, results, freeze]);
  const rowNo = useMemo(() => new Map(doc.rows.map((r, i) => [r.id, i + 1])), [doc.rows]);
  const natural = !sort && !qn; // l'affichage suit l'ordre enregistré : on peut déplacer les lignes

  /* ---------- écrire ---------- */
  const commit = (fn, force) => { if (!locked) onCommit(fn, force); };
  const setRaw = (rid, cid, v, force) => commit((d) => ({
    ...d,
    rows: d.rows.map((r) => {
      if (r.id !== rid) return r;
      const cells = { ...r.cells };
      if (v) cells[cid] = v; else delete cells[cid];
      return { ...r, cells };
    }),
  }), force);
  const setCols = (fn, force = true) => commit((d) => ({ ...d, cols: fn(d.cols) }), force);
  const patchCol = (cid, patch, force = true) => setCols((cs) => cs.map((c) => (c.id === cid ? { ...c, ...patch } : c)), force);

  const focusCell = (r, c, caretEnd = true) => {
    const el = root.current && root.current.querySelector('[data-r="' + r + '"][data-c="' + c + '"]');
    if (!el) return false;
    el.focus({ preventScroll: false });
    if (caretEnd && el.tagName === "TEXTAREA") { const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) {} }
    return true;
  };
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const { r, c } = pendingFocus.current;
    if (focusCell(r, c)) pendingFocus.current = null;
  });
  useImperativeHandle(apiRef, () => ({
    focusFirst: () => {
      if (!view.length && !locked) { addRowAt(doc.rows.length, true); return; }
      focusCell(0, 0);
    },
  }));

  const addRowAt = (at, focus) => {
    const nr = { id: uid(), cells: {} };
    commit((d) => { const rows = [...d.rows]; rows.splice(Math.max(0, Math.min(at, rows.length)), 0, nr); return { ...d, rows }; }, true);
    if (focus) pendingFocus.current = { r: view.length, c: 0 }; // une ligne neuve (vide) arrive en bas, triée ou non
    return nr;
  };
  const addCol = (at, base) => {
    const nc = { id: uid(), name: "", ...(base || {}) };
    setCols((cs) => { const a = [...cs]; a.splice(at === undefined ? a.length : at, 0, nc); return a; });
    setTimeout(() => {
      const el = root.current && root.current.querySelector('[data-colname="' + nc.id + '"]');
      if (el) el.focus();
    }, 30);
  };
  const delCol = (cid) => {
    if (cols.length <= 1) return;
    commit((d) => ({
      ...d,
      cols: d.cols.filter((c) => c.id !== cid),
      rows: d.rows.map((r) => { if (!(cid in r.cells)) return r; const cells = { ...r.cells }; delete cells[cid]; return { ...r, cells }; }),
    }), true);
    if (sort && sort.cid === cid) setSort(null);
    onToast("Colonne supprimée");
  };
  const delRow = (rid) => {
    commit((d) => ({ ...d, rows: d.rows.filter((r) => r.id !== rid) }), true);
    onToast("Ligne supprimée");
  };
  const moveRow = (from, to) => {
    if (from === to) return;
    commit((d) => { const rows = [...d.rows]; const [x] = rows.splice(from, 1); rows.splice(to, 0, x); return { ...d, rows }; }, true);
  };
  const moveCol = (from, to) => {
    if (from === to || to < 0 || to >= cols.length) return;
    setCols((cs) => { const a = [...cs]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; });
  };
  const dupRow = (rid) => {
    const i = doc.rows.findIndex((r) => r.id === rid);
    if (i < 0) return;
    const nr = { id: uid(), cells: { ...doc.rows[i].cells } };
    commit((d) => { const rows = [...d.rows]; rows.splice(i + 1, 0, nr); return { ...d, rows }; }, true);
  };

  /* ---------- écriture dans une cellule ---------- */
  const onFocusCell = (r, c) => {
    const row = view[r], col = cols[c];
    if (!row || !col) return;
    if (!selDrag.current) setSel((s) => (s && s.keep ? { a: s.a, b: s.b } : { a: { r, c }, b: { r, c } }));
    const raw = row.cells[col.id] || "";
    setEdit({ rid: row.id, cid: col.id, draft: toDisplay(raw, doc) });
  };
  const onBlurCell = (r, c) => {
    const row = view[r], col = cols[c];
    setEdit((e) => (e && row && col && e.rid === row.id && e.cid === col.id ? null : e));
  };
  const onDraft = (r, c, text) => {
    const row = view[r], col = cols[c];
    if (!row || !col || locked) return;
    setEdit({ rid: row.id, cid: col.id, draft: text });
    setRaw(row.id, col.id, toStored(text, doc), false);
  };
  const onSet = (r, c, v, force) => {
    const row = view[r], col = cols[c];
    if (row && col) setRaw(row.id, col.id, v, force);
  };
  const onCopy = async (text, r, c) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(r + ":" + c);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(null), 1400);
    } catch (e) {}
  };

  /* ---------- plage de cellules ---------- */
  const range = sel ? {
    r0: Math.min(sel.a.r, sel.b.r), r1: Math.max(sel.a.r, sel.b.r),
    c0: Math.min(sel.a.c, sel.b.c), c1: Math.max(sel.a.c, sel.b.c),
  } : null;
  const multi = !!range && (range.r0 !== range.r1 || range.c0 !== range.c1);
  const rangeGrid = () => {
    const g = [];
    for (let r = range.r0; r <= range.r1; r += 1) {
      const line = [];
      for (let c = range.c0; c <= range.c1; c += 1) {
        const row = view[r], col = cols[c];
        line.push(row && col ? cellShown(col, row.cells[col.id], results.get(row.id + ":" + col.id)) : "");
      }
      g.push(line);
    }
    return g;
  };
  const clearRange = () => {
    const ids = new Set();
    for (let r = range.r0; r <= range.r1; r += 1) if (view[r]) ids.add(view[r].id);
    const cids = cols.slice(range.c0, range.c1 + 1).map((c) => c.id);
    commit((d) => ({
      ...d,
      rows: d.rows.map((row) => {
        if (!ids.has(row.id)) return row;
        const cells = { ...row.cells };
        cids.forEach((cid) => delete cells[cid]);
        return { ...row, cells };
      }),
    }), true);
    setEdit(null);
  };
  const onCellDown = (e, r, c) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    if (e.shiftKey && sel) {
      e.preventDefault();
      setSel({ a: sel.a, b: { r, c }, keep: true });
      return;
    }
    selDrag.current = { r, c, moved: false };
    setSel({ a: { r, c }, b: { r, c } });
  };
  const onCellEnter = (r, c) => {
    if (hoverRow !== r) setHoverRow(r);
    const d = selDrag.current;
    if (!d) return;
    if (d.r !== r || d.c !== c) d.moved = true;
    if (d.moved) {
      if (document.activeElement && root.current && root.current.contains(document.activeElement)) {
        const s = window.getSelection && window.getSelection();
        if (s) s.removeAllRanges();
      }
      setSel({ a: { r: d.r, c: d.c }, b: { r, c }, keep: true });
    }
  };
  useEffect(() => {
    const up = () => { selDrag.current = null; };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  /* ---------- clavier ---------- */
  const go = (r, c) => {
    if (c < 0) { c = cols.length - 1; r -= 1; }
    if (c >= cols.length) { c = 0; r += 1; }
    if (r < 0) return;
    if (r >= view.length) {
      if (natural && !locked) { addRowAt(doc.rows.length, false); pendingFocus.current = { r: view.length, c }; }
      return;
    }
    setSel({ a: { r, c }, b: { r, c } });
    focusCell(r, c);
  };
  const extend = (dr, dc) => {
    const s = sel || { a: { r: 0, c: 0 }, b: { r: 0, c: 0 } };
    const b = { r: Math.max(0, Math.min(view.length - 1, s.b.r + dr)), c: Math.max(0, Math.min(cols.length - 1, s.b.c + dc)) };
    setSel({ a: s.a, b, keep: true });
  };
  const onKey = (e, r, c) => {
    const el = e.currentTarget;
    const isText = el.tagName === "TEXTAREA";
    const mod = e.metaKey || e.ctrlKey;
    if (multi && mod && (e.key === "c" || e.key === "x")) {
      e.preventDefault();
      navigator.clipboard && navigator.clipboard.writeText(toTsv(rangeGrid())).catch(() => {});
      if (e.key === "x" && !locked) clearRange();
      return;
    }
    if (multi && (e.key === "Delete" || e.key === "Backspace") && !locked) { e.preventDefault(); clearRange(); return; }
    if (e.key === "Escape") {
      if (multi) { setSel({ a: { r, c }, b: { r, c } }); return; }
      el.blur();
      return;
    }
    const pos = isText ? el.selectionStart : 0;
    const end = isText ? el.selectionEnd : 0;
    const val = isText ? el.value : "";
    const atStart = !isText || (pos === 0 && end === 0);
    const atEnd = !isText || (pos === val.length && end === val.length);
    const firstLine = !isText || val.lastIndexOf("\n", pos - 1) < 0;
    const lastLine = !isText || val.indexOf("\n", end) < 0;
    if (e.key === "Tab") { e.preventDefault(); go(r, c + (e.shiftKey ? -1 : 1)); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      if (!isText && el.classList.contains("tcheck")) return; // Entrée sur une case : la coche (clic natif)
      if (!isText && el.classList.contains("tselbtn")) return;
      e.preventDefault();
      go(r + 1, c);
      return;
    }
    if (e.key === "Enter" && e.altKey && isText && !locked) {
      e.preventDefault();
      const v = val.slice(0, pos) + "\n" + val.slice(end);
      onDraft(r, c, v);
      requestAnimationFrame(() => { try { el.setSelectionRange(pos + 1, pos + 1); } catch (x) {} });
      return;
    }
    const nav = { ArrowUp: [-1, 0, firstLine], ArrowDown: [1, 0, lastLine], ArrowLeft: [0, -1, atStart], ArrowRight: [0, 1, atEnd] }[e.key];
    if (nav && nav[2] && !e.altKey && !mod) {
      e.preventDefault();
      if (e.shiftKey) { extend(nav[0], nav[1]); return; }
      const nr = r + nav[0], nc = c + nav[1];
      if (nr < 0 || nr >= view.length || nc < 0 || nc >= cols.length) return;
      go(nr, nc);
    }
  };

  /* ---------- coller un bloc (Excel, Sheets, Notion) ---------- */
  const onPaste = (e, r, c) => {
    if (locked) return;
    const text = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
    const body = text.replace(/\r?\n$/, "");
    if (!/[\t\n]/.test(body)) return; // une seule valeur : collage normal dans la cellule
    e.preventDefault();
    const grid = parseTsv(body);
    const width = Math.max(...grid.map((l) => l.length));
    commit((d) => {
      let cs = d.cols;
      const need = c + width - cs.length;
      if (need > 0) cs = [...cs, ...Array.from({ length: need }, () => ({ id: uid(), name: "" }))];
      const rows = [...d.rows];
      const targetIds = [];
      for (let i = 0; i < grid.length; i += 1) {
        const vr = view[r + i];
        if (vr) targetIds.push(vr.id);
        else { const nr = { id: uid(), cells: {} }; rows.push(nr); targetIds.push(nr.id); }
      }
      const byId = new Map(targetIds.map((id, i) => [id, grid[i]]));
      const tmp = { ...d, cols: cs, rows };
      return {
        ...tmp,
        rows: rows.map((row) => {
          const line = byId.get(row.id);
          if (!line) return row;
          const cells = { ...row.cells };
          line.forEach((v, j) => {
            const col = cs[c + j];
            if (!col) return;
            const val = v.trim() === "" ? "" : toStored(v, tmp);
            if (val) cells[col.id] = val; else delete cells[col.id];
          });
          return { ...row, cells };
        }),
      };
    }, true);
    setEdit(null);
    setSel({ a: { r, c }, b: { r: r + grid.length - 1, c: c + width - 1 }, keep: true });
  };

  /* ---------- largeur des colonnes ---------- */
  const startResize = (e, col) => {
    if (locked || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const th = e.currentTarget.parentElement;
    const startX = e.clientX, startW = th.getBoundingClientRect().width;
    let w = startW;
    const move = (ev) => { w = Math.round(Math.max(MIN_W, Math.min(MAX_W, startW + ev.clientX - startX))); setLiveW({ cid: col.id, w }); };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLiveW(null);
      if (Math.abs(w - startW) >= 2) patchCol(col.id, { width: w });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ---------- glisser une ligne ou une colonne ---------- */
  const startDrag = (e, kind, from) => {
    if (locked || e.button !== 0 || e.pointerType === "touch") return;
    if (kind === "row" && !natural) return;
    const sx = e.clientX, sy = e.clientY;
    let started = false, to = from;
    const marks = () => [...root.current.querySelectorAll(kind === "row" ? ".tgut" : ".th[data-ci]")];
    const move = (ev) => {
      if (!started && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 5) return;
      started = true;
      const els = marks();
      const box = root.current.querySelector(".tbl").getBoundingClientRect();
      to = els.length;
      for (let i = 0; i < els.length; i += 1) {
        const b = els[i].getBoundingClientRect();
        if (kind === "row" ? ev.clientY < b.top + b.height / 2 : ev.clientX < b.left + b.width / 2) { to = i; break; }
      }
      const ref = els[Math.min(to, els.length - 1)].getBoundingClientRect();
      const line = kind === "row"
        ? (to >= els.length ? ref.bottom : ref.top) - box.top
        : (to >= els.length ? ref.right : ref.left) - box.left;
      setDrag({ kind, from, to, line });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (!started) return;
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 0);
      const dest = to > from ? to - 1 : to;
      if (kind === "row") moveRow(from, dest); else moveCol(from, dest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ---------- menus ---------- */
  const openAt = (el, extra) => {
    const b = el.getBoundingClientRect();
    setMenu({ ...extra, at: { x: b.left, y: b.bottom + 4, top: b.top } });
  };
  const closeMenu = () => { setMenu(null); setTagQ(""); };
  const onOpenTags = (el, r, c) => { setTagQ(""); openAt(el, { kind: "tags", r, c }); };

  const colMenu = () => {
    const ci = cols.findIndex((c) => c.id === menu.cid);
    const col = cols[ci];
    if (!col) return null;
    const t = typeOf(col);
    const sorted = sort && sort.cid === col.id ? sort.dir : 0;
    const act = (fn) => () => { fn(); closeMenu(); };
    return (
      <Pop at={menu.at} onClose={closeMenu}>
        <div className="tlabel">Type</div>
        {TYPES.map((ty) => (
          <Item key={ty.id} Icon={ty.Icon} label={ty.label} on={t === ty.id} disabled={locked}
            onClick={act(() => patchCol(col.id, { type: ty.id === "text" ? undefined : ty.id }))} />
        ))}
        <div className="tsep" />
        <Item Icon={ArrowUp} label="Trier de A à Z" on={sorted === 1} onClick={act(() => setSort(sorted === 1 ? null : { cid: col.id, dir: 1 }))} />
        <Item Icon={ArrowDown} label="Trier de Z à A" on={sorted === -1} onClick={act(() => setSort(sorted === -1 ? null : { cid: col.id, dir: -1 }))} />
        {!locked && (
          <>
            <div className="tsep" />
            <Item Icon={ArrowLeftToLine} label="Insérer à gauche" onClick={act(() => addCol(ci))} />
            <Item Icon={ArrowRightToLine} label="Insérer à droite" onClick={act(() => addCol(ci + 1))} />
            <Item Icon={ChevronLeft} label="Déplacer à gauche" disabled={ci === 0} onClick={act(() => moveCol(ci, ci - 1))} />
            <Item Icon={ChevronRight} label="Déplacer à droite" disabled={ci === cols.length - 1} onClick={act(() => moveCol(ci, ci + 1))} />
            {col.width && <Item Icon={MoveHorizontal} label="Largeur automatique" onClick={act(() => patchCol(col.id, { width: undefined }))} />}
            {t === "select" && (col.options || []).length > 0 && (
              <>
                <div className="tsep" />
                <div className="tlabel">Étiquettes</div>
                {(col.options || []).map((o, oi) => (
                  <div className="topt" key={o.label}>
                    <button className="tchip" style={{ background: themedColor(TAG_BG[o.color % 6]) }}
                      title="Changer la couleur"
                      onClick={() => patchCol(col.id, { options: col.options.map((x, xi) => (xi === oi ? { ...x, color: (x.color + 1) % 6 } : x)) })}>
                      {o.label}
                    </button>
                    <button className="toptx" title="Retirer cette étiquette de la liste"
                      onClick={() => patchCol(col.id, { options: col.options.filter((x, xi) => xi !== oi) })}><X size={12} /></button>
                  </div>
                ))}
              </>
            )}
            {cols.length > 1 && (
              <>
                <div className="tsep" />
                <Item Icon={Trash2} label="Supprimer la colonne" danger onClick={act(() => delCol(col.id))} />
              </>
            )}
          </>
        )}
      </Pop>
    );
  };

  const rowMenu = () => {
    const i = doc.rows.findIndex((r) => r.id === menu.rid);
    if (i < 0) return null;
    const act = (fn) => () => { fn(); closeMenu(); };
    return (
      <Pop at={menu.at} onClose={closeMenu}>
        <Item Icon={ArrowUp} label="Insérer au-dessus" onClick={act(() => addRowAt(i, false))} />
        <Item Icon={ArrowDown} label="Insérer en dessous" onClick={act(() => addRowAt(i + 1, false))} />
        <Item Icon={ChevronUp} label="Monter" disabled={!natural || i === 0} onClick={act(() => moveRow(i, i - 1))} />
        <Item Icon={ChevronDown} label="Descendre" disabled={!natural || i === doc.rows.length - 1} onClick={act(() => moveRow(i, i + 1))} />
        <Item Icon={CopyPlus} label="Dupliquer" onClick={act(() => dupRow(menu.rid))} />
        <div className="tsep" />
        <Item Icon={Trash2} label="Supprimer la ligne" danger onClick={act(() => delRow(menu.rid))} />
        {!natural && <div className="tnote">Triée ou filtrée : retire le tri ou la recherche pour déplacer les lignes.</div>}
      </Pop>
    );
  };

  const tagsMenu = () => {
    const row = view[menu.r], col = cols[menu.c];
    if (!row || !col) return null;
    const opts = col.options || [];
    const q = tagQ.trim();
    const shown = q ? opts.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : opts;
    const exact = opts.some((o) => o.label.toLowerCase() === q.toLowerCase());
    const pick = (label) => { setRaw(row.id, col.id, label, true); closeMenu(); requestAnimationFrame(() => focusCell(menu.r, menu.c)); };
    const create = () => {
      if (!q) return;
      if (!exact) patchCol(col.id, { options: [...opts, { label: q, color: opts.length % TAG_BG.length }] });
      pick(exact ? opts.find((o) => o.label.toLowerCase() === q.toLowerCase()).label : q);
    };
    return (
      <Pop at={menu.at} onClose={closeMenu} className="ttags">
        <input autoFocus className="ttagin" placeholder="Chercher ou créer…" value={tagQ}
          onChange={(e) => setTagQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (shown.length === 1 && !exact && q && shown[0]) pick(shown[0].label); else create(); } }} />
        <div className="ttaglist">
          {shown.map((o) => (
            <button key={o.label} className="titem" onClick={() => pick(o.label)}>
              <span className="tchip" style={{ background: themedColor(TAG_BG[o.color % 6]) }}>{o.label}</span>
              {row.cells[col.id] === o.label && <Check size={13} className="ton" />}
            </button>
          ))}
          {q && !exact && <button className="titem" onClick={create}><Plus size={14} /><span>Créer « {q} »</span></button>}
          {!q && !opts.length && <div className="tnote">Tape un nom pour créer la première étiquette.</div>}
        </div>
        {row.cells[col.id] && <><div className="tsep" /><Item Icon={X} label="Retirer l'étiquette" onClick={() => pick("")} /></>}
      </Pop>
    );
  };

  /* ---------- totaux des colonnes Nombre ---------- */
  const numCols = cols.map((c) => typeOf(c) === "number");
  const hasTotals = numCols.some(Boolean);
  const totals = hasTotals ? cols.map((c, ci) => {
    if (!numCols[ci]) return null;
    let s = 0, n = 0;
    view.forEach((r) => {
      const raw = r.cells[c.id] || "";
      const v = isFormula(raw) ? results.get(r.id + ":" + c.id) : parseNum(raw);
      if (typeof v === "number" && !Number.isNaN(v)) { s += v; n += 1; }
    });
    return n ? fmtNum(Math.round(s * 1e10) / 1e10) : "";
  }) : null;

  /* ---------- lignes cochées dans la marge ---------- */
  const toggleRow = (rid) => setSelRows((s0) => { const s1 = new Set(s0); if (s1.has(rid)) s1.delete(rid); else s1.add(rid); return s1; });
  const allChecked = view.length > 0 && view.every((r) => selRows.has(r.id));
  const toggleAll = () => setSelRows(allChecked ? new Set() : new Set(view.map((r) => r.id)));
  const delSelected = () => {
    const ids = new Set(selRows);
    commit((d) => ({ ...d, rows: d.rows.filter((r) => !ids.has(r.id)) }), true);
    onToast(ids.size > 1 ? ids.size + " lignes supprimées" : "Ligne supprimée");
    setSelRows(new Set());
  };
  const dupSelected = () => {
    const ids = new Set(selRows);
    commit((d) => ({ ...d, rows: d.rows.flatMap((r) => (ids.has(r.id) ? [r, { id: uid(), cells: { ...r.cells } }] : [r])) }), true);
    setSelRows(new Set());
  };
  useEffect(() => { // une ligne supprimée (⌘Z, autre appareil) ne reste pas cochée
    setSelRows((s0) => {
      if (!s0.size) return s0;
      const ids = new Set(doc.rows.map((r) => r.id));
      const s1 = new Set([...s0].filter((x) => ids.has(x)));
      return s1.size === s0.size ? s0 : s1;
    });
  }, [doc.rows]);

  /* ---------- rendu ---------- */
  const gut = touch ? GUT_W_TOUCH : GUT_W;
  const widthOf = (c) => (liveW && liveW.cid === c.id ? liveW.w : c.width);
  const template = gut + "px " + cols.map((c) => (widthOf(c) ? widthOf(c) + "px" : "minmax(150px, 1fr)")).join(" ") + " 36px";
  const editing = edit && cols.find((c) => c.id === edit.cid) && view.find((r) => r.id === edit.rid) ? edit : null;
  /* lettres de colonnes et numéros de ligne : seulement quand on écrit une formule (ils servent à =A1) */
  const showRefs = !!(editing && editing.draft && editing.draft[0] === "=");
  const anySel = selRows.size > 0;

  return (
    <div className={"tview" + (drag ? " dragging" : "") + (touch ? " touch" : "") + (showRefs ? " refs" : "") + (anySel ? " rowsel" : "")}
      ref={root} style={{ "--gut": gut + "px" }}>
      <style>{tableSheet()}</style>
      {anySel && !locked && (
        <div className="tselbar">
          <span>{selRows.size} {selRows.size > 1 ? "lignes sélectionnées" : "ligne sélectionnée"}</span>
          <button onClick={dupSelected}><CopyPlus size={13} /> Dupliquer</button>
          <button className="danger" onClick={delSelected}><Trash2 size={13} /> Supprimer</button>
          <button onClick={() => setSelRows(new Set())} title="Tout décocher" aria-label="Tout décocher"><X size={13} /></button>
        </div>
      )}
      <div className="tblwrap">
        <div className="tbl" style={{ gridTemplateColumns: template }} onPointerLeave={() => setHoverRow(null)}>
          <div className="thgut">
            {!touch && !locked && view.length > 0 && (
              <button className={"tgchk" + (allChecked ? " on" : "")} role="checkbox" aria-checked={allChecked}
                title={allChecked ? "Tout décocher" : "Tout cocher"} onClick={toggleAll}>
                {allChecked && <Check size={11} strokeWidth={3} />}
              </button>
            )}
          </div>
          {cols.map((c, ci) => {
            const sorted = sort && sort.cid === c.id ? sort.dir : 0;
            const ty = TYPES.find((x) => x.id === typeOf(c)) || TYPES[0];
            const T = ty.Icon;
            return (
              <div className={"th" + (drag && drag.kind === "col" && drag.from === ci ? " moving" : "")} key={c.id} data-ci={ci}>
                {showRefs && <span className="tletter">{colLetter(ci)}</span>}
                <span className="ttype" title={locked ? ty.label : ty.label + " · glisser pour déplacer la colonne"}
                  onPointerDown={(e) => startDrag(e, "col", ci)}>
                  <T size={13} />
                </span>
                <input
                  data-colname={c.id}
                  value={c.name}
                  placeholder="Colonne"
                  readOnly={locked}
                  onChange={(e) => patchCol(c.id, { name: e.target.value }, false)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); if (view.length) focusCell(0, ci); } }}
                />
                {sorted !== 0 && (
                  <button className="tsortbtn" title="Retirer le tri" onClick={() => setSort(null)}>
                    {sorted === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                  </button>
                )}
                <button className="tmenubtn" title="Options de la colonne" aria-label={"Options de la colonne " + (c.name || colLetter(ci))}
                  onClick={(e) => openAt(e.currentTarget, { kind: "col", cid: c.id })}>
                  <ChevronDown size={13} />
                </button>
                {!locked && <span className="tresize" onPointerDown={(e) => startResize(e, c)}
                  onDoubleClick={() => patchCol(c.id, { width: undefined })} title="Glisser pour élargir · double-clic : automatique" />}
              </div>
            );
          })}
          <div className="th thend">
            {!locked && <button onClick={() => addCol()} title="Ajouter une colonne" aria-label="Ajouter une colonne"><Plus size={14} /></button>}
          </div>

          {view.map((row, r) => {
            const i = doc.rows.findIndex((x) => x.id === row.id);
            const checked = selRows.has(row.id);
            return (
              <React.Fragment key={row.id}>
                <div
                  className={"tgut" + (hoverRow === r ? " hov" : "") + (checked ? " sel" : "") + (drag && drag.kind === "row" && drag.from === i ? " moving" : "")}
                  onPointerEnter={() => setHoverRow(r)}
                >
                  {showRefs ? (
                    <span className="tgnum">{rowNo.get(row.id)}</span>
                  ) : !locked && (
                    <>
                      {!touch && (
                        <button className="tgadd" tabIndex={-1} title="Ajouter une ligne en dessous (Alt : au-dessus)"
                          aria-label="Ajouter une ligne"
                          onClick={(e) => { addRowAt(e.altKey ? i : i + 1, false); if (natural) pendingFocus.current = { r: e.altKey ? r : r + 1, c: 0 }; }}>
                          <Plus size={14} />
                        </button>
                      )}
                      <button className="tgrip" tabIndex={-1}
                        title={touch ? "Options de la ligne" : "Glisser pour déplacer · clic : options"}
                        aria-label="Options de la ligne"
                        onPointerDown={(e) => startDrag(e, "row", i)}
                        onClick={(e) => { if (!justDragged.current) openAt(e.currentTarget, { kind: "row", rid: row.id }); }}>
                        <GripVertical size={14} />
                      </button>
                      {!touch && (
                        <button className={"tgchk" + (checked ? " on" : "")} tabIndex={-1} role="checkbox" aria-checked={checked}
                          aria-label="Sélectionner la ligne" onClick={() => toggleRow(row.id)}>
                          {checked && <Check size={11} strokeWidth={3} />}
                        </button>
                      )}
                    </>
                  )}
                </div>
                {cols.map((c, ci) => {
                  const key = row.id + ":" + c.id;
                  const isEd = !!editing && editing.rid === row.id && editing.cid === c.id;
                  return (
                    <Cell
                      key={c.id}
                      col={c}
                      raw={row.cells[c.id] || ""}
                      result={results.get(key)}
                      r={r}
                      c={ci}
                      editing={isEd}
                      draft={isEd ? editing.draft : ""}
                      locked={locked}
                      theme={theme} /* pas lu par Cell : le fait redessiner ses étiquettes au changement de thème */
                      insel={(multi && r >= range.r0 && r <= range.r1 && ci >= range.c0 && ci <= range.c1) || checked}
                      copied={copied === r + ":" + ci}
                      tagMenuOpen={!!menu && menu.kind === "tags" && menu.r === r && menu.c === ci}
                      onKey={onKey}
                      onFocusCell={onFocusCell}
                      onBlurCell={onBlurCell}
                      onDraft={onDraft}
                      onSet={onSet}
                      onPaste={onPaste}
                      onCopy={onCopy}
                      onCellDown={onCellDown}
                      onCellEnter={onCellEnter}
                      onOpenTags={onOpenTags}
                    />
                  );
                })}
                <div className="tdend" onPointerEnter={() => setHoverRow(r)} />
              </React.Fragment>
            );
          })}

          {hasTotals && view.length > 0 && (
            <>
              <div className="tfootlbl" title="Somme des colonnes Nombre">Σ</div>
              {totals.map((t, ci) => <div className={"tfoot" + (t !== null ? " num" : "")} key={cols[ci].id}>{t || ""}</div>)}
              <div className="tfoot" />
            </>
          )}
        </div>
        {drag && <div className={"tdropline " + drag.kind} style={drag.kind === "row" ? { top: drag.line } : { left: drag.line }} />}
      </div>

      {showRefs && (
        <div className="thint">
          <b>Formule</b> · les lettres sont les colonnes, les numéros les lignes : <code>=A1*B1</code>, <code>=SOMME(B1:B9)</code>,
          {" "}<code>=SI(C2&gt;10;"ok";"")</code> · séparer avec <code>;</code>
        </div>
      )}
      {qn && view.length === 0 && <div className="empty">Aucun résultat pour « {query.trim()} »</div>}
      {!locked && !qn && (
        <button className="ghost tnewrow" onClick={() => addRowAt(doc.rows.length, true)}>
          <Plus size={14} /> Ajouter une ligne
        </button>
      )}

      {menu && menu.kind === "col" && colMenu()}
      {menu && menu.kind === "row" && rowMenu()}
      {menu && menu.kind === "tags" && tagsMenu()}
    </div>
  );
});
export default TableView;

const tableCss = `
/* Style Notion : pas de cadre, des filets fins, les contrôles d'une ligne
   (+, ⋮⋮, case) n'apparaissent qu'au survol, dans la marge à gauche. */
.tview { position: relative; margin-top: 12px; }
.tview .tblwrap {
  position: relative; overflow-x: auto; padding-bottom: calc(4px + var(--over, 0px)); margin-bottom: calc(-1 * var(--over, 0px));
  margin-left: calc(-1 * var(--gut)); /* la marge des contrôles déborde à gauche : les colonnes restent alignées sur le titre */
}
.tview.dragging, .tview.dragging * { cursor: grabbing !important; user-select: none; }
.tview .tbl { display: grid; min-width: 100%; width: max-content; background: transparent; overflow-x: clip; }
.tview .th, .tview .td, .tview .tdend, .tview .thend, .tview .tfoot { border-bottom: 1px solid #2f2f2f; min-width: 0; }
.tview .th, .tview .td { border-right: 1px solid #2f2f2f; }
.tview .th, .tview .thend { border-top: 1px solid #2f2f2f; }
.tview .th { position: relative; display: flex; align-items: center; gap: 4px; background: transparent; padding-left: 8px; }
.tview .th.moving, .tview .tgut.moving { opacity: .45; }
.tview .tletter {
  flex: 0 0 auto; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 4px;
  display: flex; align-items: center; justify-content: center;
  font-size: 10.5px; font-weight: 700; color: #dcebe1; background: #2b342f; user-select: none;
}
.tview .ttype { flex: 0 0 auto; display: flex; color: #7a7a7a; cursor: grab; padding: 2px; border-radius: 4px; }
.tview .ttype:hover { color: #b9b9b9; background: #2a2a2a; }
.tview .th input {
  flex: 1; min-width: 0; background: transparent; border: none; outline: none;
  color: #9b9b9b; font-size: var(--fs-s); font-weight: 500; padding: 9px 2px;
}
.tview .th input:focus { color: #dcddde; }
.tview .th input::placeholder { color: #6a6a6a; font-weight: 400; }
.tview .tmenubtn, .tview .tsortbtn, .tview .thend button {
  flex: 0 0 auto; display: flex; background: none; border: none; cursor: pointer;
  color: #7a7a7a; padding: 5px; border-radius: var(--r); transition: opacity .12s, color .12s, background .12s;
}
.tview .tmenubtn { opacity: 0; margin-right: 4px; }
.tview .th:hover .tmenubtn, .tview .tmenubtn:focus-visible { opacity: .8; }
.tview .tmenubtn:hover, .tview .tsortbtn:hover, .tview .thend button:hover { color: var(--accent); background: #2a2a2a; opacity: 1; }
.tview .tsortbtn { color: var(--accent); }
.tview .tresize { position: absolute; top: 0; right: -4px; width: 8px; height: 100%; cursor: col-resize; z-index: 2; }
.tview .tresize:hover { background: rgba(143, 179, 154, .35); }
.tview .thend { display: flex; align-items: center; justify-content: flex-start; padding: 0 2px; }

/* marge de gauche : contrôles de la ligne, figés quand le tableau défile sur le côté */
.tview .thgut, .tview .tgut, .tview .tfootlbl {
  position: sticky; left: 0; z-index: 2; background: #1e1e1e;
  display: flex; align-items: center; justify-content: flex-end; gap: 1px; padding-right: 4px;
}
.tview .tgut { align-items: flex-start; padding-top: 8px; }
.tview .tgut > button, .tview .thgut > button { opacity: 0; transition: opacity .1s; }
.tview .tgut.hov > button, .tview .tgut.sel > button, .tview .thgut:hover > button,
.tview.rowsel .tgchk { opacity: 1; }
.tview .tgadd, .tview .tgrip {
  display: flex; align-items: center; justify-content: center; width: 22px; height: 24px; padding: 0;
  background: none; border: none; border-radius: 4px; color: #7a7a7a; cursor: pointer;
}
.tview .tgrip { cursor: grab; }
.tview .tgadd:hover, .tview .tgrip:hover { background: #2a2a2a; color: #cfcfcf; }
.tview .tgchk {
  width: 16px; height: 16px; margin: 4px 3px; padding: 0; border-radius: 4px; border: 1.5px solid #5c5c5c;
  background: transparent; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #ffffff;
}
.tview .tgchk.on { background: var(--accent-solid); border-color: var(--accent-solid); }
.tview .tgnum { color: #a9c7b3; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; padding: 2px 6px 0 0; }
.tview .tdend { background: transparent; }

/* flotte en bas de l'écran : en flux, elle poussait le tableau et la ligne suivante quittait la souris */
.tview .tselbar {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 40;
  display: flex; align-items: center; gap: 6px; max-width: calc(100vw - 32px); padding: 5px 6px 5px 12px;
  background: #262626; border: 1px solid #3b3b3b; border-radius: var(--r-lg); color: #cfcfcf; font-size: var(--fs-s);
  box-shadow: 0 12px 34px rgba(0, 0, 0, .5); white-space: nowrap;
}
.tview .tselbar span { margin-right: 8px; }
.tview .tselbar button {
  display: flex; align-items: center; gap: 5px; background: none; border: none; cursor: pointer; font: inherit;
  color: #cfcfcf; padding: 5px 8px; border-radius: var(--r);
}
.tview .tselbar button:hover { background: #313131; }
.tview .tselbar button.danger { color: #e07b7b; }
.tview .tselbar button.danger:hover { background: #382b2b; }

.tview .td { position: relative; display: flex; align-items: flex-start; background: transparent; transition: background .1s; }
.tview .td textarea {
  flex: 1; min-width: 0; display: block; resize: none; overflow: hidden; background: transparent;
  border: none; outline: none; color: #dcddde; font: inherit; font-size: var(--fs-m); line-height: 1.45;
  padding: 9px 8px; caret-color: var(--accent); white-space: nowrap;
}
.tview .tdtext { --cellfs: var(--fs-m); min-height: calc(var(--cellfs) * 1.45 + 18px); }
.tview .tdtext:not(.open) textarea { clip-path: inset(0 0 9px); }
.tview .tdtext:not(.open):not(.num) textarea {
  -webkit-mask-image: linear-gradient(to right, black calc(100% - 28px), transparent);
  mask-image: linear-gradient(to right, black calc(100% - 28px), transparent);
}
/* au-dessus de la réserve du bas de .tblwrap, sinon le premier clic se perd */
.tview .tnewrow { position: relative; }
.tview .td.open textarea {
  position: absolute; top: 0; left: 0; width: 100%; min-height: 100%; white-space: pre-wrap; overflow-wrap: anywhere;
  background: #232323; box-shadow: inset 0 0 0 1.5px var(--accent-mid), 0 10px 28px rgba(0, 0, 0, .4);
}
.tview .td textarea::placeholder { color: #5e5e5e; }
.tview .td:focus-within { background: #232323; box-shadow: inset 0 0 0 1.5px var(--accent-mid); z-index: 1; }
.tview .td.num textarea { text-align: right; font-variant-numeric: tabular-nums; }
.tview .td.fx textarea { color: #a9c7b3; }
.tview .td.err textarea { color: #e07b7b; }
.tview .td.insel { background: rgba(48, 103, 168, .22); }
.tview .td.insel:focus-within { box-shadow: inset 0 0 0 1px #5f93c4; }
.tview .tcellbtn {
  flex: 0 0 auto; display: flex; align-self: center; background: none; border: none; cursor: pointer;
  color: #767676; padding: 5px; margin-right: 3px; border-radius: var(--r); opacity: 0; transition: opacity .12s;
}
.tview .td:hover .tcellbtn { opacity: .75; }
.tview .tcellbtn:hover { opacity: 1; color: var(--accent); background: #2f2f2f; }

.tview .tdcheck, .tview .tdsel, .tview .tddate { align-items: center; }
.tview .tcheck {
  width: 20px; height: 20px; margin: 9px 10px; border-radius: 5px; border: 1.5px solid #5c5c5c;
  background: transparent; display: flex; align-items: center; justify-content: center; cursor: pointer;
  color: #ffffff; padding: 0; outline: none;
}
.tview .tcheck.on { background: var(--accent-solid); border-color: var(--accent-solid); }
.tview .tcheck:focus-visible { box-shadow: 0 0 0 2px var(--accent-mid); }
.tview .tddate input {
  flex: 1; min-width: 0; background: transparent; border: none; outline: none; color: #dcddde;
  font: inherit; font-size: var(--fs-m); padding: 8px 8px; color-scheme: dark;
}
.tview .tddate input:invalid:not(:focus)::-webkit-datetime-edit { opacity: 0; }
.tview .tddate input::-webkit-calendar-picker-indicator { opacity: .35; cursor: pointer; }
.tview .tddate:hover input::-webkit-calendar-picker-indicator, .tview .tddate input:focus::-webkit-calendar-picker-indicator { opacity: .8; }
.tview .tselbtn {
  flex: 1; min-width: 0; display: flex; align-items: center; min-height: 38px; padding: 6px 8px;
  background: none; border: none; cursor: pointer; text-align: left; outline: none; font: inherit;
}
.tview .tph { color: #5e5e5e; font-size: var(--fs-m); }
.tview .tchip {
  display: inline-flex; align-items: center; max-width: 100%; padding: 2px 9px; border-radius: 999px;
  color: #ececec; font-size: var(--fs-s); line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  border: none; font-family: inherit;
}

.tview .tfoot {
  background: transparent; color: #9b9b9b; font-size: var(--fs-s); font-weight: 600; padding: 8px;
  font-variant-numeric: tabular-nums; border-bottom: none;
}
.tview .tfoot.num { text-align: right; }
.tview .tfootlbl { color: #7c7c7c; font-size: var(--fs-s); padding-right: 10px; }

.tview .tdropline { position: absolute; background: #5f93c4; z-index: 5; pointer-events: none; }
.tview .tdropline.row { left: var(--gut); right: 2px; height: 2px; margin-top: -1px; }
.tview .tdropline.col { top: 0; bottom: 4px; width: 2px; margin-left: 1px; }

.tview .thint { margin: 8px 2px 0; color: #8f8f8f; font-size: var(--fs-s); line-height: 1.6; }
.tview .thint b { color: #c4c4c4; font-weight: 600; }
.tview .thint code { background: #2a2a2a; border-radius: 4px; padding: 1px 5px; color: #dcebe1; font-size: .95em; }
.tview .tkeys { margin: 6px 2px 0; color: #6f6f6f; font-size: var(--fs-xs); }
@media (max-width: 899px) { .tview .tblwrap { margin-left: calc(-1 * min(var(--gut), 16px)); } }

.tpopscrim { position: fixed; inset: 0; z-index: 60; }
.tpop {
  position: fixed; z-index: 61; min-width: 210px; max-width: min(300px, calc(100vw - 16px));
  max-height: min(70vh, 460px); overflow-y: auto; padding: 5px;
  background: #262626; border: 1px solid #3b3b3b; border-radius: var(--r-lg); box-shadow: 0 14px 40px rgba(0, 0, 0, .55);
}
.tpop .tlabel { padding: 6px 9px 3px; color: #7c7c7c; font-size: var(--fs-xs); font-weight: 600; letter-spacing: .4px; text-transform: uppercase; }
.tpop .tsep { height: 1px; background: #333333; margin: 5px 4px; }
.tpop .titem {
  display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px; padding: 6px 9px;
  background: none; border: none; border-radius: var(--r); cursor: pointer; text-align: left;
  color: #d0d0d0; font: inherit; font-size: var(--fs-s);
}
.tpop .titem:hover:not(:disabled) { background: #313131; }
.tpop .titem:disabled { opacity: .4; cursor: default; }
.tpop .titem svg { flex: 0 0 auto; color: #8f8f8f; }
.tpop .titem.on { color: #dcebe1; }
.tpop .titem .ton { margin-left: auto; color: var(--accent); }
.tpop .titem.danger, .tpop .titem.danger svg { color: #e07b7b; }
.tpop .titem.danger:hover { background: #382b2b; }
.tpop .tdot { width: 14px; }
.tpop .tnote { padding: 6px 9px; color: #8f8f8f; font-size: var(--fs-xs); line-height: 1.5; }
.tpop .topt { display: flex; align-items: center; gap: 6px; padding: 3px 9px; }
.tpop .topt .tchip { cursor: pointer; }
.tpop .toptx { display: flex; background: none; border: none; color: #767676; cursor: pointer; padding: 4px; border-radius: var(--r); }
.tpop .toptx:hover { color: #e07b7b; background: #382b2b; }
.tpop .ttagin {
  width: 100%; box-sizing: border-box; background: #1e1e1e; border: 1px solid #333333; border-radius: var(--r);
  color: #e6e6e6; font: inherit; font-size: var(--fs-s); padding: 8px 9px; outline: none; margin-bottom: 4px;
}
.tpop .ttagin:focus { border-color: var(--accent-mid); }

@media (hover: none) {
  .tview .tmenubtn, .tview .tcellbtn { opacity: .7; }
  .tview .tmenubtn, .tview .tcellbtn, .tview .thend button { padding: 9px; }
  .tview .tgut > button { opacity: .7; }
  .tview .tgrip { width: 28px; height: 30px; }
  .tview .tresize, .tview .tkeys { display: none; }
  .tpop .titem { min-height: 42px; }
  .tview .td textarea, .tview .tddate input, .tpop .ttagin { font-size: 16px; }
  .tview .tdtext { --cellfs: 16px; }
}
`;
/* pour Board.jsx : ses menus réutilisent .tpop, dont le style vit ici */
export const tableSheet = () => themed(tableCss);
