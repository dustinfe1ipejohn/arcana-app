// The proposal's content model, shared by the Proposal Generator (in the browser) and the client page (on the server).
// No database here: it only turns a proposal's data into what the proposal says.

export const COLORS = { item: '#1D4F8C', material: '#1E5E34', finish: '#874110' };

export const ITEM_KINDS = ['Cabinet', 'Shelving', 'Railing', 'Table', 'Wall panel', 'Door', 'Base / plinth', 'Vanity', 'Sculpture / art piece', 'Other'];

export const FINISHES = {
  'Stainless steel': ['Stainless mill finish', 'Stainless #4 linear grain', 'Stainless DA 220', 'Stainless mirror polished'],
  Aluminum: ['Aluminum polished', 'Aluminum mirror polished', 'Aluminum satin #4', 'Clear anodized'],
  Steel: ['Raw steel', 'Blackened steel', 'Powder coat', 'Clear coat over raw steel'],
  'Brass / bronze': ['Oil-rubbed bronze', 'Satin brass', 'Polished brass'],
  Wood: ['High-gloss lacquer', 'Satin conversion varnish', 'Oil finish', 'Paint grade (paint by others)'],
};

export const MATERIALS = {
  Wood: {
    Plywood: ['Oak veneer plywood', 'Walnut veneer plywood', 'Cherry veneer plywood', 'Maple veneer plywood', 'Baltic birch'],
    MDF: ['Raw MDF', 'Melamine MDF', 'Moisture-resistant MDF'],
    'Solid wood': ['White oak', 'Walnut', 'Maple', 'Cherry'],
  },
  Metal: {
    Steel: ['Mild steel', 'Stainless steel', 'Perforated steel'],
    Aluminum: ['Aluminum plate', 'Aluminum extrusion', 'Aluminum sheet'],
    Brass: ['Brass sheet', 'Brass bar', 'Brass tube'],
    Copper: ['Copper sheet', 'Copper bar', 'Copper tube'],
  },
  Glass: ['Clear glass', 'Frosted glass', 'Mirror'],
  Stone: ['Marble', 'Quartz', 'Terrazzo'],
  'Bought parts': ['McMaster-Carr', 'Grand Brass', 'Other vendor'],
};

export const treeFor = (cat) => (cat === 'finish' ? FINISHES : cat === 'item' ? ITEM_KINDS : MATERIALS);

// Per-item checkboxes under each item's details. Each ticked one adds a line to that item on the proposal.
// Add new ones here: { key, label, line } (line is what the proposal says), or pick: true for a finish dropdown.
export const ITEM_CHECKS = [
  { key: 'template', label: 'Site measurements / template required', line: 'Site Measurements / Template Required' },
  { key: 'install', label: 'Installation included', line: 'Installation Included', not: 'fni' },
  { key: 'fni', label: 'Furnished, not installed', line: 'Furnished, Not Installed', not: 'install' },
  { key: 'asDrawn', label: 'As Drawn', inTitle: true },
];
// Length × width × height. A plain number is read as inches.
const inch = (v) => { const t = String(v ?? '').trim(); return /^\d+(?:[.\s-]\d+(?:\/\d+)?)?(?:\/\d+)?$/.test(t) || /^\d*\.?\d+$/.test(t) ? `${t}"` : t; };
// Dimensions as they read in the item title: [16.5"L x 16.5"W x 52.88"H]
export function dimsTag(it) {
  const f = it.flags || {};
  if (!f.dims) return '';
  const parts = [['L', f.dimL], ['W', f.dimW], ['H', f.dimH]].filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => `${inch(v)}${k}`);
  return parts.length ? `[${parts.join(' x ')}]` : '';
}
// The item's title on the proposal: name, then ", as Drawn" if ticked, then the dimensions in brackets.
export function itemTitle(it, fallback = '') {
  const name = titleCase(String(it.title || it.kind || '').trim()) || fallback;
  const f = it.flags || {};
  return [name + (f.asDrawn ? ', as Drawn' : ''), dimsTag(it)].filter(Boolean).join(' ');
}
export function dimsLine(it) {
  const f = it.flags || {};
  if (!f.dims) return '';
  const parts = [['L', f.dimL], ['W', f.dimW], ['H', f.dimH]].filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => `${inch(v)} ${k}`);
  return parts.length ? `Dimensions: ${parts.join(' × ')}` : '';
}
// Finish: one of the standard finishes, or a custom spec typed in.
export const CUSTOM_FINISH = '__custom';
export function finishLine(it) {
  const f = it.flags || {};
  if (!f.finish) return '';
  const name = f.finishName === CUSTOM_FINISH ? String(f.finishCustom || '').trim() : f.finishName;
  return name ? `Finish: ${name}` : '';
}
export function itemCheckLines(it) {
  const f = it.flags || {};
  const out = [];
  for (const c of ITEM_CHECKS) {
    if (!f[c.key] || c.inTitle) continue;
    out.push(c.line);
  }
  return out;
}

