/* Kanban : une AUTRE VUE d'un tableau, comme dans Notion.
   Mêmes données que le tableau, rien à migrer (champ absent = valeur par défaut) :
     doc.view     : absent = tableau | "board"
     doc.boardCol : id de la colonne « Étiquette » qui donne les colonnes du kanban
                    (absent, ou colonne disparue = la première colonne Étiquette)
   Une carte = une ligne. Son titre = la première colonne qui n'est pas l'étiquette ; les autres valeurs
   non vides s'affichent dessous. Glisser une carte change son étiquette ET sa place dans doc.rows : l'ordre
   des cartes d'une colonne est l'ordre des lignes du tableau. Une étiquette vide ou inconnue = « Sans … ».
   Souris : glisser direct, clic = écrire le titre, ⋯ = menu. Doigt : appui long = glisser, toucher = menu
   (Modifier, Déplacer vers…, Supprimer) — glisser au doigt se rate, le menu est le chemin sûr. */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus, MoreHorizontal, Trash2, Pencil, ArrowRight } from "lucide-react";
import { evaluateTable } from "./formula";
import { themed, themedColor } from "./theme";
import { Pop, Item, TAG_BG, cellShown, tableSheet } from "./Table";

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const NONE = "\u0000none"; // clé de la colonne « Sans … » (aucune étiquette ne peut s'appeler comme ça)
const isFormula = (v) => !!v && v[0] === "=" && v.length > 1;

export const boardGroupCol = (doc) => {
  const sel = (doc.cols || []).filter((c) => c.type === "select");
  return sel.find((c) => c.id === doc.boardCol) || sel[0] || null;
};
/* passer en kanban : s'il manque l'étiquette (ou une colonne pour le titre des cartes), on les crée */
export const boardNeedsCols = (doc) => {
  const g = boardGroupCol(doc);
  return !g || !doc.cols.some((c) => c.id !== g.id);
};
export function toBoard(d) {
  let cols = d.cols;
  let g = boardGroupCol(d);
  if (!g) {
    g = { id: uid(), name: "Statut", type: "select", options: [
      { label: "À faire", color: 1 }, { label: "En cours", color: 4 }, { label: "Fait", color: 3 }] };
    cols = [...cols, g];
  }
  if (!cols.some((c) => c.id !== g.id)) cols = [{ id: uid(), name: "Nom" }, ...cols];
  return { ...d, cols, view: "board", boardCol: g.id };
}

