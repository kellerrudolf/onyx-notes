/* Formules du tableau, comme dans un tableur : une cellule qui commence par « = » est
   calculée. Écrit à la main, sans bibliothèque : HyperFormula est sous licence GPL, les autres moteurs
   sont gros ou abandonnés, et Onyx n'a besoin que des fonctions courantes.

   Références stables : l'utilisateur tape A1, B2, A1:B5 (colonne en lettres, ligne = numéro affiché à
   gauche). On ENREGISTRE la référence par identifiants, ⟦idLigne|idColonne⟧, et on la réaffiche en A1 à
   l'édition. Insérer, supprimer, déplacer ou trier des lignes ne fausse donc jamais une formule ; une
   cellule supprimée donne #REF!.

   Conventions françaises : « ; » sépare les arguments, la virgule entre deux chiffres est décimale
   (=SOMME(1,5;2) vaut 3,5). « , » ailleurs sépare aussi les arguments (=SUM(A1,B1) marche). */

export const colLetter = (i) => {
  let s = "";
  let n = i + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};
const letterIndex = (s) => {
  let n = 0;
  for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/* nombre écrit à la française ou à l'anglaise : « 1 234,5 », « 12,5 », « 3.5 », « -4 » */
export const parseNum = (raw) => {
  if (typeof raw === "number") return raw;
  if (raw == null) return NaN;
  const s = String(raw).trim().replace(/[\s  ]/g, "");
  if (!/^[-+]?(\d+([.,]\d+)?|[.,]\d+)$/.test(s)) return NaN;
  return parseFloat(s.replace(",", "."));
};

const FMT = typeof Intl !== "undefined" ? new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 10 }) : null;
export const fmtNum = (n) => (FMT ? FMT.format(n) : String(n));

const ERR = (code) => ({ err: code });
const isErr = (v) => v && typeof v === "object" && v.err;

/* ---------- références : A1 <-> ⟦id|id⟧ ---------- */
const REF_ID_RX = /⟦([^|⟧]+)\|([^⟧]+)⟧/g;
/* A1 hors guillemets ; $A$1 accepté ($ ignoré). Pas suivi d'une lettre ni d'une parenthèse (fonction). */
const A1_RX = /(^|[^A-Za-z0-9_.⟦"$])\$?([A-Za-z]{1,3})\$?([0-9]{1,6})(?![A-Za-z0-9_(])/g;

/* applique fn aux morceaux hors chaînes "…" */
const outsideStrings = (text, fn) => text.split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : fn(p))).join("");

export function toStored(text, doc) {
  if (!text || text[0] !== "=") return text;
  return outsideStrings(text, (part) => part.replace(A1_RX, (m, pre, col, row) => {
    const c = doc.cols[letterIndex(col)];
    const r = doc.rows[Number(row) - 1];
    return c && r ? pre + "⟦" + r.id + "|" + c.id + "⟧" : m;
  }));
}

export function toDisplay(stored, doc) {
  if (!stored || stored[0] !== "=" || stored.indexOf("⟦") < 0) return stored;
  const ri = new Map(doc.rows.map((r, i) => [r.id, i]));
  const ci = new Map(doc.cols.map((c, i) => [c.id, i]));
  return stored.replace(REF_ID_RX, (m, rid, cid) => (ri.has(rid) && ci.has(cid) ? colLetter(ci.get(cid)) + (ri.get(rid) + 1) : "#REF!"));
}

/* ---------- analyse ---------- */
function tokenize(src) {
  const t = [];
  let i = 0;
  const s = src;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === "⟦") {
      const j = s.indexOf("⟧", i);
      if (j < 0) throw ERR("#REF!");
      const [rid, cid] = s.slice(i + 1, j).split("|");
      t.push({ k: "ref", rid, cid });
      i = j + 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1, out = "";
      for (;;) {
        if (j >= s.length) throw ERR("#VALEUR!");
        if (s[j] === '"') { if (s[j + 1] === '"') { out += '"'; j += 2; continue; } break; }
        out += s[j]; j += 1;
      }
      t.push({ k: "str", v: out });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(s[i + 1] || ""))) {
      let j = i;
      while (j < s.length && /[0-9]/.test(s[j])) j += 1;
      if ((s[j] === "." || s[j] === ",") && /[0-9]/.test(s[j + 1] || "")) { j += 1; while (j < s.length && /[0-9]/.test(s[j])) j += 1; }
      t.push({ k: "num", v: parseFloat(s.slice(i, j).replace(",", ".")) });
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_.$]/.test(s[j])) j += 1;
      const word = s.slice(i, j);
      const m = word.replace(/\$/g, "").match(/^([A-Za-z]{1,3})([0-9]{1,6})$/);
      if (m && s[j] !== "(") t.push({ k: "a1", col: letterIndex(m[1]), row: Number(m[2]) - 1 });
      else t.push({ k: "id", v: word.replace(/\$/g, "").toUpperCase() });
      i = j;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>") { t.push({ k: "op", v: two }); i += 2; continue; }
    if ("+-*/^&=<>():;,%".includes(ch)) { t.push({ k: "op", v: ch }); i += 1; continue; }
    throw ERR("#NOM?");
  }
  return t;
}

