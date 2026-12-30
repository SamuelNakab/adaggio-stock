// ¿El local está cerrado ahora? Horario de apertura y cierre en hora de Argentina (puede cruzar la medianoche).
const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

export function localMinutes(d, tz = 'America/Argentina/Buenos_Aires') {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return Number(p.hour) * 60 + Number(p.minute);
}

export function isClosed(d, screen) {
  if (!screen?.off_enabled) return false;
  const open = toMin(screen.open_time);
  const close = toMin(screen.close_time);
  const now = localMinutes(d, screen.tz);
  if (open === close) return false;
  const isOpen = open < close ? now >= open && now < close : now >= open || now < close;
  return !isOpen;
}