export default function BoardView({ doc, docId, locked, query, touch, onCommit }) {
  const g = boardGroupCol(doc);
  const titleCol = g ? doc.cols.find((c) => c.id !== g.id) || null : null;
  const results = useMemo(() => evaluateTable(doc), [doc]);
  const qn = (query || "").trim().toLowerCase();
  const [edit, setEdit] = useState(null);   // { rid, draft, isNew }
  const [menu, setMenu] = useState(null);   // { rid, at }
  const [drag, setDrag] = useState(null);   // { rid, x, y, dx, dy, w, to: { key, before } }
  const wrap = useRef(null);
  const press = useRef(null);
  const dragRef = useRef(null);
  dragRef.current = drag;
  const editRef = useRef(null); // lu par saveEdit : un blur arrivé après Échap ne doit rien réécrire
  editRef.current = edit;

  useEffect(() => { setEdit(null); setMenu(null); setDrag(null); }, [docId]);

  const commit = (fn) => { if (!locked) onCommit(fn, true); };
  const opts = useMemo(() => {
    const seen = new Set();
    return ((g && g.options) || []).filter((o) => (seen.has(o.label) ? false : seen.add(o.label)));
  }, [g]);
  const laneOf = (r) => { const v = (g && r.cells[g.id]) || ""; return opts.some((o) => o.label === v) ? v : NONE; };
  const noneLabel = "Sans " + ((g && g.name) || "étiquette").toLowerCase();

  const lanes = useMemo(() => {
    if (!g) return [];
    const by = new Map([[NONE, []], ...opts.map((o) => [o.label, []])]);
    doc.rows.forEach((r) => {
      if (qn && !doc.cols.some((c) => {
        const raw = r.cells[c.id] || "";
        return raw.toLowerCase().includes(qn) || cellShown(c, raw, results.get(r.id + ":" + c.id)).toLowerCase().includes(qn);
      })) return;
      by.get(laneOf(r)).push(r);
    });
    const out = opts.map((o) => ({ key: o.label, label: o.label, color: o.color, rows: by.get(o.label) }));
    if (by.get(NONE).length) out.unshift({ key: NONE, label: noneLabel, rows: by.get(NONE) });
    return out;
  }, [doc, g, opts, qn, results]);

  /* ---------- écrire ---------- */
  /* place la ligne `rid` dans la colonne `key`, avant la carte `before` (ou en fin de colonne) */
  const moveCard = (rid, key, before) => commit((d) => {
    const row = d.rows.find((r) => r.id === rid);
    if (!row) return d;
    const cells = { ...row.cells };
    if (key === NONE) delete cells[g.id]; else cells[g.id] = key;
    const rest = d.rows.filter((r) => r.id !== rid);
    let i = before ? rest.findIndex((r) => r.id === before) : -1;
    if (i < 0) {
      let last = -1;
      rest.forEach((r, j) => { if (laneOf(r) === key) last = j; });
      i = last < 0 ? rest.length : last + 1;
    }
    rest.splice(i, 0, { ...row, cells });
    return { ...d, rows: rest };
  });
  const addCard = (key) => {
    const id = uid();
    commit((d) => {
      const rows = [...d.rows];
      let last = -1;
      rows.forEach((r, j) => { if (laneOf(r) === key) last = j; });
      rows.splice(last < 0 ? rows.length : last + 1, 0, { id, cells: key === NONE ? {} : { [g.id]: key } });
      return { ...d, rows };
    });
    if (titleCol) setEdit({ rid: id, draft: "", isNew: true });
  };
  const removeCard = (rid) => commit((d) => ({ ...d, rows: d.rows.filter((r) => r.id !== rid) }));
  const saveEdit = () => {
    const e = editRef.current;
    if (!e) return;
    editRef.current = null;
    setEdit(null);
    if (e.isNew && !e.draft.trim()) { removeCard(e.rid); return; } // « + » puis rien écrit : pas de carte vide
    commit((d) => ({
      ...d,
      rows: d.rows.map((r) => {
        if (r.id !== e.rid) return r;
        const cells = { ...r.cells };
        if (e.draft) cells[titleCol.id] = e.draft; else delete cells[titleCol.id];
        return { ...r, cells };
      }),
    }));
  };
  const canEditTitle = (r) => !locked && !!titleCol && !isFormula(r.cells[titleCol.id]);
  const startEdit = (r) => { if (canEditTitle(r)) setEdit({ rid: r.id, draft: r.cells[titleCol.id] || "", isNew: false }); };

  /* ---------- glisser ---------- */
  const target = (x, y) => {
    const box = wrap.current;
    if (!box) return null;
    const ls = [...box.querySelectorAll(".blane")];
    if (!ls.length) return null;
    let lane = ls.find((l) => { const r = l.getBoundingClientRect(); return x >= r.left && x <= r.right; });
    if (!lane) lane = ls.reduce((best, l) => {
      const r = l.getBoundingClientRect(), dd = Math.min(Math.abs(x - r.left), Math.abs(x - r.right));
      return !best || dd < best.dd ? { l, dd } : best;
    }, null).l;
    const cards = [...lane.querySelectorAll(".bcard:not(.ghost)")];
    const hit = cards.find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { key: lane.dataset.key, before: hit ? hit.dataset.rid : null };
  };
  const dragMove = (x, y) => {
    const box = wrap.current;
    if (box) { // bord de la zone : on fait défiler les colonnes, puis la page
      const r = box.getBoundingClientRect();
      if (x < r.left + 36) box.scrollLeft -= 16; else if (x > r.right - 36) box.scrollLeft += 16;
    }
    if (y < 70) window.scrollBy(0, -14); else if (y > window.innerHeight - 50) window.scrollBy(0, 14);
    setDrag((d) => (d ? { ...d, x, y, to: target(x, y) } : d));
  };
  const dragEnd = (ok) => {
    const d = dragRef.current;
    setDrag(null);
    if (!ok || !d || !d.to) return;
    const lane = lanes.find((l) => l.key === d.to.key);
    if (lane) { // lâchée à sa place : rien n'est écrit (pas d'étape d'annulation pour rien)
      const i = lane.rows.findIndex((r) => r.id === d.rid);
      const next = i >= 0 ? (lane.rows[i + 1] ? lane.rows[i + 1].id : null) : undefined;
      if (i >= 0 && (d.to.before === d.rid || d.to.before === next)) return;
    }
    moveCard(d.rid, d.to.key, d.to.before);
  };
  const startDrag = (st) => {
    const r = st.el.getBoundingClientRect();
    st.active = true;
    setMenu(null);
    setDrag({ rid: st.rid, x: st.x, y: st.y, dx: st.x0 - r.left, dy: st.y0 - r.top, w: r.width, to: target(st.x, st.y) });
  };
  const cardDown = (e, r) => {
    if (locked || e.button > 0 || edit) return;
    if (e.target.closest("button, textarea")) return;
    const st = { rid: r.id, el: e.currentTarget, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
      touch: e.pointerType !== "mouse", active: false, timer: null };
    press.current = st;
    if (st.touch) st.timer = setTimeout(() => {
      if (press.current !== st) return;
      startDrag(st);
      if (navigator.vibrate) navigator.vibrate(8);
    }, 350);
    const move = (ev) => {
      st.x = ev.clientX; st.y = ev.clientY;
      const far = Math.hypot(ev.clientX - st.x0, ev.clientY - st.y0);
      if (st.active) { dragMove(ev.clientX, ev.clientY); return; }
      if (st.touch) { if (far > 8) stop(false); return; } // le doigt fait défiler : pas de glisser
      if (far > 5) startDrag(st);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    const stop = (ok) => {
      clearTimeout(st.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (press.current === st) press.current = null;
      if (st.active) { dragEnd(ok); return; }
      if (!ok) return;
      const moved = Math.hypot(st.x - st.x0, st.y - st.y0) > 8;
      if (moved) return;
      if (st.touch) { const b = st.el.getBoundingClientRect(); setMenu({ rid: r.id, at: { x: b.left + 12, y: b.bottom + 4, top: b.top } }); }
      else startEdit(r);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  /* au doigt, une fois la carte saisie, la page ne doit plus défiler sous elle */
  useEffect(() => {
    const hold = (ev) => { if (press.current && press.current.active) ev.preventDefault(); };
    document.addEventListener("touchmove", hold, { passive: false });
    return () => document.removeEventListener("touchmove", hold);
  }, []);
  useEffect(() => {
    if (!drag) return undefined;
    const k = (e) => { if (e.key === "Escape") { press.current = null; setDrag(null); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [!!drag]);

  /* ---------- affichage ---------- */
  const chipBg = (color) => { return themedColor(color === undefined ? "#333333" : TAG_BG[color % TAG_BG.length]); };
  const fieldCols = g ? doc.cols.filter((c) => c.id !== g.id && (!titleCol || c.id !== titleCol.id)) : [];
  const cardBody = (r) => {
    const shownTitle = titleCol ? cellShown(titleCol, r.cells[titleCol.id], results.get(r.id + ":" + titleCol.id)) : "";
    return (
      <>
        <div className={"btitle" + (shownTitle ? "" : " empty")}>{shownTitle || "Sans titre"}</div>
        {fieldCols.map((c) => {
          const raw = r.cells[c.id] || "";
          const v = cellShown(c, raw, results.get(r.id + ":" + c.id));
          if (!v) return null;
          if (c.type === "select" && !isFormula(raw)) {
            const o = (c.options || []).find((x) => x.label === raw);
            return <div className="bfield" key={c.id}><span className="bchip" style={{ background: chipBg(o ? o.color : undefined) }}>{v}</span></div>;
          }
          return (
            <div className="bfield" key={c.id} title={c.name}>
              {c.name && <span className="bfname">{c.name}</span>}
              <span className="bfval">{c.type === "check" ? "✓" : v}</span>
            </div>
          );
        })}
      </>
    );
  };

  if (!g) {
    return (
      <div className="bview">
        <style>{boardSheet()}</style>
        <div className="bnone">
          Le kanban range les lignes selon une colonne « Étiquette », et ce tableau n'en a plus.
          {!locked && (
            <button className="bcreate" onClick={() => commit(toBoard)}><Plus size={14} /> Créer la colonne « Statut »</button>
          )}
        </div>
      </div>
    );
  }

  const selCols = doc.cols.filter((c) => c.type === "select");
  const dragged = drag && doc.rows.find((r) => r.id === drag.rid);
  const menuRow = menu && doc.rows.find((r) => r.id === menu.rid);
  return (
    <div className={"bview" + (drag ? " dragging" : "")}>
      <style>{tableSheet()}</style>
      <style>{boardSheet()}</style>
      {selCols.length > 1 && (
        <label className="bgroup">
          Colonnes selon
          <select value={g.id} disabled={locked} onChange={(e) => { const v = e.target.value; commit((d) => ({ ...d, boardCol: v })); }}>
            {selCols.map((c) => <option key={c.id} value={c.id}>{c.name || "Sans nom"}</option>)}
          </select>
        </label>
      )}
      <div className="bwrap" ref={wrap}>
        {lanes.map((l) => (
          <div className="blane" key={l.key} data-key={l.key}>
            <div className="bhead">
              <span className={"bchip" + (l.key === NONE ? " none" : "")} style={{ background: l.key === NONE ? undefined : chipBg(l.color) }}>{l.label}</span>
              <span className="bcount">{l.rows.length}</span>
            </div>
            <div className="bcards">
              {l.rows.map((r) => (
                <React.Fragment key={r.id}>
                  {drag && drag.to && drag.to.key === l.key && drag.to.before === r.id && <div className="bdrop" />}
                  {edit && edit.rid === r.id ? (
                    <div className="bcard editing" data-rid={r.id}>
                      <textarea
                        autoFocus
                        rows={1}
                        value={edit.draft}
                        placeholder="Titre de la carte"
                        ref={(el) => { if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }}
                        onChange={(e) => setEdit({ ...edit, draft: e.target.value })}
                        onBlur={saveEdit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveEdit(); }
                          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const wasNew = edit.isNew; editRef.current = null; setEdit(null); if (wasNew) removeCard(r.id); }
                        }}
                      />
                    </div>
                  ) : (
                    <div
                      className={"bcard" + (drag && drag.rid === r.id ? " ghost" : "") + (locked ? " ro" : "")}
                      data-rid={r.id}
                      tabIndex={0}
                      onPointerDown={(e) => cardDown(e, r)}
                      onContextMenu={(e) => { if (touch || (press.current && press.current.active)) e.preventDefault(); }}
                      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); startEdit(r); } }}
                    >
                      {cardBody(r)}
                      {!locked && (
                        <button className="bmore" aria-label="Options de la carte" title="Options"
                          onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ rid: r.id, at: { x: b.left, y: b.bottom + 4, top: b.top } }); }}>
                          <MoreHorizontal size={15} />
                        </button>
                      )}
                    </div>
                  )}
                </React.Fragment>
              ))}
              {drag && drag.to && drag.to.key === l.key && !drag.to.before && <div className="bdrop" />}
            </div>
            {!locked && !qn && (
              <button className="badd" onClick={() => addCard(l.key)}><Plus size={14} /> Nouvelle carte</button>
            )}
          </div>
        ))}
      </div>
      {qn && lanes.every((l) => !l.rows.length) && <div className="empty">Aucun résultat pour « {query.trim()} »</div>}

      {drag && dragged && (
        <div className="bcard floating" style={{ width: drag.w, left: drag.x - drag.dx, top: drag.y - drag.dy }}>
          {cardBody(dragged)}
        </div>
      )}

      {menu && menuRow && (
        <Pop at={menu.at} onClose={() => setMenu(null)}>
          {canEditTitle(menuRow) && <Item Icon={Pencil} label="Modifier le titre" onClick={() => { setMenu(null); startEdit(menuRow); }} />}
          <div className="tlabel">Déplacer vers</div>
          {[...(laneOf(menuRow) === NONE || lanes.some((l) => l.key === NONE) ? [{ key: NONE, label: noneLabel }] : []), ...opts.map((o) => ({ key: o.label, label: o.label }))]
            .map((l) => (
              <Item key={l.key} Icon={ArrowRight} label={l.label} on={laneOf(menuRow) === l.key}
                disabled={laneOf(menuRow) === l.key}
                onClick={() => { setMenu(null); moveCard(menuRow.id, l.key, null); }} />
            ))}
          <div className="tsep" />
          <Item Icon={Trash2} label="Supprimer la carte" danger onClick={() => { setMenu(null); removeCard(menuRow.id); }} />
        </Pop>
      )}
    </div>
  );
}