const PREC = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };

function parse(tokens) {
  let p = 0;
  const peek = () => tokens[p];
  const isOp = (v) => peek() && peek().k === "op" && peek().v === v;
  const eat = (v) => { if (!isOp(v)) throw ERR("#VALEUR!"); p += 1; };

  const primary = () => {
    const tk = tokens[p++];
    if (!tk) throw ERR("#VALEUR!");
    let node;
    if (tk.k === "num") node = { t: "num", v: tk.v };
    else if (tk.k === "str") node = { t: "str", v: tk.v };
    else if (tk.k === "ref" || tk.k === "a1") {
      node = { t: "ref", ref: tk };
      if (isOp(":")) {
        p += 1;
        const tk2 = tokens[p++];
        if (!tk2 || (tk2.k !== "ref" && tk2.k !== "a1")) throw ERR("#REF!");
        node = { t: "range", a: tk, b: tk2 };
      }
    } else if (tk.k === "id") {
      if (isOp("(")) {
        p += 1;
        const args = [];
        if (!isOp(")")) {
          for (;;) {
            args.push(expr(0));
            if (isOp(";") || isOp(",")) { p += 1; continue; }
            break;
          }
        }
        eat(")");
        node = { t: "fn", name: tk.v, args };
      } else if (tk.v === "VRAI" || tk.v === "TRUE") node = { t: "bool", v: true };
      else if (tk.v === "FAUX" || tk.v === "FALSE") node = { t: "bool", v: false };
      else throw ERR("#NOM?");
    } else if (tk.k === "op" && tk.v === "(") { node = expr(0); eat(")"); }
    else if (tk.k === "op" && (tk.v === "-" || tk.v === "+")) node = { t: "neg", minus: tk.v === "-", x: unary() };
    else throw ERR("#VALEUR!");
    while (isOp("%")) { p += 1; node = { t: "pct", x: node }; }
    return node;
  };
  const unary = () => primary();
  const expr = (min) => {
    let left = unary();
    for (;;) {
      const tk = peek();
      if (!tk || tk.k !== "op" || PREC[tk.v] === undefined || PREC[tk.v] < min) break;
      p += 1;
      const right = expr(tk.v === "^" ? PREC[tk.v] : PREC[tk.v] + 1);
      left = { t: "bin", op: tk.v, a: left, b: right };
    }
    return left;
  };
  const tree = expr(0);
  if (p < tokens.length) throw ERR("#VALEUR!");
  return tree;
}

/* ---------- calcul ---------- */
const toN = (v) => {
  if (isErr(v)) return v;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === "" || v == null) return 0;
  const n = parseNum(v);
  return Number.isNaN(n) ? ERR("#VALEUR!") : n;
};
const toS = (v) => (typeof v === "number" ? fmtNum(v) : typeof v === "boolean" ? (v ? "VRAI" : "FAUX") : v == null ? "" : String(v));
const toB = (v) => (typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : String(v).trim() !== "" && String(v).toUpperCase() !== "FAUX");
const flat = (args) => args.flatMap((a) => (Array.isArray(a) ? a : [a]));
const nums = (args) => flat(args).filter((v) => typeof v === "number");
const firstErr = (arr) => arr.find(isErr);

/* critère de NB.SI / SOMME.SI : « >10 », « <>x », « x », 5 */
const match = (crit) => {
  const c = typeof crit === "string" ? crit.trim() : crit;
  if (typeof c === "boolean") return (v) => v === c;
  if (typeof c === "string") {
    const m = c.match(/^(<=|>=|<>|<|>|=)(.*)$/);
    if (m) {
      const rn = parseNum(m[2]);
      return (v) => {
        const a = typeof v === "number" ? v : parseNum(v);
        const useNum = !Number.isNaN(rn) && !Number.isNaN(a);
        const x = useNum ? a : toS(v).toLowerCase();
        const y = useNum ? rn : m[2].toLowerCase();
        switch (m[1]) {
          case "<": return x < y; case ">": return x > y; case "<=": return x <= y; case ">=": return x >= y;
          case "<>": return x !== y; default: return x === y;
        }
      };
    }
    const rn = parseNum(c);
    if (!Number.isNaN(rn)) return (v) => (typeof v === "number" ? v : parseNum(v)) === rn;
    return (v) => toS(v).toLowerCase() === c.toLowerCase();
  }
  return (v) => (typeof v === "number" ? v : parseNum(v)) === c;
};

