/* Drawing of a smart production line for the first page and the public page (<svg data-line>).
 * An illustration only: it shows no live data and nothing about how the platform is built.
 * One clock t (0..1 per cycle) drives the press, the inspection, the robot and the stack of parts. */
(function () {
  "use strict";
  const svg = document.querySelector("svg[data-line]");
  if (!svg) return;
  const CYCLE = 7000, PITCH = 180, PRESS = 150, CAM = 330, PICK = 510, BELT = 430, FLOOR = 540;
  const SHOULDER = [800, 402], L1 = 172, L2 = 172, TOOL = 46;
  const SLOTS = [[637, 520], [683, 520], [637, 496], [683, 496]];
  const raw = `<rect x="-20" y="-34" width="40" height="34"/>`, part = `<path d="M-22 0V-13H-13L-9-24H9L13-13H22V0z"/>`;
  const card = (x, inner) => `<g transform="translate(${x} 40)"><rect class="la-card" x="-70" width="140" height="84"/>${inner}</g>`;
  const ticks = [60, 240, 420, 850, 945], names = [$t("ขึ้นรูป"), $t("ตรวจคุณภาพ"), $t("จัดเรียง"), $t("ควบคุม")];

  svg.setAttribute("viewBox", "20 14 950 600");
  svg.innerHTML = `
    <g class="la-lead"><path d="M${PRESS} 124V196M${CAM} 124V262M660 124V492M800 124V360"/></g>
    ${card(PRESS, `<path class="la-grid" d="M-58 28H58M-58 48H58M-58 68H58"/><path class="la-trend" data-trend/>`)}
    ${card(CAM, `<path class="la-thin" d="M-34 24V14H-22M22 14H34V24M34 60V70H22M-22 70H-34V60"/><g class="la-part" transform="translate(0 56)">${part}</g><path class="la-ok" data-ok d="M44 40l6 7 11-14"/>`)}
    ${card(650, `<g data-count>${[0, 1, 2, 3].map((i) => `<rect class="la-cell" x="${-56 + i * 30}" y="24" width="22" height="36"/>`).join("")}</g>`)}
    ${card(800, `<path class="la-arc" d="M-40 64A40 40 0 0 1 40 64"/><path class="la-arc on" data-arc d="M-40 64A40 40 0 0 1 40 64" pathLength="100"/><g transform="translate(0 64)"><path class="la-needle" data-needle d="M0 0H-31"/></g><circle class="la-dot" cy="64" r="4"/>`)}

    <path class="la-floor" d="M40 ${FLOOR}H960"/>
    <g class="la-m"><path d="M72 ${FLOOR}V216H228V${FLOOR}H204V262H96V${FLOOR}z"/><rect x="62" y="196" width="176" height="34"/><rect x="132" y="230" width="36" height="46"/></g>
    <g data-ram><path class="la-rod" d="M142 250h16v84h-16z"/><path class="la-tool" d="M112 334h76v20H112z"/></g>
    <g class="la-m"><path d="M274 ${FLOOR}V250h14v${FLOOR - 250}zM274 250H350v12H274z"/><path d="M308 262h44v40h-44z"/><path d="M318 302h24v12h-24z"/></g>
    <path class="la-beam" data-beam d="M322 314 296 ${BELT}H364L338 314z"/>

    <g class="la-m"><path d="M92 ${BELT + 26}V${FLOOR}h12V${BELT + 26}M312 ${BELT + 26}V${FLOOR}h12V${BELT + 26}M528 ${BELT + 26}V${FLOOR}h12V${BELT + 26}"/><rect x="48" y="${BELT}" width="516" height="26" rx="13"/></g>
    <g data-rollers>${[61, 121, 181, 241, 301, 361, 421, 481, 551].map((x) => `<g transform="translate(${x} ${BELT + 13})"><circle class="la-roll" r="8"/><path class="la-thin" d="M-8 0H8"/></g>`).join("")}</g>
    <g class="la-m"><path d="M545 ${BELT - 30}h10v30h-10z"/></g><circle class="la-dot" data-eye cx="550" cy="${BELT - 22}" r="3.5"/>
    <clipPath id="la-clip"><path d="M48 300H980V600H48z"/></clipPath>
    <g clip-path="url(#la-clip)"><g data-raw class="la-part">${raw}</g><g data-p1 class="la-part">${part}</g><g data-p2 class="la-part">${part}</g></g>

    <g data-pallet><g data-stack>${SLOTS.map(([x, y]) => `<g class="la-part" transform="translate(${x} ${y})">${part}</g>`).join("")}</g><path class="la-m" d="M608 520H712V527H608zM612 527h12v13h-12zM654 527h12v13h-12zM696 527h12v13h-12z"/></g>

    <g class="la-m"><path d="M758 ${FLOOR}l10-18h64l10 18z"/><path d="M774 522l6-92h40l6 92z"/></g>
    <g data-held class="la-part">${part}</g>
    <g class="la-robot"><g data-l2><path d="M0-12H172a12 12 0 0 1 0 24H0A12 12 0 0 1 0-12z"/></g><g data-l1><path d="M0-19 172-14a14 14 0 0 1 0 28L0 19z"/></g><circle cx="${SHOULDER[0]}" cy="${SHOULDER[1]}" r="28"/></g>
    <circle class="la-joint" cx="${SHOULDER[0]}" cy="${SHOULDER[1]}" r="12"/><circle class="la-joint" data-elbow r="9"/>
    <g data-wrist><circle class="la-joint" r="9"/><path class="la-tool" d="M-7 9H7V20H24V26H-24V20H-7z"/></g>

    <g class="la-m"><rect x="866" y="238" width="78" height="302"/><rect x="876" y="256" width="58" height="46"/><path d="M866 334H944M934 400v26"/></g>
    <path class="la-trend" data-hmi/><g class="la-btn"><circle cx="886" cy="318" r="5"/><circle cx="905" cy="318" r="5"/><circle cx="924" cy="318" r="5"/></g>
    <path class="la-bolt" transform="translate(886 358) scale(2.4)" d="M9.25 1.75 3.75 9H7.5l-1 5.25L12.25 6.75H8.4z"/>
    <g class="la-m"><path d="M901 224h8v14h-8z"/><rect x="894" y="176" width="22" height="16"/><rect x="894" y="192" width="22" height="16"/></g><rect class="la-green" x="894" y="208" width="22" height="16"/>

    <g class="la-dim"><path d="M${ticks[0]} 574H${ticks[4]}"/>${ticks.map((x) => `<path d="M${x} 552V582M${x - 5} 579l10-10"/>`).join("")}
    ${names.map((n, i) => `<text x="${(ticks[i] + ticks[i + 1]) / 2}" y="602" text-anchor="middle">${n}</text>`).join("")}</g>`;

  const q = (n) => svg.querySelector(`[data-${n}]`), at = (n, x, y, r) => n.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})` + (r == null ? "" : ` rotate(${r.toFixed(2)})`));
  const el = Object.fromEntries(["ram", "beam", "ok", "trend", "count", "arc", "needle", "raw", "p1", "p2", "stack", "pallet", "held", "l1", "l2", "elbow", "wrist", "hmi", "rollers", "eye"].map((n) => [n, q(n)]));
  const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u)), span = (t, a, b) => ease((t - a) / (b - a));
  const load = (p) => { const u = ((p % 1) + 1) % 1; return Math.exp(-(((u - 0.5) / 0.055) ** 2)) + 0.12 * Math.sin(u * 25) * 0.3; };
  // wrist path: waiting above the belt, down, pick, over, place, back
  const path = (t, s) => {
    const P = [[0, PICK, 330], [0.34, PICK, 330], [0.42, PICK, BELT - 24 - TOOL + 20], [0.46, PICK, BELT - 24 - TOOL + 20], [0.56, PICK + 20, 300], [0.68, s[0], 330], [0.78, s[0], s[1] - 24 - TOOL + 20], [0.82, s[0], s[1] - 24 - TOOL + 20], [0.9, s[0], 320], [1, PICK, 330]];
    let i = 1; while (P[i][0] < t) i++;
    const a = P[i - 1], b = P[i], u = ease((t - a[0]) / (b[0] - a[0])); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  };

  function draw(c) {
    const n = Math.floor(c), t = c - n, k = n % 4, move = span(t, 0.02, 0.3), x = -PITCH * (1 - move);
    at(el.raw, PRESS + x, BELT); el.raw.style.opacity = span(t, 0.1, 0.18).toFixed(2); at(el.p1, CAM + x, BELT); at(el.p2, PICK + x, BELT);
    const down = span(t, 0.42, 0.5) - span(t, 0.54, 0.64); at(el.ram, 0, 52 * down);
    el.raw.innerHTML = t > 0.5 ? part : raw;
    const look = span(t, 0.36, 0.42) - span(t, 0.62, 0.68); el.beam.style.opacity = look.toFixed(2); el.ok.style.opacity = (t < 0.5 ? 1 - span(t, 0.1, 0.2) : span(t, 0.5, 0.56)).toFixed(2);
    el.eye.classList.toggle("on", t > 0.28 && t < 0.46);
    for (const r of el.rollers.children) r.lastElementChild.setAttribute("transform", `rotate(${(move * PITCH / 8 * 57.3).toFixed(1)})`);
    // robot: two links, elbow always above
    const s = SLOTS[k], [wx, wy] = path(t, s), dx = wx - SHOULDER[0], dy = wy - SHOULDER[1], d = Math.min(Math.hypot(dx, dy), L1 + L2 - 1), base = Math.atan2(dy, dx), a = base + Math.acos((d * d + L1 * L1 - L2 * L2) / (2 * d * L1));
    const ex = SHOULDER[0] + L1 * Math.cos(a), ey = SHOULDER[1] + L1 * Math.sin(a), b = Math.atan2(wy - ey, wx - ex), deg = 180 / Math.PI;
    at(el.l1, SHOULDER[0], SHOULDER[1], a * deg); at(el.l2, ex, ey, b * deg); at(el.elbow, ex, ey); at(el.wrist, wx, wy);
    const held = t >= 0.44 && t < 0.8; el.held.style.display = held ? "" : "none"; el.p2.style.display = t < 0.44 ? "" : "none"; at(el.held, wx, wy + 26 + 24);
    const made = k + (t >= 0.8 ? 1 : 0), leave = k === 3 ? span(t, 0.9, 1) : 0, come = k === 0 && n > 0 ? span(t, 0, 0.1) : 1;
    [...el.stack.children].forEach((g, i) => { g.style.display = i < made ? "" : "none"; }); [...el.count.children].forEach((g, i) => g.classList.toggle("on", i < made)); el.pallet.style.opacity = (Math.min(1 - leave, come)).toFixed(2);
    const g = Math.max(0, Math.min(1, (a * deg + 360 - 190) / 80)) * 100; el.arc.style.strokeDasharray = `${g.toFixed(1)} 100`; at(el.needle, 0, 0, g * 1.8);
    let p = ""; for (let i = 0; i <= 58; i++) p += `${i ? "L" : "M"}${-58 + i * 2} ${(66 - 44 * Math.max(0, load(c - (58 - i) / 58 * 1.7))).toFixed(1)}`; el.trend.setAttribute("d", p);
    p = ""; for (let i = 0; i <= 24; i++) p += `${i ? "L" : "M"}${881 + i * 2} ${(283 + 9 * Math.sin(i / 3.2 - c * 6.283) * Math.cos(i / 9)).toFixed(1)}`; el.hmi.setAttribute("d", p);
  }

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let seen = false, raf = 0, c = 2.6, last = 0;
  const step = (now) => { raf = 0; c += Math.min(now - last, 60) / CYCLE; last = now; draw(c); run(); };
  const run = () => { if (!raf && seen && !still.matches) raf = requestAnimationFrame(step); };
  draw(c);
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; if (!seen) { cancelAnimationFrame(raf); raf = 0; } else { last = performance.now(); run(); } }).observe(svg);
  still.addEventListener("change", run);
  window.LineArt = { draw };
})();