const boardCss = `
.bview { position: relative; }
.bview.dragging, .bview.dragging * { cursor: grabbing !important; user-select: none; }
.bgroup { display: inline-flex; align-items: center; gap: 8px; margin: 0 0 10px; color: #8f8f8f; font-size: var(--fs-s); }
.bgroup select {
  background: #262626; color: #dcddde; border: 1px solid #333333; border-radius: var(--r);
  font: inherit; font-size: var(--fs-s); padding: 5px 8px;
}
/* les colonnes défilent de côté dans leur cadre ; trois colonnes tiennent pile dans la page */
.bwrap { display: flex; gap: 12px; align-items: flex-start; overflow-x: auto; padding-bottom: 10px; }
.blane {
  flex: 0 0 232px; min-width: 0; display: flex; flex-direction: column;
  background: #1a1a1a; border-radius: var(--r-lg); padding: 8px;
}
.bhead { display: flex; align-items: center; gap: 8px; padding: 2px 4px 8px; }
.bview .bchip {
  display: inline-flex; align-items: center; max-width: 100%; padding: 2px 9px; border-radius: 999px;
  color: #ececec; font-size: var(--fs-s); line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.bview .bchip.none { background: transparent; color: #8f8f8f; padding-left: 2px; }
.bcount { color: #767676; font-size: var(--fs-s); font-variant-numeric: tabular-nums; }
.bcards { display: flex; flex-direction: column; gap: 6px; min-height: 8px; }
.bcard {
  position: relative; background: #262626; border: 1px solid #303030; border-radius: var(--r);
  padding: 9px 30px 9px 11px; cursor: grab; outline: none;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  transition: border-color .12s, background .12s;
}
.bcard:hover { background: #2a2a2a; border-color: #3a3a3a; }
.bcard:focus-visible { border-color: var(--accent-mid); }
.bcard.ro { cursor: default; }
.bcard.ghost { opacity: .3; }
.bcard.floating {
  position: fixed; z-index: 70; pointer-events: none; transform: rotate(1.5deg);
  box-shadow: 0 14px 34px rgba(0, 0, 0, .5); border-color: var(--accent-mid);
}
.bcard.editing { padding: 6px 8px; cursor: text; border-color: var(--accent-mid); }
.bcard.editing textarea {
  display: block; width: 100%; box-sizing: border-box; resize: none; overflow: hidden;
  background: transparent; border: none; outline: none; color: #e6e6e6; font: inherit; font-size: var(--fs-m);
  line-height: 1.45; padding: 3px 3px;
}
.btitle { color: #e2e2e2; font-size: var(--fs-m); line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
.btitle.empty { color: #6f6f6f; }
.bfield { display: flex; align-items: baseline; gap: 6px; margin-top: 5px; font-size: var(--fs-s); min-width: 0; }
.bfname { flex: 0 0 auto; color: #767676; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bfval { min-width: 0; color: #b9b9b9; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bmore {
  position: absolute; top: 5px; right: 4px; display: flex; background: none; border: none; cursor: pointer;
  color: #8f8f8f; padding: 4px; border-radius: var(--r); opacity: 0; transition: opacity .12s, background .12s;
}
.bcard:hover .bmore, .bmore:focus-visible { opacity: 1; }
.bmore:hover { background: #353535; color: var(--accent); }
.bdrop { height: 2px; margin: -4px 2px -4px; background: #5f93c4; border-radius: 1px; }
.badd {
  display: flex; align-items: center; gap: 6px; margin-top: 6px; padding: 7px 6px;
  background: none; border: none; border-radius: var(--r); cursor: pointer;
  color: #7c7c7c; font: inherit; font-size: var(--fs-s); text-align: left;
}
.badd:hover { background: #242424; color: var(--accent); }
.bnone { color: #8f8f8f; font-size: var(--fs-m); line-height: 1.6; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.bcreate {
  display: flex; align-items: center; gap: 6px; background: #262626; border: 1px solid #333333; border-radius: var(--r);
  color: var(--accent); font: inherit; font-size: var(--fs-s); padding: 8px 12px; cursor: pointer;
}
/* au doigt : toucher une carte ouvre son menu, le ⋯ ne sert à rien ; tout fait au moins 40 px */
@media (hover: none) {
  .bmore { display: none; }
  .bcard { padding-right: 11px; cursor: default; }
  .badd { min-height: 42px; font-size: var(--fs-m); }
  .bcard.editing textarea, .bgroup select { font-size: 16px; }
  .bgroup select { min-height: 40px; }
}
@media (max-width: 540px) {
  .blane { flex-basis: min(260px, 78vw); }
}
`;
const boardSheet = () => themed(boardCss);