// Job questions. Each option: [label, kind, proposal text, client sign-off it adds, extra exclusion].
// kind: inc = listed under Included, exc = listed under Exclusions, tax = the tax line, '' / tag = nothing on the proposal.
export const CHECKS = [
  { sec: 'sector', key: 'sector', label: 'Sector', opts: [['Residential', 'tag'], ['Commercial', 'tag'], ['Institutional', 'tag'], ['Retail', 'tag']] },
  { sec: 'work', key: 'work', label: 'Job type', opts: [['Arch. Metalwork', 'tag'], ['Millwork', 'tag'], ['Furniture', 'tag'], ['Lighting', 'tag'], ['Art Fab', 'tag'], ['Parts Production', 'tag'], ['Repair', 'tag'], ['Shopwork Only', 'tag']] },
  { sec: 'design', sub: 'Site measure', key: 'measure', label: 'Site measure', optional: true, opts: [['Template needed', 'inc', 'Site template by ARCANA.'], ['ARCANA measures', 'inc', 'Site measure by ARCANA.'], ['Client provided dims', 'exc', 'Built to client-provided dimensions.']] },
  { sec: 'design', sub: 'Shop dwgs', key: 'drawings', label: 'Shop drawings', optional: true, opts: [['By ARCANA', 'inc', 'Shop drawings by ARCANA.', 'Drawing approval'], ['Client Provided', 'exc', 'Design drawings by others; ARCANA builds to them as issued.']] },
  { sec: 'fab', sub: 'Processes', key: 'processes', label: 'Processes', multi: true, internal: true, optional: true, opts: [['Prefinishing'], ['Lasercutting'], ['Waterjetting'], ['Tube Laser'], ['CNC Routing'], ['Shearing'], ['Brakeforming'], ['Powdercoating'], ['Anodizing']] },
  { sec: 'fab', sub: 'Vendor sourcing', key: 'vendors', label: 'Vendor sourcing', multi: true, internal: true, optional: true, opts: [['Amazon'], ['McMaster'], ['Grand Brass'], ['Atlantic Plywood'], ['AMP Metals'], ['Yarde Metals'], ['Rapid Steel'], ['SendCutSend'], ['Custom Stainless'], ['Apex Metals'], ['Meer Precision']] },
  { sec: 'fab', sub: 'Finish', key: 'finish', label: 'Finish', optional: true, opts: [['Standard Finish', 'fin'], ['Custom Finish', 'fin']] },
  { sec: 'fab', sub: 'Finish', key: 'samples', label: 'Samples', opts: [['Samples Needed', 'inc', 'Finish samples for client approval.', 'Sample approval'], ['Samples Not Needed', '']] },
  { sec: 'fab', sub: 'Finish', key: 'mockup', label: 'Mockup', optional: true, opts: [['In shop Mockup', 'inc', 'Mockup in the shop for client review.', 'Mockup approval']] },
  { sec: 'exit', sub: 'Leaves the shop by', key: 'exit', label: 'Leaves the shop by', opts: [['Client Pickup', 'exc', 'Delivery and installation; client picks up at the shop.'], ['Delivery', 'inc', 'Delivery to site.', '', 'Installation (by others).'], ['Installation', 'inc', 'Delivery and installation by ARCANA.'], ['Crated Shipment', 'inc', 'Crating and freight shipment, billed at cost.', '', 'Installation (by others).']] },
  { sec: 'exit', key: 'zone', parent: 'exit', label: 'Site location', show: (k) => k.exit === 'Delivery' || k.exit === 'Installation', opts: [['Brooklyn / Queens', ''], ['Manhattan', 'inc', 'Manhattan delivery and parking.'], ['Outside NYC', 'inc', 'Travel outside NYC.']] },
  { sec: 'exit', key: 'access', parent: 'exit', label: 'Site access', show: (k) => k.exit === 'Delivery' || k.exit === 'Installation', opts: [['Ground floor', 'inc', 'Ground-floor access.'], ['Elevator', 'inc', 'Freight elevator access.'], ['Stairs only', 'inc', 'Stair carry.']] },
  { sec: 'exit', key: 'coi', parent: 'exit', label: 'Insurance (COI)', show: (k) => k.exit === 'Installation', opts: [['Required', 'inc', 'Certificate of insurance for the building.'], ['Not needed', '']] },
  { sec: 'exit', key: 'weld', parent: 'exit', label: 'On-site welding', show: (k) => k.exit === 'Installation', opts: [['Yes', 'inc', 'On-site welding.'], ['No', '']] },
];