const FN = {
  SOMME: (a) => firstErr(flat(a)) || nums(a).reduce((s, x) => s + x, 0),
  MOYENNE: (a) => { const e = firstErr(flat(a)); if (e) return e; const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : ERR("#DIV/0!"); },
  MIN: (a) => firstErr(flat(a)) || (nums(a).length ? Math.min(...nums(a)) : 0),
  MAX: (a) => firstErr(flat(a)) || (nums(a).length ? Math.max(...nums(a)) : 0),
  NB: (a) => nums(a).length,
  NBVAL: (a) => flat(a).filter((v) => v !== "" && v != null).length,
  PRODUIT: (a) => firstErr(flat(a)) || nums(a).reduce((s, x) => s * x, 1),
  SI: (a) => (isErr(a[0]) ? a[0] : toB(a[0]) ? (a[1] ?? true) : (a[2] ?? false)),
  SIERREUR: (a) => (isErr(a[0]) ? (a[1] ?? "") : a[0]),
  ET: (a) => firstErr(flat(a)) || flat(a).every(toB),
  OU: (a) => firstErr(flat(a)) || flat(a).some(toB),
  NON: (a) => (isErr(a[0]) ? a[0] : !toB(a[0])),
  ARRONDI: (a) => { const x = toN(a[0]), d = toN(a[1] ?? 0); if (isErr(x)) return x; if (isErr(d)) return d; const k = Math.pow(10, d); return Math.round(x * k) / k; },
  ABS: (a) => { const x = toN(a[0]); return isErr(x) ? x : Math.abs(x); },
  ENT: (a) => { const x = toN(a[0]); return isErr(x) ? x : Math.floor(x); },
  MOD: (a) => { const x = toN(a[0]), y = toN(a[1]); if (isErr(x)) return x; if (isErr(y)) return y; return y === 0 ? ERR("#DIV/0!") : x - y * Math.floor(x / y); },
  PUISSANCE: (a) => { const x = toN(a[0]), y = toN(a[1]); return isErr(x) ? x : isErr(y) ? y : Math.pow(x, y); },
  RACINE: (a) => { const x = toN(a[0]); return isErr(x) ? x : x < 0 ? ERR("#NOMBRE!") : Math.sqrt(x); },
  CONCAT: (a) => firstErr(flat(a)) || flat(a).map(toS).join(""),
  NBCAR: (a) => (isErr(a[0]) ? a[0] : toS(a[0]).length),
  MAJUSCULE: (a) => (isErr(a[0]) ? a[0] : toS(a[0]).toUpperCase()),
  MINUSCULE: (a) => (isErr(a[0]) ? a[0] : toS(a[0]).toLowerCase()),
  AUJOURDHUI: () => { const d = new Date(); return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear(); },
  "NB.SI": (a) => { const f = match(a[1]); return flat([a[0]]).filter((v) => f(v)).length; },
  "SOMME.SI": (a) => {
    const f = match(a[1]);
    const crit = flat([a[0]]);
    const sum = a[2] !== undefined ? flat([a[2]]) : crit;
    let s = 0;
    crit.forEach((v, i) => { if (f(v)) { const n = toN(sum[i]); if (!isErr(n)) s += n; } });
    return s;
  },
};
/* noms anglais et variantes */
Object.assign(FN, {
  SUM: FN.SOMME, AVERAGE: FN.MOYENNE, COUNT: FN.NB, COUNTA: FN.NBVAL, PRODUCT: FN.PRODUIT, IF: FN.SI,
  IFERROR: FN.SIERREUR, AND: FN.ET, OR: FN.OU, NOT: FN.NON, ROUND: FN.ARRONDI, INT: FN.ENT, POWER: FN.PUISSANCE,
  SQRT: FN.RACINE, CONCATENER: FN.CONCAT, CONCATENATE: FN.CONCAT, LEN: FN.NBCAR, UPPER: FN.MAJUSCULE,
  LOWER: FN.MINUSCULE, TODAY: FN.AUJOURDHUI, COUNTIF: FN["NB.SI"], SUMIF: FN["SOMME.SI"],
});
export const FUNCTIONS = Object.keys(FN);

/* Calcule toutes les formules d'un tableau. Renvoie Map "idLigne:idColonne" -> valeur (nombre, texte,
   booléen ou { err }). Les cellules ordinaires ne sont pas dans la Map. */
