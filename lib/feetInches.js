// Reads one architectural dimension and returns it in inches (a number), or null if it can't be read.
// Accepts: 12'-6 1/2"  12' 6"  12'6  12ft 6in  8'  150"  150  6 1/2  6-1/2  3/4"  12.5'  -2'  (a leading minus subtracts).
export function parseFtIn(input) {
  let s = String(input ?? '').trim();
  if (!s) return null;
  let sign = 1;
  if (/^[-−–]/.test(s)) { sign = -1; s = s.replace(/^[-−–]\s*/, ''); }
  s = s.replace(/[′’‘`]/g, "'").replace(/[″“”]/g, '"').replace(/''/g, '"')
    .replace(/\s*(feet|foot|ft)\.?/gi, "'").replace(/\s*(inches|inch|in)\.?/gi, '"')
    .replace(/\s+/g, ' ').trim();
  let feet = 0;
  const fm = s.match(/^(\d+(?:\.\d+)?|\.\d+)\s*'/);
  if (fm) { feet = Number(fm[1]); s = s.slice(fm[0].length).replace(/^[\s-]+/, ''); }
  s = s.replace(/"\s*$/, '').trim();
  let inches = 0;
  if (s) {
    const m = s.match(/^(\d+(?:\.\d+)?|\.\d+)?(?:[\s-]*(\d+)\/(\d+))?$/);
    if (!m || (!m[1] && !m[2])) return null;
    if (m[3] !== undefined && Number(m[3]) === 0) return null;
    inches = (m[1] ? Number(m[1]) : 0) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
  } else if (!fm) return null;
  const total = sign * (feet * 12 + inches);
  return Number.isFinite(total) ? total : null;
}

// 150.5 → '150 1/2"', to the nearest 1/16".
export function fmtInches(n) {
  if (n == null || !Number.isFinite(n)) return '';
  const neg = n < 0; let x = Math.round(Math.abs(n) * 16);
  const whole = Math.floor(x / 16); let num = x % 16; let den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  return `${neg ? '-' : ''}${whole}${num ? ` ${num}/${den}` : ''}"`;
}

// Whole inches for proposals: nearest inch, halves round up.
export const wholeInches = (n) => (n == null ? null : Math.sign(n) * Math.floor(Math.abs(n) + 0.5));
