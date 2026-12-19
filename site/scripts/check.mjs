import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const pages = readdirSync('.').filter(file => file.endsWith('.html'));
const issues = [];
const marketingPages = ['index.html', 'processo.html', 'solucoes.html', 'segmentos.html', 'diagnostico.html', 'contato.html', 'sites.html', 'cases.html'];
for (const file of pages) {
  const source = readFileSync(file, 'utf8');
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  if (ids.length !== new Set(ids).size) issues.push(`${file}: duplicate IDs`);
  if ((source.match(/<h1\b/g) || []).length !== 1) issues.push(`${file}: expected one h1`);
  if (source.includes('cdn.tailwindcss.com')) issues.push(`${file}: runtime CSS compiler present`);
  for (const match of source.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    const url = match[1];
    if (/^(https?:|mailto:|tel:|data:)/.test(url)) continue;
    const [target, hash] = url.split('#');
    const targetFile = target || file;
    if (!existsSync(targetFile)) { issues.push(`${file}: missing ${targetFile}`); continue; }
    if (hash && targetFile.endsWith('.html') && !readFileSync(targetFile,'utf8').includes(`id="${hash}"`)) issues.push(`${file}: missing anchor ${url}`);
  }
  for (const match of source.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(match[1]); } catch { issues.push(`${file}: invalid structured metadata`); }
  }

  if (marketingPages.includes(file)) {
    const header = source.match(/<header[\s\S]*?<\/header>/)?.[0] || '';
    const mobile = source.match(/<div id="mobile-menu"[\s\S]*?<\/div>/)?.[0] || '';
    // Desde 02/10/2026 "sites" volta ao menu: a Shift divulga sites e a oferta precisa estar visível.
    for (const required of ['processo.html', 'solucoes.html', 'segmentos.html', 'sites.html', 'cases.html', 'diagnostico.html', 'contato.html']) {
      if (!header.includes(`href="${required}"`) || !mobile.includes(`href="${required}"`)) {
        issues.push(`${file}: primary navigation missing ${required}`);
      }
    }
  }
}


const publishedText = [
  ...pages.map(file => [file, readFileSync(file, 'utf8')]),
  ['assets/site.js', readFileSync('assets/site.js', 'utf8')],
  ['assets/cinema.js', readFileSync('assets/cinema.js', 'utf8')],
  ['llms.txt', readFileSync('llms.txt', 'utf8')],
  ['llms-full.txt', readFileSync('llms-full.txt', 'utf8')]
];
const forbidden = [/log pose/i, /tesouro/i, /mar aberto/i, /tripula[cç][aã]o/i, /ganhar o mundo/i, /feito em mar aberto/i];
for (const [file, source] of publishedText) {
  for (const phrase of forbidden) {
    if (phrase.test(source)) issues.push(`${file}: forbidden legacy metaphor ${phrase}`);
  }
}

if (!existsSync('segmentos.html')) issues.push('segmentos.html: missing route');
if (!readFileSync('sitemap.xml', 'utf8').includes('/segmentos.html')) issues.push('sitemap.xml: missing segmentos.html');

const home = readFileSync('index.html', 'utf8');
const homeMeta = {
  "title": "<title>Agentes de IA para WhatsApp | SHIFT</title>",
  "description": "A SHIFT conecta o WhatsApp ao CRM, à agenda e aos sistemas da sua empresa. Agentes de IA atendem clientes e chamam sua equipe quando necessário.",
  "socialTitle": "Agentes de IA para WhatsApp | SHIFT"
};
if (!home.includes(homeMeta.title)) issues.push('index.html: required title is missing');
if ((home.match(new RegExp(homeMeta.description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length < 3) issues.push('index.html: description must match meta, OG and Twitter');
if ((home.match(new RegExp(homeMeta.socialTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length < 2) issues.push('index.html: social title must match OG and Twitter');
for (const marker of ['Tech Provider da Meta','API oficial do WhatsApp Business','Exemplo ilustrativo', ...['impulse','shift-crm','guilda','tero','beto-galina','tailine','smart-control'].map(id => 'cases.html#' + id),'https://wa.me/5554984184808']) {
  if (!home.includes(marker)) issues.push('index.html: missing ' + marker);
}
if (/\[X horas|\[Y horas|\[segmento\]/.test(home)) issues.push('index.html: unpublished case placeholders');

const diagnostic = readFileSync('diagnostico.html', 'utf8');
for (const key of ['segmento', 'area', 'tempo', 'controle', 'ia', 'equipe', 'prazo']) {
  if (!diagnostic.includes(`data-q="${key}"`)) issues.push(`diagnostico.html: missing question key ${key}`);
}
const crmEndpoint = diagnostic.match(/(?:const|var) CRM_ENDPOINT\s*=\s*['"]([^'"]*)['"]/)?.[1];
if (!['', 'https://crm.shiftsys.com.br/api/leads'].includes(crmEndpoint)) issues.push('diagnostico.html: unexpected CRM_ENDPOINT');
if (!diagnostic.includes('type="checkbox"') || /type="checkbox"[^>]*\bchecked\b/.test(diagnostic)) issues.push('diagnostico.html: consent checkbox missing or checked by default');
if (!diagnostic.includes("setAttribute('data-q', 'dor')") || !diagnostic.includes('id="pain-options"')) issues.push('diagnostico.html: missing adaptive question');
if (!diagnostic.includes('não economia garantida') || !diagnostic.includes('4 semanas')) issues.push('diagnostico.html: time estimate must disclose its basis');

const privacy = readFileSync('privacidade.html', 'utf8');
if (!/consentimento/i.test(privacy) || !/exclus[aã]o/i.test(privacy)) issues.push('privacidade.html: consent or deletion disclosure missing');
for (const file of pages) {
  const source = readFileSync(file, 'utf8');
  if (!source.includes('assets/brand-linho.css')) issues.push(file + ': missing current brand theme');
  if (/shift systems(?! ltda\.)|shift_systemss|(?:6|seis) perguntas/i.test(source)) issues.push(file + ': outdated public brand or quiz copy');
  if (!source.includes('assets/brand/shift-logo-linho.png')) issues.push(file + ': missing approved Shift identity');
  if (source.includes('assets/brand-logo.js') || source.includes('shift-logo-navy-site.svg')) issues.push(file + ': legacy logo still active');
}
if (issues.length) { console.error(issues.join('\n')); process.exitCode = 1; }
else console.log(`PASS: ${pages.length} routes, local links, anchors, assets, headings and structured metadata.`);