// Older drafts saved a few answers under earlier wording.
const RENAMED = {
  work: { 'Architectural metal': 'Arch. Metalwork', 'Millwork / furniture': 'Millwork', 'Art fabrication': 'Art Fab', 'CNC cutting': 'Parts Production', Prototype: 'Parts Production', 'Shopwork only': 'Shopwork Only' },
  measure: { 'Client dimensions': 'Client provided dims', 'Not needed': '' },
  drawings: { 'ARCANA draws': 'By ARCANA', 'Client provides': 'Client Provided', 'Client provided': 'Client Provided', 'Not needed': '' },
  samples: { 'Finish samples': 'Samples Needed', 'Not needed': 'Samples Not Needed' },
  mockup: { 'In-shop mockup': 'In shop Mockup', 'Not needed': '' },
  exit: { 'Client pickup': 'Client Pickup', 'Crated shipment': 'Crated Shipment' },
};
export function normalizeChecks(k = {}) {
  const out = { ...k };
  if (out.samples === 'Standard finish') { out.finish = out.finish || 'Standard Finish'; out.samples = ''; }
  for (const [key, map] of Object.entries(RENAMED)) if (out[key] in map) out[key] = map[out[key]];
  delete out.store; delete out.render; delete out.hardware;
  return out;
}

export const SECTIONS = [
  ['sector', 'Sector'],
  ['work', 'Job type'],
  ['design', 'Design phase'],
  ['fab', 'Fabrication phase'],
  ['exit', 'Exit phase'],
];

// What each client sign-off means, for the "How we review together" section.
export const REVIEWS = {
  'Design approval': ['Renderings', 'Renderings of the work, shared on your review page. Your written approval is required before shop drawings begin.'],
  'Sample approval': ['Finish samples', 'A control sample set showing the specified material, finish and sheen. You approve or reject each sample before final pieces are made. One round of resampling is included; additional rounds are billed at $150/hr plus materials.'],
  'Mockup approval': ['Mockup', 'A mockup in our shop for you to see in person before fabrication.'],
  'Drawing approval': ['Shop drawings', 'A complete set of fabrication drawings for your review, with markups and comments on each sheet. One round of revisions is included; additional revisions are billed at $150/hr. Written approval is required before fabrication begins.'],
};

export const STANDARD_EXCLUSIONS = [
  'Electrical, wiring, or lighting by others.',
  'Permits and inspections by others.',
  'Design changes after approval may affect pricing and schedule.',
  'Material pricing subject to market fluctuation; this proposal is valid for 30 days.',
];

export const NYC_TAX = 0.08875;

export function defaultData(lead) {
  return {
    title: lead.project_name || 'Proposal',
    preparedFor: lead.company ? `${lead.name}, ${lead.company}` : lead.name || '',
    address: lead.address || '',
    items: [],
    nextId: 1,
    checks: { sector: '', work: '', drawings: '', render: '', samples: '', mockup: '', measure: '', exit: '', store: '', zone: '', access: '', coi: '', weld: '', hardware: '' },
    hw: [],
    hwNext: 1,
    exclusions: STANDARD_EXCLUSIONS.slice(),
    depositPct: 60,
    timeline: '6 to 8 weeks',
    deadline: lead.needed_by ? new Date(lead.needed_by).toISOString().slice(0, 10) : '',
    useDeadline: !!lead.needed_by, // on: the proposal promises this date instead of the "X weeks from signing" window
    // Exempt only once a tax certificate has been read and accepted (see checkCert), never by default.
    taxExempt: false,
    billTo: '',
    message: '',
    depositLink: '',
  };
}

