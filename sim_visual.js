/* Live SVG visuals and direct on-diagram interactive controls for the device simulator (sim.js).
 * Renders into <g data-layer="sim"> on top of the wiring diagram in BOTH "picture" and "symbol" looks.
 *
 * Interactive elements carry data-sim-act="<kind>:<uid>[:<arg>]" (and data-sim-wheel="..." for rotary controls),
 * which builder.js delegates to Sim instead of dragging the part.
 *
 * Pure string builder (takes scene + engine snapshot -> SVG markup string).
 */
(() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const n = (x) => Math.round(x * 10) / 10;
  const bit = (v) => v === true || v === 1;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const num = (v, fb = 0) => { if (v === null || v === undefined || v === "") return fb; const x = Number(v); return Number.isFinite(x) ? x : fb; };

  const KEYPAD_KEYS = "123A456B789C*0#D";
  const PILOT_COL = { green: "#22c55e", red: "#ef4444", yellow: "#facc15", blue: "#3b82f6", white: "#f8fafc" };

  // ---------------- helpers ----------------
  function glowCircle(cx, cy, r, color, on, extra = "") {
    if (!on) return "";
    return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 1.45)}" fill="${color}" opacity=".26" class="sim-glow-halo" pointer-events="none"/>`
      + `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${color}" opacity=".85" pointer-events="none"${extra}/>`
      + `<circle cx="${n(cx - r * .25)}" cy="${n(cy - r * .25)}" r="${n(r * .32)}" fill="#fff" opacity=".7" pointer-events="none"/>`;
  }
  function soundWaves(cx, cy, r) {
    return `<g class="sim-waves" fill="none" stroke="#ff9500" stroke-width="6" stroke-linecap="round" pointer-events="none">`
      + `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 1.15)}" opacity=".75"/>`
      + `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 1.5)}" opacity=".45"/>`
      + `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 1.85)}" opacity=".2"/>`
      + `</g>`;
  }
  function rotorBlades(cx, cy, r, angle, color = "#38bdf8", blades = 4) {
    let s = `<g transform="rotate(${n(angle)} ${n(cx)} ${n(cy)})" pointer-events="none">`;
    for (let i = 0; i < blades; i++) {
      const a = (i * 360) / blades;
      s += `<path d="M${n(cx)} ${n(cy)} L${n(cx + r * .24)} ${n(cy - r * .88)} A${n(r * .32)} ${n(r * .32)} 0 0 1 ${n(cx - r * .24)} ${n(cy - r * .88)} Z" fill="${color}" opacity=".82" transform="rotate(${a} ${n(cx)} ${n(cy)})"/>`;
    }
    return s + `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * .22)}" fill="#e2e8f0" stroke="#334155" stroke-width="2"/></g>`;
  }
  function statusLed(x, y, r, color, on) {
    return (on ? `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * 2.1)}" fill="${color}" opacity=".32" pointer-events="none"/>` : "")
      + `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${on ? color : "#2b3238"}" stroke="#0f172a" stroke-width="1.8" pointer-events="none"/>`;
  }
  function hslToHex(h) {
    const a = ((h % 360) + 360) % 360;
    return `hsl(${Math.round(a)} 95% 56%)`;
  }

  // ---------------- energized wires overlay ----------------
  function drawWires(ctx) {
    const { scene, isPlc, snap, items } = ctx;
    const HS = window.HwScene;
    if (!scene?.wires?.length || !HS?.roundPath) return "";
    const byUid = new Map(items.map((x) => [x.uid, x]));
    const { values, itemState, plcState } = snap;
    const parts = [];
    const r = isPlc ? 14 : 9;

    for (const w of scene.wires) {
      if (!w.pts || w.pts.length < 2 || w.failed) continue;
      let cls = "";
      if (isPlc) {
        if (!plcState.powered) continue;
        if (w.kind === "feed" || w.kind === "jumper") {
          if (w.pot === "+24" && plcState.rail24) cls = "pwr";
          else if (w.pot === "L") cls = "pwr";
        } else if (w.kind === "dev") {
          const d = byUid.get(w.uid), st = itemState.get(w.uid);
          if (!d || st?.dead) continue;
          if (w.k === "p24" && plcState.rail24) cls = "pwr";
          else if (w.k === "x") {
            // Find matching tag for this pin
            const pins = ctx.plcRules?.pinsOf?.(d) || [];
            const pinDef = pins.find((q) => q.n === w.pin);
            const tIdx = pinDef?.tag ?? 0;
            const tk = d.tags?.[tIdx]?.key ?? d.tags?.[0]?.key;
            if (tk && bit(values[tk])) cls = "sig-in";
          } else if (w.k === "y") {
            const pins = ctx.plcRules?.pinsOf?.(d) || [];
            const pinDef = pins.find((q) => q.n === w.pin);
            const tIdx = pinDef?.tag ?? 0;
            const tk = d.tags?.[tIdx]?.key ?? d.tags?.[0]?.key;
            if (tk && bit(values[tk])) cls = "sig-out";
          } else if (w.k === "ai" || w.k === "ao" || w.k === "rtd+" || w.k === "tc+") {
            cls = "sig-ana";
          } else if (w.k === "eth" || w.k === "rs+" || w.k === "rs-") {
            cls = "sig-bus";
          }
        }
      } else {
        const p = byUid.get(w.uid), st = itemState.get(w.uid);
        if (!p || st?.dead) continue;
        if (w.type === "power" || w.type === "source") {
          cls = "pwr";
        } else if (w.type === "signal") {
          const def = window.HW_CATALOG?.parts?.[p.type];
          const multi = def?.multi;
          if (multi) {
            const entry = multi.find((m) => Object.values(m.pins || {}).includes(w.pin));
            const tk = entry && p.tags?.[entry.tag]?.key;
            if (tk) {
              const v = values[tk];
              if (typeof v === "boolean") { if (v) cls = entry.fw === "led" || entry.fw === "relay" ? "sig-out" : "sig-in"; }
              else if (num(v, 0) > 0) cls = "sig-ana";
            }
          } else if (st.active) {
            const isOut = snap.meta.get(p.tags?.[0]?.key)?.out || window.SimEngine?.BOARD_ACT_TYPES?.has(p.type);
            cls = isOut ? "sig-out" : "sig-in";
          } else if (p.tags?.some((t) => t.type !== "bool" && values[t.key] !== null && values[t.key] !== undefined)) {
            cls = "sig-ana";
          } else if (window.SimEngine?.BOARD_DISP_TYPES?.has(p.type)) {
            cls = "sig-bus";
          }
        }
      }
      if (!cls) continue;
      const d = HS.roundPath(w.pts, r);
      parts.push(`<path d="${d}" class="sim-wire ${cls}" pointer-events="none"/>`);
    }
    return parts.length ? `<g class="sim-wires">${parts.join("")}</g>` : "";
  }

  // ---------------- PLC front panel LEDs & RUN/STOP switch ----------------
  function drawPlcOverlay(ctx) {
    const { scene, snap, live, plcRules } = ctx;
    if (!scene?.geo || !plcRules) return "";
    const { plcState } = snap;
    const M = plcRules.model;
    const body = scene.body || { x: 0, y: 0, w: scene.geo.w, h: scene.geo.h };
    let s = "";

    // 1. Live terminal LED dot right next to every X and Y terminal on the PLC
    for (const pin of M.pins) {
      if (pin.kind !== "x" && pin.kind !== "y") continue;
      const pt = scene.terms?.get(pin.key);
      if (!pt) continue;
      const a = window.SimEngine.normAddr(pin.name);
      const isIn = pin.kind === "x";
      const on = isIn ? !!plcState.xState.get(a) : !!plcState.yState.get(a);
      const dy = pt.dir === "T" ? 30 : pt.dir === "B" ? -30 : 0;
      const dx = pt.dir === "L" ? 30 : pt.dir === "R" ? -30 : 0;
      const col = isIn ? "#22c55e" : "#f59e0b";
      s += statusLed(pt.x + dx, pt.y + dy, 9, col, on);
    }

    // 2. Interactive PLC CPU Status & RUN/STOP bar (placed cleanly below center label, clear of top/bottom terminals)
    const bw = Math.min(Math.max(540, body.w * 0.62), Math.max(420, body.w - 48));
    const bh = 104;
    const bx = body.x + (body.w - bw) / 2;
    const rawBy = body.y + body.h * (ctx.look === "symbol" ? 0.67 : 0.62) - bh / 2;
    const by = Math.min(body.y + body.h - bh - 72, Math.max(body.y + 72, rawBy));
    const pwrCol = plcState.powered ? "#22c55e" : "#475569";
    const runCol = plcState.run ? "#22c55e" : "#475569";
    const errCol = plcState.fault || !plcState.powered ? "#ef4444" : "#475569";
    const swW = 164;
    const swX = bx + bw - swW - 18;
    const swBg = !plcState.powered ? "#334155" : plcState.run ? "#15803d" : "#b91c1c";
    const swTxt = !plcState.powered ? "NO PWR" : plcState.run ? "▶ RUN" : "■ STOP";

    s += `<g class="sim-plc-hud">`
      + `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="14" fill="#0f172a" fill-opacity=".92" stroke="${plcState.fault ? "#ef4444" : plcState.run ? "#22c55e" : "#64748b"}" stroke-width="5"/>`
      + statusLed(bx + 36, by + 34, 11, pwrCol, plcState.powered) + `<text x="${n(bx + 56)}" y="${n(by + 42)}" font-size="23" font-weight="700" fill="#e2e8f0">PWR</text>`
      + statusLed(bx + 144, by + 34, 11, runCol, plcState.run) + `<text x="${n(bx + 164)}" y="${n(by + 42)}" font-size="23" font-weight="700" fill="#e2e8f0">RUN</text>`
      + statusLed(bx + 252, by + 34, 11, errCol, plcState.fault || !plcState.powered) + `<text x="${n(bx + 272)}" y="${n(by + 42)}" font-size="23" font-weight="700" fill="${plcState.fault ? "#fca5a5" : "#e2e8f0"}">ERR</text>`
      + `<text x="${n(bx + 28)}" y="${n(by + 82)}" font-size="21" fill="#cbd5e1">${esc(plcState.fault ? $t("ALARM / ตัดนิรภัย") : plcState.running ? $t("กำลังเดินเครื่อง") : plcState.run ? $t("พร้อมทำงาน") : !plcState.powered ? $t("ไม่มีไฟเลี้ยง") : $t("หยุด CPU"))}</text>`;

    if (!live) {
      s += `<g class="sim-ctl-hit" data-sim-act="plc-run" role="button" tabindex="0"><title>${esc($t("สลับสวิตช์ RUN / STOP ของ PLC"))}</title>`
        + `<rect x="${n(swX)}" y="${n(by + 20)}" width="${swW}" height="64" rx="10" fill="${swBg}" stroke="#f8fafc" stroke-width="3"/>`
        + `<text x="${n(swX + swW / 2)}" y="${n(by + 61)}" font-size="25" font-weight="700" text-anchor="middle" fill="#fff">${swTxt}</text></g>`;
    }
    s += `</g>`;
    return s;
  }

  // ---------------- ESP32 / MCU part visuals + interactive controls ----------------
  function drawBoardPart(p, it, st, ctx) {
    const { g, box } = it;
    const [bx, by, bw, bh] = box;
    const pic = ctx.look === "picture";
    const { values, meta } = ctx.snap;
    const live = ctx.live;
    const uid = p.uid;
    const type = p.type;
    const k0 = p.tags?.[0]?.key;
    const canCtl = !live && !st.dead;
    const cx = g.w / 2, cy = g.h / 2;
    let s = "";

    // Dead / miswired overlay
    if (st.dead) {
      if (window.SimEngine.BOARD_DISP_TYPES.has(type) && pic) {
        s += `<rect x="${n(bx + 10)}" y="${n(by + 10)}" width="${n(bw - 20)}" height="${n(bh - 20)}" rx="8" fill="#0f172a" fill-opacity=".65" pointer-events="none"/>`;
      }
      return s;
    }

    // ---- LEDs & Lamps ----
    if (type === "led") {
      const on = bit(values[k0]);
      const col = p.variant === "blue" ? "#4f9dff" : "#ff3b30";
      if (pic) {
        if (on) s += glowCircle(38, 42, 34, col, true);
        else s += `<circle cx="38" cy="42" r="28" fill="#0f172a" opacity=".48" pointer-events="none"/>`;
      } else if (on) {
        s += glowCircle(cx, cy, Math.min(g.w, g.h) * .35, col, true);
      }
      return s;
    }
    if (type === "led_builtin") {
      const on = bit(values[k0]);
      if (on) s += glowCircle(pic ? 74 : cx, pic ? 78 : cy, pic ? 42 : 34, "#4aa3ff", true);
      return s;
    }
    if (type === "rgb_led") {
      const rOn = bit(values[p.tags?.[0]?.key]), gOn = bit(values[p.tags?.[1]?.key]), bOn = bit(values[p.tags?.[2]?.key]);
      const any = rOn || gOn || bOn;
      const mix = `rgb(${rOn ? 255 : 20},${gOn ? 255 : 20},${bOn ? 255 : 20})`;
      const lx = pic ? 56 : cx, ly = pic ? 42 : cy - 4;
      if (any) s += glowCircle(lx, ly, pic ? 36 : 28, mix, true);
      else s += `<circle cx="${n(lx)}" cy="${n(ly)}" r="${pic ? 28 : 22}" fill="#1e293b" opacity=".45" pointer-events="none"/>`;
      if (canCtl) {
        const cols = ["#ef4444", "#22c55e", "#3b82f6"], labs = ["R", "G", "B"], onArr = [rOn, gOn, bOn];
        const yBtn = pic ? 92 : g.h - 14;
        cols.forEach((c, i) => {
          const xBtn = cx + (i - 1) * 32;
          s += `<g class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(labs[i])}</title>`
            + `<circle cx="${n(xBtn)}" cy="${n(yBtn)}" r="13" fill="${onArr[i] ? c : "#1e293b"}" stroke="${c}" stroke-width="2.5"/>`
            + `<text x="${n(xBtn)}" y="${n(yBtn + 4.5)}" font-size="13" font-weight="700" text-anchor="middle" fill="#fff">${labs[i]}</text></g>`;
        });
      }
      return s;
    }
    if (type === "traffic") {
      const cols = ["#ff3b30", "#ffc414", "#2fd158"], ys = pic ? [84, 232, 380] : [cy, cy, cy], xs = pic ? [105, 105, 105] : [cx - 32, cx, cx + 32];
      const rad = pic ? 58 : 13;
      cols.forEach((c, i) => {
        const on = bit(values[p.tags?.[i]?.key]);
        if (on) s += glowCircle(xs[i], ys[i], rad, c, true);
        else s += `<circle cx="${n(xs[i])}" cy="${n(ys[i])}" r="${n(rad)}" fill="#0f172a" opacity=".72" pointer-events="none"/>`;
        if (canCtl) {
          s += `<circle cx="${n(xs[i])}" cy="${n(ys[i])}" r="${n(rad + 8)}" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(p.tags?.[i]?.name || "")}</title></circle>`;
        }
      });
      return s;
    }
    if (type === "neopixel") {
      const on = bit(values[`__sim:${uid}:on`]);
      const hue = num(values[`__sim:${uid}:hue`], 210);
      const count = 8;
      if (pic) {
        for (let i = 0; i < count; i++) {
          const x = 40 + i * 66;
          const col = hslToHex(hue + i * 28);
          if (on) s += glowCircle(x, 44, 24, col, true);
          else s += `<circle cx="${x}" cy="44" r="21" fill="#1e293b" opacity=".82" pointer-events="none"/>`;
        }
      } else {
        for (let i = 0; i < 4; i++) {
          const x = cx - 42 + i * 28;
          const col = hslToHex(hue + i * 50);
          s += on ? glowCircle(x, cy, 10, col, true) : `<circle cx="${n(x)}" cy="${n(cy)}" r="9" fill="#1e293b" opacity=".6" pointer-events="none"/>`;
        }
      }
      if (canCtl) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="8" fill="transparent" class="sim-ctl-hit" data-sim-act="neopixel:${esc(uid)}" data-sim-wheel="neopixel:${esc(uid)}"><title>${esc($t("คลิกเพื่อเปิด/ปิด · หมุนลูกกลิ้งเปลี่ยนสี"))}</title></rect>`;
      }
      return s;
    }

    // ---- Relays, SSR, MOSFET, Buzzer ----
    if (type === "relay") {
      const on = bit(values[k0]);
      if (pic) {
        s += statusLed(42, 282, 9, "#22c55e", on);
        if (on) s += `<rect x="28" y="108" width="204" height="152" rx="6" fill="#fbbf24" fill-opacity=".22" stroke="#f59e0b" stroke-width="4" pointer-events="none"/>`
          + `<path d="M130 56 L78 56" stroke="#22c55e" stroke-width="8" stroke-linecap="round" pointer-events="none"/>`;
      } else {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="6" fill="${on ? "#f59e0b" : "none"}" fill-opacity=".18" stroke="${on ? "#f59e0b" : "none"}" stroke-width="3" pointer-events="none"/>`;
      }
      return s;
    }
    if (type === "relay2" || type === "relay4" || type === "relay8") {
      const count = type === "relay2" ? 2 : type === "relay4" ? 4 : 8;
      const pitch = count === 2 ? 166 : count === 4 ? 134 : 100;
      const rh = count === 2 ? 190 : count === 4 ? 168 : 136;
      for (let i = 0; i < count; i++) {
        const on = bit(values[p.tags?.[i]?.key]);
        if (pic) {
          const rx = 17 + i * pitch + 4, rw = pitch - 12;
          if (on) s += `<rect x="${rx}" y="84" width="${rw}" height="${rh}" rx="5" fill="#fbbf24" fill-opacity=".28" stroke="#f59e0b" stroke-width="4" pointer-events="none"/>`;
          s += statusLed(17 + i * pitch + pitch / 2, rh + 150, 9, "#ef4444", on);
          if (canCtl) {
            s += `<rect x="${rx}" y="84" width="${rw}" height="${rh + 90}" rx="5" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(p.tags?.[i]?.name || `K${i + 1}`)}</title></rect>`;
          }
        } else {
          const cw = (bw - 16) / count, rx = bx + 8 + i * cw;
          s += `<g class="${canCtl ? "sim-ctl-hit" : ""}"${canCtl ? ` data-sim-act="ch:${esc(uid)}:${i}"` : ""}><title>${esc(p.tags?.[i]?.name || `K${i + 1}`)}</title>`
            + `<rect x="${n(rx + 2)}" y="${n(by + bh - 34)}" width="${n(cw - 4)}" height="26" rx="4" fill="${on ? "#f59e0b" : "#1e293b"}" stroke="#f59e0b" stroke-width="1.8"/>`
            + `<text x="${n(rx + cw / 2)}" y="${n(by + bh - 16)}" font-size="13" font-weight="700" text-anchor="middle" fill="#fff">${i + 1}</text></g>`;
        }
      }
      return s;
    }
    if (type === "ssr" || type === "mosfet") {
      const on = bit(values[k0]);
      const lx = pic ? (type === "ssr" ? (p.variant === "g3mb" ? 46 : 140) : 42) : cx;
      const ly = pic ? (type === "ssr" ? (p.variant === "g3mb" ? 194 : 240) : (p.variant === "irf520" ? 206 : 116)) : cy;
      s += statusLed(lx, ly, pic ? 12 : 10, "#ef4444", on);
      if (on) s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="8" fill="#fbbf24" fill-opacity=".14" stroke="#f59e0b" stroke-width="3.5" pointer-events="none"/>`;
      return s;
    }
    if (type === "buzzer") {
      const on = bit(values[k0]);
      if (on) s += soundWaves(pic ? 75 : cx, pic ? 78 : cy, pic ? 52 : 28) + statusLed(pic ? 95 : cx + 22, pic ? 205 : cy - 18, 9, "#ef4444", true);
      return s;
    }

    // ---- Direct Interactive Controls: Potentiometer, Encoder, Joystick, Keypad ----
    if (type === "pot") {
      const pct = clamp(num(values[k0], 50), 0, 100);
      const deg = -135 + (pct / 100) * 270;
      const px = pic ? 95 : cx, py = pic ? 96 : cy, rad = pic ? 44 : 28;
      // Arc track + rotating pointer
      s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad + 14)}" fill="none" stroke="#94a3b8" stroke-width="4" stroke-dasharray="6 6" opacity=".55" pointer-events="none"/>`
        + `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad)}" fill="#1e293b" fill-opacity="${pic ? ".88" : ".92"}" stroke="#38bdf8" stroke-width="3.5" pointer-events="none"/>`
        + `<g transform="rotate(${n(deg)} ${n(px)} ${n(py)})" pointer-events="none">`
        + `<line x1="${n(px)}" y1="${n(py)}" x2="${n(px)}" y2="${n(py - rad + 6)}" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"/>`
        + `<circle cx="${n(px)}" cy="${n(py - rad + 10)}" r="5" fill="#f8fafc"/></g>`;
      if (canCtl) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad + 22)}" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="dial:${esc(uid)}" data-sim-wheel="dial:${esc(uid)}"><title>${esc($t("ลากซ้าย-ขวา หรือหมุนลูกกลิ้งเพื่อหมุนปุ่ม"))}</title></circle>`;
      }
      return s;
    }
    if (type === "encoder") {
      const steps = Math.round(num(values[k0], 0));
      const deg = (steps * 18) % 360;
      const px = pic ? 100 : cx, py = pic ? 86 : cy, rad = pic ? 48 : 30;
      s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad)}" fill="#0f172a" fill-opacity=".65" stroke="#38bdf8" stroke-width="3" pointer-events="none"/>`
        + `<g transform="rotate(${n(deg)} ${n(px)} ${n(py)})" pointer-events="none">`
        + `<rect x="${n(px - 4)}" y="${n(py - rad + 5)}" width="8" height="${n(rad * .5)}" rx="3" fill="#38bdf8"/></g>`;
      if (canCtl) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad + 18)}" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="enc:${esc(uid)}" data-sim-wheel="enc:${esc(uid)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งเพื่อหมุนเอนโค้ดเดอร์"))}</title></circle>`;
      }
      return s;
    }
    if (type === "joystick") {
      const jx = clamp(num(values[p.tags?.[0]?.key], 50), 0, 100);
      const jy = clamp(num(values[p.tags?.[1]?.key], 50), 0, 100);
      const sw = bit(values[p.tags?.[2]?.key]);
      const px = pic ? 140 : cx, py = pic ? 110 : cy, R = pic ? 72 : 34;
      const ox = ((jx - 50) / 50) * (R * .58), oy = ((50 - jy) / 50) * (R * .58);
      s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(R)}" fill="#0f172a" fill-opacity=".62" stroke="#38bdf8" stroke-width="3" pointer-events="none"/>`
        + `<line x1="${n(px - R * .75)}" y1="${n(py)}" x2="${n(px + R * .75)}" y2="${n(py)}" stroke="#475569" stroke-width="2" pointer-events="none"/>`
        + `<line x1="${n(px)}" y1="${n(py - R * .75)}" x2="${n(px)}" y2="${n(py + R * .75)}" stroke="#475569" stroke-width="2" pointer-events="none"/>`
        + `<circle cx="${n(px + ox)}" cy="${n(py + oy)}" r="${n(R * .42)}" fill="${sw ? "#22c55e" : "#38bdf8"}" stroke="#f8fafc" stroke-width="3" pointer-events="none"/>`;
      if (canCtl) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(R + 10)}" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="joy:${esc(uid)}:${n(px)}:${n(py)}:${n(R)}"><title>${esc($t("ลากจอยสติก 2 แกน (กด Shift ค้างเพื่อค้างตำแหน่ง) · คลิกเพื่อกดปุ่ม SW"))}</title></circle>`;
      }
      return s;
    }
    if (type === "keypad") {
      const curKey = Math.round(num(values[k0], 0));
      const flash = st.keyFlash || 0;
      const gridX = pic ? 24 : bx + 12, gridY = pic ? 34 : by + 10;
      const stepX = pic ? 80 : (bw - 24) / 4, stepY = pic ? 88 : (bh - 20) / 4;
      const kw = pic ? 68 : stepX - 4, kh = pic ? 72 : stepY - 4;
      for (let i = 0; i < 16; i++) {
        const x = gridX + (i % 4) * stepX, y = gridY + ((i / 4) | 0) * stepY;
        const idx = i + 1, active = flash === idx || curKey === idx;
        if (active) s += `<rect x="${n(x)}" y="${n(y)}" width="${n(kw)}" height="${n(kh)}" rx="8" fill="#22c55e" fill-opacity=".42" stroke="#22c55e" stroke-width="4" pointer-events="none"/>`;
        if (canCtl) {
          s += `<rect x="${n(x)}" y="${n(y)}" width="${n(kw)}" height="${n(kh)}" rx="8" fill="${pic ? "transparent" : "#0f172a"}" fill-opacity="${pic ? "0" : ".15"}" class="sim-ctl-hit" data-sim-act="key:${esc(uid)}:${idx}"><title>${esc($t`กดปุ่ม ${KEYPAD_KEYS[i]}`)}</title></rect>`;
          if (!pic) s += `<text x="${n(x + kw / 2)}" y="${n(y + kh * .68)}" font-size="${n(Math.min(kw, kh) * .55)}" font-weight="700" text-anchor="middle" fill="${active ? "#22c55e" : "var(--sy-ink,#1f2a37)"}" pointer-events="none">${KEYPAD_KEYS[i]}</text>`;
        }
      }
      return s;
    }

    // ---- Switches & Detectors ----
    if (type === "button" || type === "touch") {
      const on = bit(values[k0]);
      const px = pic ? (type === "button" ? 60 : cx) : cx, py = pic ? (type === "button" ? 60 : 88) : cy, rad = pic ? (type === "button" ? 34 : 52) : 24;
      if (on) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad)}" fill="#22c55e" fill-opacity=".45" stroke="#22c55e" stroke-width="5" pointer-events="none"/>`;
      }
      return s;
    }
    if (type === "estop") {
      const ok = bit(values[k0]); // NC: true=normal, false=PRESSED/LOCKED
      const px = pic ? 125 : cx, py = pic ? 125 : cy, rad = pic ? 92 : 28;
      if (!ok) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(rad)}" fill="#7f1d1d" fill-opacity=".65" stroke="#ef4444" stroke-width="8" pointer-events="none"/>`
          + `<text x="${n(px)}" y="${n(py + 10)}" font-size="${pic ? 30 : 15}" font-weight="800" text-anchor="middle" fill="#fff" pointer-events="none">LOCK</text>`;
      }
      return s;
    }
    if (type === "toggle") {
      const on = bit(values[k0]);
      if (pic) {
        s += `<g transform="rotate(${on ? 38 : -38} 65 60)" pointer-events="none">`
          + `<line x1="65" y1="60" x2="65" y2="2" stroke="${on ? "#22c55e" : "#94a3b8"}" stroke-width="14" stroke-linecap="round"/>`
          + `<circle cx="65" cy="2" r="14" fill="${on ? "#22c55e" : "#cbd5e1"}" stroke="#0f172a" stroke-width="2"/></g>`;
      } else if (on) {
        s += `<line x1="${n(cx - 24)}" y1="${n(cy)}" x2="${n(cx + 24)}" y2="${n(cy)}" stroke="#22c55e" stroke-width="6" stroke-linecap="round" pointer-events="none"/>`;
      }
      return s;
    }
    if (window.SimEngine.BOARD_IN_BOOL.has(type)) {
      const on = bit(values[k0]);
      if (on) {
        const col = type === "flame" ? "#f97316" : "#22c55e";
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="10" fill="${col}" fill-opacity=".16" stroke="${col}" stroke-width="4" pointer-events="none"/>`;
        if (type === "pir" || type === "radar") s += glowCircle(pic ? cx : cx, pic ? 114 : cy, pic ? 72 : 26, "#22c55e", true);
        if (type === "flame") s += glowCircle(pic ? cx : cx, pic ? -10 : cy, pic ? 34 : 20, "#f97316", true);
      }
      return s;
    }

    // ---- Motors & Actuators ----
    if (type === "servo") {
      const ang = clamp(st.kin?.angle ?? 90, 0, 180);
      const px = pic ? 88 : cx, py = pic ? 88 : cy, r = pic ? 64 : 30;
      const rot = ang - 90; // -90..+90 deg
      s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(r)}" fill="#0f172a" fill-opacity=".75" stroke="#38bdf8" stroke-width="3" pointer-events="none"/>`
        + `<g transform="rotate(${n(rot)} ${n(px)} ${n(py)})" pointer-events="none">`
        + `<rect x="${n(px - 10)}" y="${n(py - r - 10)}" width="20" height="${n(r + 20)}" rx="10" fill="#f8fafc" stroke="#1e293b" stroke-width="2.5"/>`
        + `<circle cx="${n(px)}" cy="${n(py - r + 4)}" r="4.5" fill="#f97316"/></g>`
        + `<circle cx="${n(px)}" cy="${n(py)}" r="10" fill="#38bdf8" pointer-events="none"/>`;
      if (canCtl) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(r + 16)}" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="servo:${esc(uid)}" data-sim-wheel="servo:${esc(uid)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งปรับมุมเซอร์โว 0–180°"))}</title></circle>`;
      }
      return s;
    }
    if (type === "l298n") {
      const sA = st.kin?.speedA || 0, sB = st.kin?.speedB || 0;
      const ax = pic ? 72 : cx - 32, bx2 = pic ? g.w - 72 : cx + 32, my = pic ? 260 : cy;
      const r = pic ? 44 : 18;
      s += `<circle cx="${n(ax)}" cy="${n(my)}" r="${n(r)}" fill="#0f172a" fill-opacity=".78" stroke="${Math.abs(sA) > 1 ? "#22c55e" : "#64748b"}" stroke-width="3" pointer-events="none"/>`
        + rotorBlades(ax, my, r * .82, st.kin?.rotorA || 0, sA < 0 ? "#f59e0b" : "#38bdf8", 4)
        + `<circle cx="${n(bx2)}" cy="${n(my)}" r="${n(r)}" fill="#0f172a" fill-opacity=".78" stroke="${Math.abs(sB) > 1 ? "#22c55e" : "#64748b"}" stroke-width="3" pointer-events="none"/>`
        + rotorBlades(bx2, my, r * .82, st.kin?.rotorB || 0, sB < 0 ? "#f59e0b" : "#38bdf8", 4);
      if (canCtl) {
        s += `<circle cx="${n(ax)}" cy="${n(my)}" r="${n(r + 8)}" fill="transparent" class="sim-ctl-hit" data-sim-act="motor:${esc(uid)}:speedA"><title>${esc($t("คลิกสลับเดินหน้า/หยุด/ถอยหลัง มอเตอร์ A"))}</title></circle>`
          + `<circle cx="${n(bx2)}" cy="${n(my)}" r="${n(r + 8)}" fill="transparent" class="sim-ctl-hit" data-sim-act="motor:${esc(uid)}:speedB"><title>${esc($t("คลิกสลับเดินหน้า/หยุด/ถอยหลัง มอเตอร์ B"))}</title></circle>`;
      }
      return s;
    }
    if (type === "stepper" || type === "a4988") {
      const run = bit(values[`__sim:${uid}:run`]);
      const px = pic ? (type === "stepper" ? g.w / 2 : cx) : cx;
      const py = pic ? (type === "stepper" ? -198 : 100) : cy;
      const r = pic ? (type === "stepper" ? 76 : 42) : 24;
      s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(r)}" fill="#0f172a" fill-opacity=".72" stroke="${run ? "#22c55e" : "#64748b"}" stroke-width="3" pointer-events="none"/>`
        + rotorBlades(px, py, r * .82, st.kin?.rotor || 0, run ? "#22c55e" : "#94a3b8", 4);
      if (pic && type === "stepper") {
        const ph = Math.abs(Math.floor((st.kin?.rotor || 0) / 22.5)) % 4;
        for (let i = 0; i < 4; i++) s += statusLed(g.w - 62, 96 + i * 34, 10, "#ef4444", run && i === ph);
      }
      if (canCtl) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(r + 12)}" fill="transparent" class="sim-ctl-hit" data-sim-act="step:${esc(uid)}"><title>${esc($t("คลิกเปิด/หยุดสเต็ปเปอร์"))}</title></circle>`;
      }
      return s;
    }
    if (type === "flow" || type === "pms") {
      const px = pic ? (type === "flow" ? g.w / 2 : 112) : cx, py = pic ? (type === "flow" ? 132 : 116) : cy, r = pic ? 58 : 22;
      if (st.active) s += rotorBlades(px, py, r, st.kin?.rotor || 0, "#38bdf8", 5);
      return s;
    }

    // ---- Live Displays (replaces fake hardcoded screen art with real live readings!) ----
    if (window.SimEngine.BOARD_DISP_TYPES.has(type)) {
      const lines = st.displayLines || [];
      if (pic) {
        if (type === "oled") {
          s += `<rect x="26" y="48" width="${g.w - 52}" height="122" rx="3" fill="#030712" pointer-events="none"/>`
            + lines.slice(0, 4).map((ln, i) => `<text x="36" y="${74 + i * 27}" font-size="20" font-weight="600" fill="#7dd3fc" pointer-events="none">${esc(ln.slice(0, 16))}</text>`).join("");
        } else if (type === "lcd1602" || type === "lcd2004") {
          const rows = type === "lcd1602" ? 2 : 4;
          const x = 38, y = 31, w = g.w - 76, h = g.h - 110;
          s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#1d4ed8" pointer-events="none"/>`
            + lines.slice(0, rows).map((ln, i) => `<text x="${x + 16}" y="${y + (i + .76) * (h / rows)}" font-size="${rows === 2 ? 32 : 28}" font-weight="700" fill="#eff6ff" pointer-events="none">${esc(ln.slice(0, rows === 2 ? 16 : 20))}</text>`).join("");
        } else if (type === "tft") {
          s += `<rect x="28" y="78" width="${g.w - 56}" height="296" fill="#0c1526" pointer-events="none"/>`
            + lines.slice(0, 4).map((ln, i) => `<text x="42" y="${124 + i * 58}" font-size="22" font-weight="600" fill="#38bdf8" pointer-events="none">${esc(ln.slice(0, 15))}</text>`).join("");
        } else if (type === "epaper") {
          s += `<rect x="32" y="24" width="${g.w - 64}" height="156" fill="#eef0ea" pointer-events="none"/>`
            + lines.slice(0, 3).map((ln, i) => `<text x="46" y="${66 + i * 44}" font-size="${i === 0 ? 34 : 24}" font-weight="700" fill="#111827" pointer-events="none">${esc(ln.slice(0, 18))}</text>`).join("");
        } else if (type === "tm1637") {
          s += `<rect x="16" y="22" width="${g.w - 32}" height="152" rx="5" fill="#180c0d" pointer-events="none"/>`
            + `<text x="${g.w / 2}" y="128" font-size="88" font-weight="800" text-anchor="middle" fill="#ff3b30" letter-spacing="6" pointer-events="none">${esc((lines[0] || "0000").slice(0, 5))}</text>`;
        }
      } else {
        s += `<rect x="${n(bx + 10)}" y="${n(by + 10)}" width="${n(bw - 20)}" height="${n(bh - 20)}" rx="4" fill="#0f172a" fill-opacity=".92" pointer-events="none"/>`
          + lines.slice(0, 3).map((ln, i) => `<text x="${n(bx + 16)}" y="${n(by + 28 + i * 20)}" font-size="14" font-weight="600" fill="#7dd3fc" pointer-events="none">${esc(ln.slice(0, 14))}</text>`).join("");
      }
      return s;
    }

    // ---- Analog sensors: subtle live fill bar + direct drag scrubber ----
    if (k0 && meta.get(k0)?.tag?.type !== "bool" && canCtl) {
      const m = meta.get(k0), [lo, hi] = m.range || [0, 100];
      const frac = hi > lo ? clamp((num(values[k0], lo) - lo) / (hi - lo), 0, 1) : 0;
      const barW = Math.max(80, Math.min(bw - 16, 180)), barX = cx - barW / 2, barY = by + bh - 22;
      s += `<g class="sim-ctl-hit sim-drag" data-sim-act="scrub:${esc(uid)}:${esc(k0)}:${n(barX)}:${n(barW)}" data-sim-wheel="scrub:${esc(uid)}:${esc(k0)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งเพื่อปรับค่าเซนเซอร์"))}</title>`
        + `<rect x="${n(barX)}" y="${n(barY)}" width="${n(barW)}" height="14" rx="7" fill="#0f172a" fill-opacity=".75" stroke="#38bdf8" stroke-width="2"/>`
        + `<rect x="${n(barX + 2)}" y="${n(barY + 2)}" width="${n(Math.max(8, (barW - 4) * frac))}" height="10" rx="5" fill="#38bdf8" pointer-events="none"/></g>`;
    }
    return s;
  }

  // ---------------- PLC 24 V Field Device visuals + interactive controls ----------------
  function drawPlcDevice(d, it, st, ctx) {
    const { g, box } = it;
    const [bx, by, bw, bh] = box;
    const pic = ctx.look === "picture";
    const { values, meta } = ctx.snap;
    const live = ctx.live;
    const uid = d.uid;
    const key = d.key;
    const k0 = d.tags?.[0]?.key;
    const canCtl = !live && !st.dead;
    const W = g.w, H = g.h, cx = W / 2, cy = H / 2;
    let s = "";

    if (st.dead) {
      if (window.SimEngine.PLC_DISP_TYPES.has(key) && pic) {
        s += `<rect x="${n(bx + 10)}" y="${n(by + 10)}" width="${n(bw - 20)}" height="${n(bh - 20)}" rx="8" fill="#0f172a" fill-opacity=".65" pointer-events="none"/>`;
      }
      return s;
    }

    // Operator geometry matching hw_art_plc.js operator()
    const opHead = (toT) => {
      const bH = Math.round(H * .32), y0 = toT ? bH : 0, y1 = toT ? H : H - bH;
      return { cx: W / 2, cy: (y0 + y1) / 2, r: Math.min(W * .46, (y1 - y0) * .48) };
    };

    // ---- Pilot Lamp, Tower Light, AC Lamp, Buzzer ----
    if (key === "pilot") {
      const on = bit(values[k0]);
      const col = PILOT_COL[d.variant] || "#22c55e";
      const h = pic ? opHead(true) : { cx, cy, r: Math.min(W, H) * .28 };
      if (on) s += glowCircle(h.cx, h.cy, h.r * .74, col, true);
      else if (pic) s += `<circle cx="${n(h.cx)}" cy="${n(h.cy)}" r="${n(h.r * .74)}" fill="#0f172a" opacity=".52" pointer-events="none"/>`;
      return s;
    }
    if (key === "tower") {
      const tCol = ["#ef4444", "#facc15", "#22c55e"];
      const tY = [120, 310, 500];
      const buzzOn = bit(values[d.tags?.[3]?.key]);
      if (pic) {
        const tx = W / 2 - 30, tr = 140;
        tCol.forEach((c, i) => {
          const on = bit(values[d.tags?.[i]?.key]);
          if (on) {
            s += `<rect x="${tx - tr - 18}" y="${tY[i] - 10}" width="${2 * tr + 36}" height="210" rx="18" fill="${c}" opacity=".28" pointer-events="none"/>`
              + `<rect x="${tx - tr}" y="${tY[i]}" width="${2 * tr}" height="190" rx="10" fill="${c}" opacity=".82" pointer-events="none"/>`;
          } else {
            s += `<rect x="${tx - tr}" y="${tY[i]}" width="${2 * tr}" height="190" rx="10" fill="#0f172a" opacity=".62" pointer-events="none"/>`;
          }
          if (canCtl) s += `<rect x="${tx - tr}" y="${tY[i]}" width="${2 * tr}" height="190" rx="10" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(d.tags?.[i]?.name || "")}</title></rect>`;
        });
        if (buzzOn) s += soundWaves(tx, 60, 120);
        if (canCtl) s += `<rect x="${tx - tr}" y="0" width="${2 * tr}" height="120" rx="10" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:3"><title>${esc(d.tags?.[3]?.name || "")}</title></rect>`;
      } else {
        const labs = ["R", "Y", "G", "♪"], cols = [...tCol, "#f59e0b"];
        cols.forEach((c, i) => {
          const on = bit(values[d.tags?.[i]?.key]);
          const x = bx + (i + .5) * (bw / 4), y = cy;
          s += `<g class="${canCtl ? "sim-ctl-hit" : ""}"${canCtl ? ` data-sim-act="ch:${esc(uid)}:${i}"` : ""}><title>${esc(d.tags?.[i]?.name || "")}</title>`
            + `<circle cx="${n(x)}" cy="${n(y)}" r="22" fill="${on ? c : "#1e293b"}" stroke="${c}" stroke-width="3"/>`
            + `<text x="${n(x)}" y="${n(y + 6)}" font-size="18" font-weight="700" text-anchor="middle" fill="#fff">${labs[i]}</text></g>`;
        });
      }
      return s;
    }
    if (key === "lamp_ac") {
      const on = bit(values[k0]);
      if (on) s += glowCircle(pic ? cx : cx, pic ? 360 : cy, pic ? 145 : 42, "#fde047", true);
      return s;
    }
    if (key === "buzzer") {
      const on = bit(values[k0]);
      const h = pic ? opHead(true) : { cx, cy, r: 44 };
      if (on) s += soundWaves(h.cx, h.cy, h.r * .85);
      return s;
    }

    // ---- Pushbutton, E-Stop, Selector 2/3, Key, Overload, Safety Relay ----
    if (key === "pb") {
      const pressed = d.variant === "stop" ? !bit(values[k0]) : bit(values[k0]);
      const h = pic ? opHead(false) : { cx, cy, r: 42 };
      if (pressed) {
        s += `<circle cx="${n(h.cx)}" cy="${n(h.cy)}" r="${n(h.r * .82)}" fill="#0f172a" fill-opacity=".35" stroke="#22c55e" stroke-width="10" pointer-events="none"/>`;
      }
      return s;
    }
    if (key === "estop") {
      const ok = bit(values[k0]);
      const h = pic ? opHead(false) : { cx, cy, r: 46 };
      if (!ok) {
        s += `<circle cx="${n(h.cx)}" cy="${n(h.cy)}" r="${n(h.r * .92)}" fill="#7f1d1d" fill-opacity=".7" stroke="#ef4444" stroke-width="12" pointer-events="none"/>`
          + `<text x="${n(h.cx)}" y="${n(h.cy + 12)}" font-size="${pic ? 44 : 22}" font-weight="800" text-anchor="middle" fill="#fff" pointer-events="none">LOCK</text>`;
      }
      return s;
    }
    if (key === "sel2" || key === "key") {
      const on = bit(values[k0]);
      const h = pic ? opHead(false) : { cx, cy, r: 42 };
      s += `<g transform="rotate(${on ? 45 : -45} ${n(h.cx)} ${n(h.cy)})" pointer-events="none">`
        + `<rect x="${n(h.cx - 16)}" y="${n(h.cy - h.r * .7)}" width="32" height="${n(h.r * 1.4)}" rx="10" fill="${on ? "#22c55e" : "#64748b"}" stroke="#f8fafc" stroke-width="4"/>`
        + `<rect x="${n(h.cx - 5)}" y="${n(h.cy - h.r * .62)}" width="10" height="${n(h.r * .45)}" rx="4" fill="#fff"/></g>`;
      return s;
    }
    if (key === "sel3") {
      const pos = st.selPos || 0; // -1 HAND, 0 OFF, 1 AUTO
      const h = pic ? opHead(false) : { cx, cy, r: 46 };
      const deg = pos * 45;
      s += `<g transform="rotate(${deg} ${n(h.cx)} ${n(h.cy)})" pointer-events="none">`
        + `<rect x="${n(h.cx - 16)}" y="${n(h.cy - h.r * .7)}" width="32" height="${n(h.r * 1.4)}" rx="10" fill="${pos === -1 ? "#f59e0b" : pos === 1 ? "#22c55e" : "#475569"}" stroke="#f8fafc" stroke-width="4"/>`
        + `<rect x="${n(h.cx - 5)}" y="${n(h.cy - h.r * .62)}" width="10" height="${n(h.r * .45)}" rx="4" fill="#fff"/></g>`;
      if (canCtl) {
        const zW = bw / 3;
        [[-1, "HAND"], [0, "OFF"], [1, "AUTO"]].forEach(([pVal, lab], i) => {
          const zx = bx + i * zW, active = pos === pVal;
          s += `<g class="sim-ctl-hit" data-sim-act="sel3:${esc(uid)}:${pVal}"><title>${esc(lab)}</title>`
            + `<rect x="${n(zx + 4)}" y="${n(by - 38)}" width="${n(zW - 8)}" height="32" rx="6" fill="${active ? (pVal === 0 ? "#475569" : pVal === -1 ? "#d97706" : "#15803d") : "#0f172a"}" fill-opacity=".88" stroke="#94a3b8" stroke-width="2"/>`
            + `<text x="${n(zx + zW / 2)}" y="${n(by - 16)}" font-size="18" font-weight="700" text-anchor="middle" fill="#fff">${lab}</text>`
            + `<rect x="${n(zx)}" y="${n(by)}" width="${n(zW)}" height="${n(bh)}" fill="transparent"/></g>`;
        });
      }
      return s;
    }
    if (key === "overload") {
      if (st.fault) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="10" fill="#ef4444" fill-opacity=".24" stroke="#ef4444" stroke-width="8" pointer-events="none"/>`
          + `<text x="${n(cx)}" y="${n(cy)}" font-size="${pic ? 44 : 24}" font-weight="800" text-anchor="middle" fill="#ef4444" stroke="#fff" stroke-width="6" paint-order="stroke" pointer-events="none">TRIP</text>`;
      }
      return s;
    }
    if (key === "safety_relay") {
      const ok = bit(values[k0]);
      if (pic) {
        s += statusLed(50, 206, 12, "#22c55e", true)
          + statusLed(50, 260, 12, "#22c55e", ok)
          + statusLed(50, 314, 12, ok ? "#22c55e" : "#ef4444", true);
      } else if (!ok) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="8" fill="#ef4444" fill-opacity=".22" stroke="#ef4444" stroke-width="6" pointer-events="none"/>`;
      }
      return s;
    }
    if (key === "curtain") {
      const ok = bit(values[k0]);
      if (pic) {
        const col = ok ? "#22c55e" : "#ef4444";
        for (let i = 0; i < 6; i++) {
          const y = 90 + i * 96;
          s += `<line x1="180" y1="${y}" x2="${W - 180}" y2="${y}" stroke="${col}" stroke-width="${ok ? 5 : 7}" stroke-dasharray="${ok ? "" : "16 14"}" opacity=".85" pointer-events="none"/>`;
        }
        if (!ok) s += `<circle cx="${n(cx)}" cy="${n(cy - 30)}" r="56" fill="#ef4444" fill-opacity=".85" stroke="#fff" stroke-width="6" pointer-events="none"/><text x="${n(cx)}" y="${n(cy - 18)}" font-size="36" font-weight="800" text-anchor="middle" fill="#fff" pointer-events="none">✕</text>`;
      } else if (!ok) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="8" fill="#ef4444" fill-opacity=".22" stroke="#ef4444" stroke-width="6" pointer-events="none"/>`;
      }
      return s;
    }

    // ---- Contactors, MY2N, SSR, Valves, Fan, Cylinder ----
    if (key === "contactor" || key === "my2" || key === "ssr") {
      const on = bit(values[k0]);
      if (pic) {
        if (key === "my2") s += statusLed(W - 55, 206, 13, "#22c55e", on);
        if (key === "ssr") s += statusLed(W / 2, 327, 15, "#ef4444", on);
        if (key === "contactor") {
          s += `<rect x="${W / 2 - 34}" y="${on ? 344 : 326}" width="68" height="52" rx="6" fill="${on ? "#22c55e" : "#64748b"}" stroke="#0f172a" stroke-width="4" pointer-events="none"/>`
            + `<text x="${W / 2}" y="${on ? 378 : 360}" font-size="22" font-weight="800" text-anchor="middle" fill="#fff" pointer-events="none">${on ? "IN" : "0"}</text>`;
        }
      }
      if (on) s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="10" fill="#f59e0b" fill-opacity=".18" stroke="#f59e0b" stroke-width="6" pointer-events="none"/>`;
      return s;
    }
    if (key === "valve") {
      const dual = d.variant === "dual";
      const aOn = bit(values[d.tags?.[0]?.key]), bOn = dual && bit(values[d.tags?.[1]?.key]);
      if (pic) {
        if (dual) {
          if (aOn) s += `<rect x="10" y="150" width="140" height="230" rx="8" fill="#f59e0b" fill-opacity=".42" stroke="#f59e0b" stroke-width="7" pointer-events="none"/>`;
          if (bOn) s += `<rect x="${W - 150}" y="150" width="140" height="230" rx="8" fill="#38bdf8" fill-opacity=".42" stroke="#38bdf8" stroke-width="7" pointer-events="none"/>`;
          if (canCtl) {
            s += `<rect x="10" y="150" width="140" height="230" rx="8" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:0"><title>SOL A</title></rect>`
              + `<rect x="${W - 150}" y="150" width="140" height="230" rx="8" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:1"><title>SOL B</title></rect>`;
          }
        } else if (aOn) {
          s += `<rect x="${W - 150}" y="150" width="140" height="230" rx="8" fill="#f59e0b" fill-opacity=".42" stroke="#f59e0b" stroke-width="7" pointer-events="none"/>`;
        }
      } else if (aOn || bOn) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="8" fill="#f59e0b" fill-opacity=".2" stroke="#f59e0b" stroke-width="6" pointer-events="none"/>`;
      }
      return s;
    }
    if (key === "valve_water") {
      const on = bit(values[k0]);
      if (on) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="10" fill="#38bdf8" fill-opacity=".22" stroke="#0ea5e9" stroke-width="6" pointer-events="none"/>`;
      }
      return s;
    }
    if (key === "valve_prop") {
      const pos = clamp(st.kin?.pos ?? num(values[k0], 0), 0, 100);
      if (pic) {
        const px = 84 + (pos / 100) * (W - 168);
        s += `<rect x="64" y="238" width="${W - 128}" height="34" rx="5" fill="#0f172a" pointer-events="none"/>`
          + `<rect x="68" y="244" width="${n((W - 136) * (pos / 100))}" height="22" rx="4" fill="#38bdf8" pointer-events="none"/>`
          + `<polygon points="${n(px)},232 ${n(px - 14)},278 ${n(px + 14)},278" fill="#f97316" stroke="#fff" stroke-width="2" pointer-events="none"/>`;
      }
      if (canCtl) {
        const barW = Math.max(120, bw - 30), barX = cx - barW / 2, barY = pic ? 234 : by + bh - 34;
        s += `<rect x="${n(barX)}" y="${n(barY)}" width="${n(barW)}" height="42" rx="8" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="scrub:${esc(uid)}:${esc(k0)}:${n(barX)}:${n(barW)}" data-sim-wheel="scrub:${esc(uid)}:${esc(k0)}"><title>${esc($t("ลากเพื่อปรับตำแหน่งวาล์ว 0–100%"))}</title></rect>`;
      }
      return s;
    }
    if (key === "fan" || key === "flow_pulse") {
      const on = st.active;
      const r = pic ? 150 : 46;
      if (on) s += rotorBlades(cx, pic && key === "flow_pulse" ? 260 : cy, r, st.kin?.rotor || 0, "#38bdf8", 5);
      return s;
    }
    if (key === "reed") {
      // Pneumatic Cylinder: animated extending piston rod + orange reed switch LED!
      const ext = clamp(st.kin?.cyl ?? (bit(values[k0]) ? 1 : 0), 0, 1);
      const on = bit(values[k0]);
      if (pic) {
        const travel = ext * 160;
        s += `<rect x="${n(W - 120)}" y="138" width="${n(120 + travel)}" height="44" rx="6" fill="#cbd5e1" stroke="#475569" stroke-width="3" pointer-events="none"/>`
          + `<rect x="${n(W - 40 + travel)}" y="122" width="44" height="76" rx="6" fill="#64748b" stroke="#1e293b" stroke-width="3" pointer-events="none"/>`
          + statusLed(W / 2 + 20, 238, 12, "#f59e0b", on);
      } else if (on) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="8" fill="#22c55e" fill-opacity=".22" stroke="#22c55e" stroke-width="6" pointer-events="none"/>`;
      }
      return s;
    }

    // ---- Drives (VFD, Stepper, Servo) ----
    if (key === "vfd" || key === "vfd_ana" || key === "vfd_rtu") {
      const lines = st.displayLines || ["0.0", "STOP"];
      const hz = Math.abs(st.kin?.hz || 0);
      const run = hz > 0.2;
      if (pic) {
        s += `<rect x="110" y="290" width="${W - 220}" height="110" rx="6" fill="#120708" pointer-events="none"/>`
          + `<text x="${W / 2}" y="370" font-size="76" font-weight="800" text-anchor="middle" fill="${lines[0] === "Err" ? "#ef4444" : run ? "#ff3b30" : "#7f1d1d"}" pointer-events="none">${esc(lines[0])}</text>`
          + `<text x="${W - 126}" y="390" font-size="22" font-weight="700" text-anchor="end" fill="#fca5a5" pointer-events="none">${esc(lines[1] === "STOP" ? "Hz" : lines[1])}</text>`
          + statusLed(138, 414, 10, "#22c55e", run)
          + statusLed(W - 138, 414, 10, "#ef4444", ctx.snap.plcState.fault);
        if (run) s += rotorBlades(W / 2, 520, 48, st.kin?.rotor || 0, (st.kin?.hz || 0) < 0 ? "#f59e0b" : "#38bdf8", 4);
        if (canCtl && key === "vfd" && d.tags?.length >= 2) {
          s += `<g class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:0"><title>FWD (STF)</title><rect x="114" y="576" width="136" height="50" rx="8" fill="${bit(values[d.tags[0].key]) ? "#15803d" : "#334155"}" stroke="#f8fafc" stroke-width="2"/><text x="182" y="608" font-size="24" font-weight="700" text-anchor="middle" fill="#fff">FWD</text></g>`
            + `<g class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:1"><title>REV (STR)</title><rect x="${W - 250}" y="576" width="136" height="50" rx="8" fill="${bit(values[d.tags[1].key]) ? "#d97706" : "#334155"}" stroke="#f8fafc" stroke-width="2"/><text x="${W - 182}" y="608" font-size="24" font-weight="700" text-anchor="middle" fill="#fff">REV</text></g>`;
        }
      } else {
        s += `<rect x="${n(bx + 10)}" y="${n(by + 10)}" width="${n(bw - 20)}" height="42" rx="6" fill="#0f172a" pointer-events="none"/>`
          + `<text x="${n(cx)}" y="${n(by + 39)}" font-size="24" font-weight="700" text-anchor="middle" fill="${run ? "#ff3b30" : "#94a3b8"}" pointer-events="none">${esc(lines[0])} Hz</text>`;
      }
      return s;
    }
    if (key === "stepper" || key === "servo") {
      if (st.active) {
        s += rotorBlades(cx, pic ? 520 : cy, pic ? 72 : 34, st.kin?.rotor || 0, "#22c55e", 4);
      }
      if (pic && key === "servo") {
        const txt = st.displayLines?.[0] || "rdy";
        s += `<rect x="40" y="200" width="${W - 80}" height="120" rx="6" fill="#120708" pointer-events="none"/>`
          + `<text x="${W / 2}" y="286" font-size="72" font-weight="800" text-anchor="middle" fill="#ff3b30" pointer-events="none">${esc(txt)}</text>`;
      }
      return s;
    }

    // ---- Encoder ----
    if (key === "encoder") {
      const on = st.active;
      const px = cx, py = pic ? 230 : cy, r = pic ? 64 : 38;
      if (canCtl) {
        s += `<circle cx="${n(px)}" cy="${n(py)}" r="${n(r)}" fill="#0f172a" fill-opacity=".35" stroke="${on ? "#22c55e" : "#38bdf8"}" stroke-width="5" class="sim-ctl-hit sim-drag" data-sim-act="enc:${esc(uid)}" data-sim-wheel="enc:${esc(uid)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งส่งพัลส์ A/B/Z"))}</title></circle>`;
      }
      return s;
    }

    // ---- HMI / Power Meter / Temp Controller / Pulse Meter / Fiber ----
    if (window.SimEngine.PLC_DISP_TYPES.has(key) && st.displayLines) {
      const lines = st.displayLines;
      if (pic) {
        if (key === "hmi") {
          s += `<rect x="40" y="100" width="${W - 120}" height="${H - 200}" fill="#0c1526" pointer-events="none"/>`
            + `<text x="72" y="82" font-size="34" font-weight="700" fill="#f8fafc" pointer-events="none">${esc(ctx.snap.plcState.running ? "HMI · RUN" : ctx.snap.plcState.fault ? "HMI · ALARM" : "HMI · READY")}</text>`
            + lines.slice(0, 4).map((ln, i) => `<text x="72" y="${178 + i * 82}" font-size="40" font-weight="700" fill="#38bdf8" pointer-events="none">${esc(ln.slice(0, 20))}</text>`).join("");
        } else if (key === "meter" || key === "tempctl") {
          const h = Math.round(H * .52);
          s += `<rect x="30" y="30" width="${W - 130}" height="${h}" rx="5" fill="#0d0e11" pointer-events="none"/>`
            + lines.map((ln, i) => `<text x="${(W - 70) / 2}" y="${30 + (i + .76) * (h / lines.length)}" font-size="${lines.length > 2 ? 64 : 82}" font-weight="800" text-anchor="middle" fill="${i === 0 && key === "tempctl" ? "#ef4444" : "#22c55e"}" pointer-events="none">${esc(ln)}</text>`).join("");
        } else if (key === "pulse_meter") {
          s += `<rect x="60" y="190" width="${W - 120}" height="90" rx="3" fill="#9aa48d" pointer-events="none"/>`
            + `<text x="${W / 2}" y="254" font-size="54" font-weight="800" text-anchor="middle" fill="#1e293b" pointer-events="none">${esc(lines[0])}</text>`
            + statusLed(70, 330, 12, "#ef4444", bit(values[k0]));
        } else if (key === "fiber") {
          s += `<rect x="50" y="60" width="${W - 100}" height="90" rx="4" fill="#120708" pointer-events="none"/>`
            + `<text x="${W / 2}" y="126" font-size="56" font-weight="800" text-anchor="middle" fill="${bit(values[k0]) ? "#22c55e" : "#ff3b30"}" pointer-events="none">${esc(lines[0])}</text>`;
        }
      }
      return s;
    }

    // ---- Other 24V Sensors / Contacts / Analog Transmitters ----
    if (k0 && meta.get(k0)?.tag?.type === "bool") {
      const on = bit(values[k0]);
      if (on) {
        s += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" rx="10" fill="#22c55e" fill-opacity=".18" stroke="#22c55e" stroke-width="6" pointer-events="none"/>`;
      }
    } else if (k0 && meta.get(k0)?.tag?.type !== "bool" && canCtl) {
      const m = meta.get(k0), [lo, hi] = m.range || [0, 100];
      const frac = hi > lo ? clamp((num(values[k0], lo) - lo) / (hi - lo), 0, 1) : 0;
      const barW = Math.max(120, Math.min(bw - 20, 260)), barX = cx - barW / 2, barY = by + bh - 34;
      s += `<g class="sim-ctl-hit sim-drag" data-sim-act="scrub:${esc(uid)}:${esc(k0)}:${n(barX)}:${n(barW)}" data-sim-wheel="scrub:${esc(uid)}:${esc(k0)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งเพื่อปรับค่าเซนเซอร์"))}</title>`
        + `<rect x="${n(barX)}" y="${n(barY)}" width="${n(barW)}" height="24" rx="10" fill="#0f172a" fill-opacity=".8" stroke="#38bdf8" stroke-width="3"/>`
        + `<rect x="${n(barX + 4)}" y="${n(barY + 4)}" width="${n(Math.max(12, (barW - 8) * frac))}" height="16" rx="7" fill="#38bdf8" pointer-events="none"/></g>`;
    }
    return s;
  }

  // ---------------- Master renderer for <g data-layer="sim"> ----------------
  function render(ctx) {
    const { items, isPlc, scene, snap, placeOf, textOf, srcText, sourceOf } = ctx;
    if (!scene || !snap) return "";
    const parts = [];

    // 1. Live energized wire highlights
    parts.push(drawWires(ctx));

    // 2. PLC front panel live LEDs + clickable RUN/STOP switch
    if (isPlc) parts.push(drawPlcOverlay(ctx));

    // 3. Per-item live visual overlays, direct interactive controls, and crisp readout badges
    const itemMap = isPlc ? scene.devices : scene.parts;
    for (const p of items) {
      const it = itemMap?.get(p.uid);
      const st = snap.itemState.get(p.uid);
      if (!it || !st) continue;

      const inner = isPlc ? drawPlcDevice(p, it, st, ctx) : drawBoardPart(p, it, st, ctx);
      if (inner) {
        parts.push(`<g class="sim-item" data-sim-uid="${esc(p.uid)}" transform="translate(${n(p.x)} ${n(p.y)})">${inner}</g>`);
      }

      // Value badge beyond the label (skips onboard builtin LED)
      if (!isPlc && p.type === "led_builtin") continue;
      const r = placeOf(p);
      if (!r) continue;
      const allKeys = [...(p.tags || []).map((t) => t.key), ...window.SimEngine.virtualTagsOf(p, isPlc).map((t) => t.key)];
      if (!allKeys.length) {
        if (st.dead) parts.push(`<text x="${n(r.cx)}" y="${n(r.ty)}" dy="${r.below ? 1.15 : -.6}em" text-anchor="middle" class="sim-v dead">✕</text>`);
        continue;
      }
      const outs = allKeys.filter((k) => snap.meta.get(k)?.out && !snap.meta.get(k)?.counter);
      const dead = st.dead || allKeys.some((k) => snap.dead.has(k));
      const lit = !dead && outs.some((k) => { const v = snap.values[k]; return typeof v === "boolean" ? v : Math.abs(num(v, 0)) > 0.1; });
      const hot = !dead && !outs.length && st.active;
      const srcs = new Set(allKeys.filter((k) => !snap.meta.get(k)?.virtual).map(sourceOf));
      const where = srcs.has("board") ? "board" : srcs.has("web") || allKeys.some((k) => snap.meta.get(k)?.virtual) ? "web" : "none";

      let text;
      if (dead) text = "✕";
      else if (isPlc && p.key === "sel3") text = st.selPos === -1 ? "HAND" : st.selPos === 1 ? "AUTO" : "OFF";
      else if (!isPlc && p.type === "keypad") { const kv = Math.round(num(snap.values[allKeys[0]], 0)); text = kv > 0 ? `[${window.SimEngine.KEYPAD_LABELS[kv] || kv}]` : "–"; }
      else if (outs.length > 1 && outs.every((k) => snap.meta.get(k)?.tag?.type === "bool")) text = outs.map((k) => (bit(snap.values[k]) ? "●" : "○")).join(" ");
      else text = allKeys.filter((k) => !snap.meta.get(k)?.counter).slice(0, 2).map(textOf).join(" · ");

      parts.push(`<text x="${n(r.cx)}" y="${n(r.ty)}" dy="${r.below ? 1.15 : -.6}em" text-anchor="middle" class="sim-v ${dead || st.fault ? "dead" : lit || hot ? "on" : ""}">${esc(text)}${dead || where === "none" ? "" : `<tspan class="sim-src ${where}" dx=".4em">${esc(srcText(where))}</tspan>`}</text>`);
    }

    return parts.join("");
  }

  window.SimVisual = { render };
})();