export function evaluateTable(doc) {
  const out = new Map();
  if (!doc || !doc.rows || !doc.cols) return out;
  const rowIdx = new Map(doc.rows.map((r, i) => [r.id, i]));
  const colIdx = new Map(doc.cols.map((c, i) => [c.id, i]));
  const colType = new Map(doc.cols.map((c) => [c.id, c.type || "text"]));
  const trees = new Map();
  const busy = new Set();

  const raw = (rid, cid) => {
    const r = doc.rows[rowIdx.get(rid)];
    return r ? (r.cells[cid] || "") : "";
  };
  const value = (rid, cid) => {
    if (!rowIdx.has(rid) || !colIdx.has(cid)) return ERR("#REF!");
    const v = raw(rid, cid);
    if (v[0] === "=") return cell(rid, cid);
    if (colType.get(cid) === "check") return /^(1|x|oui|vrai|true|yes|✓)$/i.test(v.trim());
    if (v === "") return "";
    const n = parseNum(v);
    return Number.isNaN(n) ? v : n;
  };
  const resolve = (tk) => {
    if (tk.k === "ref") return [tk.rid, tk.cid];
    const r = doc.rows[tk.row], c = doc.cols[tk.col];
    return r && c ? [r.id, c.id] : [null, null];
  };
  const ev = (n) => {
    switch (n.t) {
      case "num": case "str": case "bool": return n.v;
      case "ref": { const [rid, cid] = resolve(n.ref); return rid ? value(rid, cid) : ERR("#REF!"); }
      case "range": {
        const [r1, c1] = resolve(n.a), [r2, c2] = resolve(n.b);
        if (!r1 || !r2 || !rowIdx.has(r1) || !rowIdx.has(r2) || !colIdx.has(c1) || !colIdx.has(c2)) return ERR("#REF!");
        const ra = Math.min(rowIdx.get(r1), rowIdx.get(r2)), rb = Math.max(rowIdx.get(r1), rowIdx.get(r2));
        const ca = Math.min(colIdx.get(c1), colIdx.get(c2)), cb = Math.max(colIdx.get(c1), colIdx.get(c2));
        const vals = [];
        for (let ci = ca; ci <= cb; ci += 1) for (let ri = ra; ri <= rb; ri += 1) vals.push(value(doc.rows[ri].id, doc.cols[ci].id));
        return vals;
      }
      case "neg": { const x = toN(ev(n.x)); return isErr(x) ? x : n.minus ? -x : x; }
      case "pct": { const x = toN(ev(n.x)); return isErr(x) ? x : x / 100; }
      case "fn": {
        const f = FN[n.name];
        if (!f) return ERR("#NOM?");
        const args = n.args.map(ev);
        return f(args);
      }
      case "bin": {
        let a = ev(n.a), b = ev(n.b);
        if (Array.isArray(a) || Array.isArray(b)) return ERR("#VALEUR!");
        if (isErr(a)) return a;
        if (isErr(b)) return b;
        if (n.op === "&") return toS(a) + toS(b);
        if (["=", "<>", "<", ">", "<=", ">="].includes(n.op)) {
          const bothNum = typeof a !== "string" && typeof b !== "string";
          const x = bothNum ? toN(a) : toS(a).toLowerCase();
          const y = bothNum ? toN(b) : toS(b).toLowerCase();
          switch (n.op) {
            case "=": return x === y; case "<>": return x !== y; case "<": return x < y;
            case ">": return x > y; case "<=": return x <= y; default: return x >= y;
          }
        }
        a = toN(a); b = toN(b);
        if (isErr(a)) return a;
        if (isErr(b)) return b;
        switch (n.op) {
          case "+": return a + b;
          case "-": return a - b;
          case "*": return a * b;
          case "/": return b === 0 ? ERR("#DIV/0!") : a / b;
          default: { const r = Math.pow(a, b); return Number.isFinite(r) ? r : ERR("#NOMBRE!"); }
        }
      }
      default: return ERR("#VALEUR!");
    }
  };
  const cell = (rid, cid) => {
    const key = rid + ":" + cid;
    if (out.has(key)) return out.get(key);
    if (busy.has(key)) return ERR("#CYCLE!");
    busy.add(key);
    let res;
    try {
      let tree = trees.get(key);
      if (!tree) { tree = parse(tokenize(raw(rid, cid).slice(1))); trees.set(key, tree); }
      res = ev(tree);
      if (Array.isArray(res)) res = res.length === 1 ? res[0] : ERR("#VALEUR!");
      if (typeof res === "number" && !Number.isFinite(res)) res = ERR("#NOMBRE!");
    } catch (e) {
      res = isErr(e) ? e : ERR("#VALEUR!");
    }
    busy.delete(key);
    out.set(key, res);
    return res;
  };

  for (const r of doc.rows) for (const c of doc.cols) {
    const v = r.cells[c.id];
    if (v && v[0] === "=" && v.length > 1) cell(r.id, c.id);
  }
  return out;
}

/* Texte affiché pour une valeur calculée */
export const showValue = (v) => (isErr(v) ? v.err : toS(v));
export const isError = isErr;