// Deadline vs the timeline: the latest day the proposal can be signed and the deposit paid and still make the date
// on the long end of the timeline (4 to 6 weeks → 6). today/deadline are YYYY-MM-DD.
export const timelineWeeks = (t) => { const m = String(t || '').match(/(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*\+?\s*weeks?/i); return m ? Number(m[2] || m[1]) : null; };
export function deadlinePlan(deadline, timeline, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(deadline || ''))) return null;
  const w = timelineWeeks(timeline);
  if (!w) return { deadline, weeks: null };
  const add = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const startBy = add(deadline, -w * 7);
  const ifToday = add(today, w * 7);
  const lateDays = ifToday > deadline ? Math.round((new Date(ifToday + 'T12:00:00Z') - new Date(deadline + 'T12:00:00Z')) / 86400000) : 0;
  return { deadline, weeks: w, startBy, ifToday, lateDays, daysLeft: Math.round((new Date(startBy + 'T12:00:00Z') - new Date(today + 'T12:00:00Z')) / 86400000) };
}
// Is the deadline on? (Older drafts had showDeadline instead.)
export const deadlineOn = (d) => !!(d && /^\d{4}-\d{2}-\d{2}$/.test(String(d.deadline || '')) && (d.useDeadline ?? (d.showDeadline !== false)));
export const fmtDate = (ymd, o = { weekday: 'short', month: 'short', day: 'numeric' }) => (ymd ? new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', ...o }) : '');

const num = (v) => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
export const money = (n) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const leaf = (p) => p.path[p.path.length - 1];
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// Turns the data into everything the proposal shows, plus what's still missing before it can go out.
// Title Case for item names and detail lines: every word capitalized except short joining words
// (a, and, of, with…) after the first. Words already holding capitals or digits are left as typed
// (CNC, MDF, ST-120, 48" W, 1-½"), and hyphenated words capitalize each part (Hand-Rubbed).
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into', 'nor', 'of', 'on', 'onto', 'or', 'per', 'the', 'to', 'up', 'via', 'vs', 'with', 'x']);
export function titleCase(text) {
  let first = true;
  return String(text || '').replace(/[^\s]+/g, (w) => {
    const isFirst = first; first = false;
    if (/[A-Z]/.test(w) || /\d/.test(w)) return w;
    const bare = w.replace(/^[^a-z]+|[^a-z]+$/gi, '').toLowerCase();
    if (!isFirst && SMALL.has(bare)) return w.toLowerCase();
    return w.split('-').map((part) => part.replace(/[a-z]/i, (c) => c.toUpperCase())).join('-');
  });
}
const titleLines = (t) => String(t || '').split('\n').map(titleCase).join('\n');
export { titleLines };

// How many: a plain number multiplies the unit price ("3" → 3×); "lot", "1 set" or blank count as one.
export const qtyN = (q) => { const t = String(q ?? '').trim(); return /^\d+(?:\.\d+)?$/.test(t) && Number(t) > 0 ? Number(t) : 1; };

export function derive(d) {
  const included = [], excluded = [], missing = [];
  const gates = ['Signed + deposit'];
  const k = normalizeChecks(d.checks || {});

  // Each item: a title, qty, price, and free-text detail lines (one bullet each).
  // Older drafts may also carry picked materials/finishes (parts), size and notes; those still show.
  const lines = (d.items || []).map((it, n) => {
    const name = titleCase(String(it.title || it.kind || '').trim());
    const label = name || `Item ${n + 1}`;
    if (!name) missing.push(`Title for item ${n + 1}`);
    if (!num(it.price)) missing.push(`Price for ${label}`);
    const bullets = [];
    (it.parts || []).forEach((p) => { bullets.push(cap(leaf(p)) + (p.cat === 'finish' ? ' finish' : '')); if (p.note) bullets.push(p.note); });
    if (it.note) bullets.push(it.note);
    // Under the title, in this order: finish, the ticked item lines, then each line of Additional notes.
    if (finishLine(it)) bullets.push(titleCase(finishLine(it)));
    itemCheckLines(it).forEach((x) => bullets.push(titleCase(x)));
    String(it.bullets || '').split('\n').forEach((x) => { const t = x.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/, '').trim(); if (t) bullets.push(titleCase(t)); });
    if ((it.flags || {}).finish && !finishLine(it)) missing.push(`Finish for ${label}`);
    const qty = String(it.qty ?? '').trim();
    return {
      id: it.id, area: (it.area || '').trim(), title: name ? itemTitle(it) : label, size: it.size || '',
      qty: !qty ? '1@' : /^\d+$/.test(qty) ? `${qty}@` : qty, unit: num(it.price), price: Math.round(num(it.price) * qtyN(qty) * 100) / 100, bullets,
    };
  });

  CHECKS.forEach((c) => {
    if (c.show && !c.show(k)) return;
    if (c.internal) return; // shop-only: outsourced processes and vendors never show on the proposal
    if (c.key === 'finish') {
      if (k.finish === 'Standard Finish') { if (!k.stdFinish) missing.push('Choose the standard finish'); else included.push(`ARCANA standard finish: ${k.stdFinish}.`); }
      if (k.finish === 'Custom Finish') { const t = String(k.customFinish || '').trim(); if (!t) missing.push('Describe the custom finish'); else included.push(`Custom finish: ${t}.`); }
      return;
    }
    const o = c.opts.find((x) => x[0] === k[c.key]);
    if (!o) { if (!c.optional) missing.push('Decide: ' + c.label.toLowerCase()); return; }
    if (o[1] === 'inc') included.push(o[2]);
    if (o[1] === 'exc') excluded.push(o[2]);
    if (o[4]) excluded.push(o[4]);
    if (o[3]) gates.push(o[3]);
  });

  (d.exclusions || []).forEach((x) => { if (String(x).trim()) excluded.push(String(x).trim()); });
  gates.push('Final payment');

  // Shop drawings by ARCANA: a flat-fee line at the top of the scope.
  if (k.drawings === 'By ARCANA') {
    const fee = num(d.drawingFee);
    if (!fee) missing.push('Flat fee for shop drawings');
    const bl = String(d.drawingNote || '').split('\n').map((x) => x.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/, '').trim()).filter(Boolean).map(titleCase);
    lines.unshift({ id: 'dwg', area: '', title: 'Shop Drawings', size: '', qty: '1@', unit: fee, price: fee, bullets: bl });
  }
  const subtotal = lines.reduce((s, l) => s + l.price, 0);
  const tax = d.taxExempt ? 0 : Math.round(subtotal * NYC_TAX * 100) / 100;
  const total = subtotal + tax;
  const dep = Math.min(100, Math.max(0, num(d.depositPct) || 0));
  const depAmt = Math.round(total * dep) / 100;
  const payments = [
    { key: 'A', label: `Invoice A · Deposit ${dep}%`, pct: dep, amount: depAmt, due: 'Due on signing. Paying it starts the job and the schedule.' },
    { key: 'B', label: `Invoice B · Balance ${100 - dep}%`, pct: 100 - dep, amount: Math.round((total - depAmt) * 100) / 100, due: 'Due within 10 days of substantial completion.' },
  ];
  const taxLine = d.taxExempt ? `Tax exempt. ${d.cert?.type || 'Exemption certificate'} on file.` : `NYC sales tax ${(NYC_TAX * 100).toFixed(3)}% included in the total.`;

  const exitLabel = { 'Client Pickup': 'Pickup', Delivery: 'Delivery', Installation: 'Delivery and install', 'Crated Shipment': 'Shipment' }[k.exit] || 'Pickup · delivery · install';
  const milestones = [
    { label: 'Proposal signed', who: 'c', sub: 'Day 0', pay: payments[0] },
    ...gates.filter((g) => REVIEWS[g]).map((g) => ({ label: g, who: 'c', sub: 'Your review' })),
    { label: 'Fabrication begins', who: 'a', sub: 'In our shop' },
    { label: exitLabel, who: 'a', sub: d.timeline ? `Around ${d.timeline}` : '' },
    { label: 'Final payment', who: 'c', sub: 'Within 10 days', pay: payments[1] },
  ];

  if (!lines.length) missing.unshift('At least one item');
  if (!String(d.preparedBy || '').trim()) missing.unshift('Prepared by (Dustin or Jack)');
  return { lines, included, excluded, gates, taxLine, missing, subtotal, tax, total, payments, milestones, reviews: gates.filter((g) => REVIEWS[g]).map((g) => REVIEWS[g]) };
}

