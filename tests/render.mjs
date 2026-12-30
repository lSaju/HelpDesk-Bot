// Runs Brisi's answers in Node, as text: a minimal document (only what the chat needs to build a bubble) and an api that
// calls the server code directly. Used by tests/run.mjs to check what is WRITTEN in an answer, not only what was decided.
/** A minimal DOM node: enough for el(), figureAnswer() and textContent. */
export function miniDocument(extra = {}) {
  const node = tag => {
    const n = { tag, kids: [], attrs: {}, style: {}, dataset: {}, text: '', className: '' };
    n.appendChild = c => { n.kids.push(c); return c; };
    n.append = (...cs) => cs.forEach(c => n.kids.push(typeof c === 'string' ? { tag: '#text', kids: [], text: c } : c));
    n.setAttribute = (k, v) => { n.attrs[k] = v; }; n.getAttribute = k => n.attrs[k]; n.addEventListener = () => {};
    Object.defineProperty(n, 'textContent', { get: () => textOf(n), set: v => { n.kids = []; n.text = String(v); } });
    Object.defineProperty(n, 'innerHTML', { get: () => textOf(n), set: v => { n.kids = []; n.text = String(v).replace(/<[^>]+>/g, ''); } });
    return n;
  };
  return Object.assign({ readyState: 'loading', addEventListener: () => {}, querySelector: () => null, createElement: node, createTextNode: t => ({ tag: '#text', kids: [], text: String(t) }) }, extra);
}
export function textOf(n) { return n == null ? '' : typeof n === 'string' ? n : (n.text || '') + n.kids.map(textOf).filter(Boolean).join(n.tag === 'tr' ? ' ' : n.tag === '#text' ? '' : ' '); }

/** Asks a question like the chat does and returns { d, ctx, text }: the decision, the context for the next question, the words of the answer. */
export async function askText(W, callServer, q, ctx) {
  const d = W.Brisi.decide(q, ctx), A = W.Brisi.api; let text = '';
  if (d.type === 'figure' || d.type === 'future') {
    let err = null;
    const api = Object.assign({}, A, { wait: () => {}, feedback: () => {}, oops: e => { err = e; }, run: (fn, p) => { try { return Promise.resolve(JSON.parse(JSON.stringify(callServer(fn, p)))); } catch (e) { return Promise.reject(e); } },
      bot: parts => { text += [].concat(parts).map(textOf).join(' '); } });
    W.BrisiAdapter.execute(d, q, api);
    for (let i = 0; i < 200 && !text && !err; i++) await new Promise(r => setImmediate(r));
    if (err) throw err;
  } else text = d.type === 'kb' ? 'CARD ' + d.e.id : d.type === 'talk' ? 'TALK ' + d.key : d.text || d.type.toUpperCase();
  // The chat keeps the conversation's figure after small talk and general help cards
  const next = d.ctx !== undefined && d.type !== 'talk' && d.type !== 'caps' && !(d.type === 'kb' && !d.ctx) ? d.ctx : ctx;
  return { d, ctx: next, text: text.replace(/\s+/g, ' ').trim() };
}
