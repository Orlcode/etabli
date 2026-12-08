// =====================================================================
//  expr.js — Calculer une formule comme « =epaisseur*2 + 1 »
// ---------------------------------------------------------------------
//  Sécurité : on n'utilise JAMAIS eval() (qui exécuterait n'importe quel
//  code tapé). On lit la formule caractère par caractère et on ne
//  reconnaît que : nombres (virgule ou point), + - * / ( ), et les noms
//  des cotes nommées. Tout le reste est refusé.
// =====================================================================

const NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
export const isValidName = (s) => NAME.test(s);

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if ('+-*/()'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    const num = /^(\d+([.,]\d*)?|[.,]\d+)/.exec(src.slice(i));
    if (num) { out.push({ t: 'num', v: parseFloat(num[0].replace(',', '.')) }); i += num[0].length; continue; }
    const name = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i));
    if (name) { out.push({ t: 'name', v: name[0] }); i += name[0].length; continue; }
    throw new Error(`Caractère non autorisé : « ${c} »`);
  }
  return out;
}

// Grammaire (du moins prioritaire au plus prioritaire) :
//   somme   = produit (('+'|'-') produit)*
//   produit = facteur (('*'|'/') facteur)*
//   facteur = nombre | nom | '(' somme ')' | '-' facteur
export function evaluate(src, vars) {
  const tokens = tokenize(String(src).replace(/^=/, ''));
  let k = 0;
  const peek = () => tokens[k];
  const take = () => tokens[k++];
  const factor = () => {
    const tk = take();
    if (!tk) throw new Error('Formule incomplète');
    if (tk.t === 'num') return tk.v;
    if (tk.t === 'name') {
      if (!Object.hasOwn(vars, tk.v)) throw new Error(`Cote inconnue : « ${tk.v} »`);
      return vars[tk.v];
    }
    if (tk.v === '-') return -factor();
    if (tk.v === '+') return factor();
    if (tk.v === '(') {
      const v = sum();
      if (take()?.v !== ')') throw new Error('Parenthèse non fermée');
      return v;
    }
    throw new Error(`« ${tk.v} » mal placé`);
  };
  const product = () => {
    let v = factor();
    while (peek() && (peek().v === '*' || peek().v === '/')) {
      const op = take().v, r = factor();
      if (op === '/' && r === 0) throw new Error('Division par zéro');
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const sum = () => {
    let v = product();
    while (peek() && (peek().v === '+' || peek().v === '-')) v = take().v === '+' ? v + product() : v - product();
    return v;
  };
  const v = sum();
  if (k < tokens.length) throw new Error(`« ${tokens[k].v} » en trop`);
  if (!Number.isFinite(v)) throw new Error('Résultat invalide');
  return Math.round(v * 1000) / 1000;
}

// Table des cotes nommées : { nom: valeur }
export const varTable = (project) => Object.fromEntries((project.vars || []).map((v) => [v.name, v.value]));

// Les noms de cotes écrits dans une formule. On découpe exactement comme
// le lecteur de formules (tokenize), pour ne pas confondre « ep » et « ep2 ».
const NAMES = /[\p{L}_][\p{L}\p{N}_]*/gu;

// La formule utilise-t-elle la cote « name » ?
export const usesName = (f, name) => (String(f).match(NAMES) || []).includes(name);

// Remplace le nom d'une cote dans une formule (quand on la renomme)
export const renameInFormula = (f, oldName, newName) => String(f).replace(NAMES, (m) => (m === oldName ? newName : m));

// Recalcule toutes les cotes qui ont une formule (obj.ex = { 'p.L': '=ep*2', 'pos.2': '…' })
// check(o, key, v) (facultatif) : vérifie une cote de dimension ; renvoie
// un message d'erreur si la valeur est impossible (ex. négative). Dans ce
// cas, la cote garde son ancienne valeur.
export function applyFormulas(project, check = null) {
  const vars = varTable(project);
  const errors = [];
  for (const o of project.objects) {
    if (!o.ex) continue;
    for (const [path, f] of Object.entries(o.ex)) {
      const [grp, key] = path.split('.');
      try {
        const v = evaluate(f, vars);
        const bad = grp === 'p' && check ? check(o, key, v) : null;
        if (bad) throw new Error(bad);
        if (grp === 'p') o.p[key] = v;
        else o[grp][+key] = v;
      } catch (e) {
        errors.push(`${o.name} : ${e.message}`);
      }
    }
  }
  return errors;
}
