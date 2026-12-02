// À lancer après `npm run build` chaque fois qu'un script inline d'index.html change : recopier l'empreinte affichée dans script-src (vercel.json).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');

// Types exécutables par le navigateur ; les blocs de données (ex. application/ld+json) ne sont pas soumis à script-src.
const TYPES_EXECUTABLES = new Set(['', 'text/javascript', 'application/javascript', 'module']);

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
let total = 0;

for (const [, attributs, contenu] of scripts) {
  if (/\bsrc\s*=/i.test(attributs)) continue;
  const type = (attributs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? '').toLowerCase();
  if (!TYPES_EXECUTABLES.has(type)) continue;
  total += 1;
  const empreinte = createHash('sha256').update(contenu, 'utf8').digest('base64');
  console.log(`'sha256-${empreinte}'  (${contenu.length} caractères, début : ${JSON.stringify(contenu.trim().slice(0, 40))})`);
}

if (total === 0) console.log('Aucun script inline exécutable dans dist/index.html.');