// What an approval covers: everything the client will read (not the email note or the deposit link).
// Approval is valid only while this stays the same, so any change after approval needs approving again.
const INTERNAL_KEYS = new Set(['processes', 'vendors']);
export function approvalKey(d) {
  const t = (v) => String(v ?? '').trim();
  return JSON.stringify({
    title: t(d.title), preparedFor: t(d.preparedFor), address: d.showAddress === false ? '' : t(d.address), preparedBy: t(d.preparedBy),
    items: (d.items || []).map((it) => [t(it.title), t(it.qty), t(it.price), t(it.bullets), t(it.area), t(it.size), t(it.note), JSON.stringify(it.parts || []), JSON.stringify(itemCheckLines(it)), itemTitle(it), finishLine(it)]),
    checks: Object.entries(d.checks || {}).filter(([key, v]) => v && !INTERNAL_KEYS.has(key)).sort(([a], [b]) => a.localeCompare(b)),
    hw: (d.hw || []).map((h) => [t(h.label), t(h.url), t(h.qty)]),
    exclusions: (d.exclusions || []).map(t).filter(Boolean),
    // Tax exemption isn't part of the approval: it only turns on through a certificate a partner accepts.
    depositPct: Number(d.depositPct) || 0, timeline: t(d.timeline), billTo: billToOf(d),
    drawingFee: (d.checks || {}).drawings === 'By ARCANA' ? t(d.drawingFee) : '', drawingNote: (d.checks || {}).drawings === 'By ARCANA' ? t(d.drawingNote) : '',
  });
}

