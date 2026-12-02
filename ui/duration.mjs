/** "1:30" | "1,5" | "1.5" | "90m" | "2h" | "1h 30m" -> Sekunden (0 = ungültig) */
export function parseDuration(input) {
  const s = String(input || '').trim().toLowerCase().replace(',', '.');
  let m;
  if ((m = s.match(/^(\d{1,2}):(\d{1,2})$/))) return (Number(m[1]) * 60 + Number(m[2])) * 60;
  if ((m = s.match(/^(\d+)\s*m(in)?$/))) return Number(m[1]) * 60;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*h$/))) return Math.round(Number(m[1]) * 3600);
  if ((m = s.match(/^(\d+)\s*h\s*(\d+)\s*m(in)?$/))) return (Number(m[1]) * 60 + Number(m[2])) * 60;
  if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) return Math.round(Number(m[1]) * 3600);
  return 0;
}