// ---------- Tax certificates ----------
// NY: the certificate must come from the purchaser, i.e. whoever is billed. ST-120 = resale (needs the
// purchaser's Certificate of Authority number); ST-124 = capital improvement (property owner, installed work);
// ST-119.1 = exempt organization. Claude reads the form; these checks decide; a person accepts.
export const CERT_TYPES = { 'ST-120': 'Resale certificate', 'ST-124': 'Certificate of capital improvement', 'ST-119.1': 'Exempt organization certificate' };
export const billToOf = (d) => String(d.billTo || d.preparedFor || '').trim();
const CORP = new Set(['inc', 'incorporated', 'llc', 'l', 'c', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'pc', 'pllc', 'llp', 'lp', 'the', 'and', 'of', 'dba']);
export const nameTokens = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
  .replace(/['\u2019]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !CORP.has(w));
// Same name if every word of the shorter one is in the longer one ("Sachs Lindores" vs "Sachs Lindores Architecture PLLC").
export function sameName(a, b) {
  const x = nameTokens(a); const y = nameTokens(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w) => long.includes(w));
}
// Problems with a certificate for this bill-to. block: true means it can't be accepted.
export function checkCert(c, billTo) {
  const out = [];
  if (!c) return [{ block: true, text: 'No certificate read yet.' }];
  if (!CERT_TYPES[c.type]) out.push({ block: true, text: `Not a form we can accept for exemption (read as "${c.type || 'unknown'}").` });
  if (!String(c.purchaser || '').trim()) out.push({ block: true, text: 'No purchaser name could be read.' });
  else if (!billTo) out.push({ block: true, text: 'Fill in Bill to first.' });
  else if (!sameName(c.purchaser, billTo)) out.push({ block: true, text: `Purchaser on the form is "${c.purchaser}" but this proposal bills "${billTo}". Bill the purchaser, or get a certificate from whoever is billed.` });
  if (c.type === 'ST-120' && !String(c.coa || '').trim()) out.push({ block: true, text: 'No Certificate of Authority number on the ST-120: it is not valid without one.' });
  if (c.signed === false) out.push({ block: true, text: 'The form is not signed.' });
  if (c.seller && !/arcana/i.test(c.seller)) out.push({ block: false, text: `Seller on the form is "${c.seller}", not Arcana.` });
  if (!c.date) out.push({ block: false, text: 'No date could be read on the form.' });
  if (c.type === 'ST-124') out.push({ block: false, text: 'ST-124 only covers installed, permanent work (railings, stairs), not freestanding pieces.' });
  return out;
}
