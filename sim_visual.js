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

    // 3. External 24 VDC PSU live power status LED (in Symbol look too)
    if (scene.psu?.rect) {
      const pr = scene.psu.rect;
      s += statusLed(pr.x + 30, pr.y + 30, 11, "#22c55e", plcState.rail24);
    }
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

    // ---- Generic Raw GPIO test blocks (gpio_out, gpio_in, gpio_adc) ----
    if (type === "gpio_out" || type === "gpio_in") {
      const on = bit(values[k0]);
      const col = type === "gpio_out" ? "#22c55e" : "#38bdf8";
      if (pic) {
        if (on) s += glowCircle(g.w / 2, 42, 18, col, true);
        else s += `<circle cx="${n(g.w / 2)}" cy="42" r="14" fill="#0f172a" opacity=".55" pointer-events="none"/>`;
      }
      return s;
    }
    if (type === "gpio_adc") {
      const pct = clamp(num(values[k0], 50), 0, 100);
      if (pic) {
        const bx0 = 18, bw0 = g.w - 36;
        s += `<rect x="${bx0}" y="94" width="${bw0}" height="12" rx="4" fill="#0f172a" stroke="#c084fc" stroke-width="1.5" pointer-events="none"/>`
          + `<rect x="${bx0 + 2}" y="96" width="${n(Math.max(2, (bw0 - 4) * pct / 100))}" height="8" rx="3" fill="#c084fc" pointer-events="none"/>`;
        if (canCtl) {
          s += `<rect x="${bx0 - 6}" y="84" width="${bw0 + 12}" height="30" rx="6" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="scrub:${esc(uid)}:${esc(k0)}:${bx0}:${bw0}" data-sim-wheel="scrub:${esc(uid)}:${esc(k0)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งเพื่อปรับค่า ADC"))}</title></rect>`;
        }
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

  // =====================================================================================
  // Live Animated IEC 60617 Symbols (all 75 glyphs: 98 ESP32/MCU parts + 49 PLC devices)
  // Drawn at the EXACT scale(sym.k) translate(sym.cx, sym.cy) space of hw_sym.js (-46..46 x -34..34)
  // =====================================================================================
  const SY_INK = "var(--sy-ink,#1f2a37)", SY_BG = "var(--sy-bg,#fff)", SY_ACC = "var(--sy-acc,#0b5cad)";
  const C_GRN = "#16a34a", C_AMB = "#f59e0b", C_RED = "#dc2626", C_CYN = "#0284c7", C_YLW = "#eab308", C_ORG = "#ea580c";
  const sl = (d, c = SY_INK, w = 3) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const sf = (d, c = SY_INK, op = 1) => `<path d="${d}" fill="${c}"${op < 1 ? ` fill-opacity="${op}"` : ""}/>`;
  const sbox = (x, y, w, h, r = 0, c = SY_INK, fill = SY_BG, op = 1) => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}"${op < 1 ? ` fill-opacity="${op}"` : ""} stroke="${c}" stroke-width="3"/>`;
  const so = (x, y, r, c = SY_INK, fill = "none", sw = 3, op = 1) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"${op < 1 ? ` fill-opacity="${op}"` : ""} stroke="${c}" stroke-width="${sw}"/>`;
  const stxt = (x, y, s, z = 18, a = "middle", c = SY_INK) => `<text x="${n(x)}" y="${n(y)}" font-size="${z}" fill="${c}" text-anchor="${a}" font-weight="700">${esc(s)}</text>`;
  const sray = "M0 0l11 -11M11 -11h-8M11 -11v8";
  const srays = (x, y, c = SY_ACC, w = 2.4, flip = false) => `<g transform="translate(${n(x)} ${n(y)})${flip ? " rotate(180)" : ""}">${sl(sray, c, w)}<g transform="translate(13 3)">${sl(sray, c, w)}</g></g>`;
  const heatCol = (f) => (f < 0.25 ? C_CYN : f < 0.58 ? C_GRN : f < 0.8 ? C_AMB : C_RED);
  function arcPath(cx, cy, r, deg0, deg1) {
    if (Math.abs(deg1 - deg0) < 1) return "";
    const rad = (a) => ((a - 90) * Math.PI) / 180;
    const x0 = cx + r * Math.cos(rad(deg0)), y0 = cy + r * Math.sin(rad(deg0));
    const x1 = cx + r * Math.cos(rad(deg1)), y1 = cy + r * Math.sin(rad(deg1));
    const large = Math.abs(deg1 - deg0) > 180 ? 1 : 0;
    const sweep = deg1 >= deg0 ? 1 : 0;
    return `M${n(x0)} ${n(y0)}A${n(r)} ${n(r)} 0 ${large} ${sweep} ${n(x1)} ${n(y1)}`;
  }

  function drawLiveSymbol(item, it, st, ctx) {
    const sym = it.g?.sym;
    if (!sym) return "";
    const { isPlc, live, snap } = ctx;
    const { values, meta, plcState } = snap;
    const uid = item.uid;
    const kind = isPlc ? item.key : item.type;
    const k0 = item.tags?.[0]?.key;
    const dead = !!st.dead;
    const canCtl = !live && !dead;
    const gName = sym.g;
    const k = sym.k || 1;
    const gx = sym.cx, gy = sym.cy;
    const [bx, by, bw, bh] = it.box;

    const val0 = k0 ? values[k0] : undefined;
    const m0 = k0 ? meta.get(k0) : null;
    const fracOf = (key, fb = 0.5) => {
      if (dead || !key) return fb;
      const m = meta.get(key), v = values[key];
      if (v === null || v === undefined) return fb;
      const [lo, hi] = m?.range || [0, 100];
      return hi > lo ? clamp((num(v, lo) - lo) / (hi - lo), 0, 1) : fb;
    };
    const numOf = (key, fb = 0) => (dead || !key ? fb : num(values[key], fb));
    const on0 = !dead && bit(val0);
    const active = !dead && !!st.active;
    const f0 = fracOf(k0, 0.5);

    let gSvg = "";      // glyph artwork in normalized (-46..46 x -34..34) coordinates
    let extra = "";     // optional item-local overlays outside scale(k) (e.g. sel3 top pills)
    let wantScrub = false;

    // ---- 1. IEC 60617 Contacts & Mechanical Switches ----
    const CONTACTS = new Set(["no", "nc", "push", "turn", "foot", "key", "mushroom", "limit", "door", "float", "press", "flow", "therm", "reed", "pulse"]);
    if (CONTACTS.has(gName)) {
      // Special: PLC 3-position selector (HAND / OFF / AUTO)
      if (gName === "turn" && isPlc && kind === "sel3") {
        const pos = dead ? 0 : (st.selPos || 0); // -1 HAND, 0 OFF, 1 AUTO
        const cH = pos === -1 ? C_AMB : SY_INK;
        const cA = pos === 1 ? C_GRN : SY_INK;
        const cBar = pos === -1 ? C_AMB : pos === 1 ? C_GRN : "#64748b";
        const ang = pos * 38;
        // Common bottom terminal -> pivoting selector blade -> left (1=HAND) or right (2=AUTO)
        gSvg += sl("M-42 22H-20M20 22H42", SY_INK, 2.6)
          + so(-24, 8, 4.5, cH, pos === -1 ? C_AMB : SY_BG, 2.4)
          + so(24, 8, 4.5, cA, pos === 1 ? C_GRN : SY_BG, 2.4)
          + stxt(-24, -1, "1", 10.5, "middle", cH)
          + stxt(0, -12, "0", 10.5, "middle", pos === 0 ? SY_ACC : "#64748b")
          + stxt(24, -1, "2", 10.5, "middle", cA)
          + `<g transform="rotate(${ang} 0 22)">`
          + sl("M0 22V-6", cBar, 4.2) + so(0, -9, 4.5, cBar, cBar, 2) + `</g>`
          + so(0, 22, 4, SY_INK, SY_BG, 2.4);
        if (pos === -1) gSvg += sl("M-42 22H-24V8L0 22", C_AMB, 3.2);
        if (pos === 1) gSvg += sl("M42 22H24V8L0 22", C_GRN, 3.2);
        if (canCtl) {
          [[-1, "HAND", -44], [0, "OFF", -14], [1, "AUTO", 16]].forEach(([pVal, lab, zx]) => {
            const actP = pos === pVal;
            gSvg += `<g class="sim-ctl-hit" data-sim-act="sel3:${esc(uid)}:${pVal}"><title>${esc(lab)}</title>`
              + `<rect x="${zx}" y="-39" width="28" height="15" rx="3" fill="${actP ? (pVal === 0 ? "#475569" : pVal === -1 ? "#d97706" : "#15803d") : "#1e293b"}" stroke="${actP ? "#fff" : "#94a3b8"}" stroke-width="1.2"/>`
              + `<text x="${zx + 14}" y="-28.5" font-size="8.2" font-weight="700" text-anchor="middle" fill="#fff">${lab}</text>`
              + `<rect x="${zx}" y="-24" width="28" height="54" fill="transparent"/></g>`;
          });
        }
      } else {
        const closed = on0;
        const isNc = !!sym.nc || gName === "nc" || gName === "mushroom" || (gName === "therm" && item.variant !== "no");
        const actuated = !dead && (isNc ? !closed : closed);
        const faulted = !dead && (st.fault || (isNc && !closed && (kind === "estop" || kind === "overload" || kind === "safety_relay")));
        const col = dead ? SY_INK : faulted ? C_RED : closed ? C_GRN : SY_INK;

        // Contact leads & live pivoting blade (physically opens/closes!)
        gSvg += sl("M-46 0H-20M20 0H46", col, closed ? 3.5 : 3);
        if (isNc) {
          gSvg += sl("M20 0V-18", col, 3);
          if (closed) {
            // NC closed: conducting blade pressing against fixed NC bridge
            gSvg += sl("M-20 0L24 -13", col, 3.6) + so(20, -11, 3.2, col, col, 1.5);
          } else {
            // NC broken open: blade lifted wide open with visible air gap!
            gSvg += sl("M-20 0L9 -25", col, 3.4);
          }
        } else {
          if (closed) {
            // NO closed: blade snaps completely flat shut!
            gSvg += sl("M-20 0H20", col, 3.8) + so(20, 0, 3.5, col, col, 1.5);
          } else {
            // NO open: blade angled up
            gSvg += sl("M-20 0L17 -17", col, 3);
          }
        }
        gSvg += so(-20, 0, 2.8, col, SY_BG, 2);

        // Mechanical actuator geometry reacting to real push/trip/float/door/reed state
        const dy = actuated ? 6 : 0;
        if (gName === "push") {
          const pCol = dead ? SY_INK : actuated ? (isNc ? C_RED : C_GRN) : SY_INK;
          gSvg += sl(`M0 ${-9 + dy}V${-28 + dy}M-13 ${-28 + dy}H13`, pCol, actuated ? 3.2 : 2.5);
        } else if (gName === "turn") {
          const rot = actuated ? 32 : -24;
          const tCol = dead ? SY_INK : actuated ? C_GRN : SY_INK;
          gSvg += sl(`M0 ${-9 + dy * .4}V-24`, tCol, 2.4)
            + `<g transform="rotate(${rot} 0 -24)">${sl("M-13 -20V-26H13V-32", tCol, 2.8)}</g>`;
        } else if (gName === "foot") {
          const fCol = dead ? SY_INK : actuated ? C_GRN : SY_INK;
          gSvg += sl(`M0 ${-9 + dy}V${-24 + dy}M-14 ${-20 + dy}L14 ${-28 + dy}`, fCol, actuated ? 3.2 : 2.5);
        } else if (gName === "key") {
          const kCol = dead ? SY_INK : actuated ? C_GRN : SY_INK;
          gSvg += sl(`M0 ${-9 + dy * .4}V-20`, kCol, 2.5)
            + `<g transform="rotate(${actuated ? 45 : 0} 0 -26)">${so(0, -26, 6, kCol, actuated ? C_GRN : SY_BG, 2.5, actuated ? .28 : 1)}${sl("M0 -20V-14", kCol, 2.4)}</g>`;
        } else if (gName === "mushroom") {
          const mCol = actuated ? C_RED : "#c62828";
          gSvg += sl(`M2 ${-8 + dy}V${-22 + dy}`, actuated ? C_RED : SY_INK, 2.6)
            + sf(`M-17 ${-22 + dy}A19 14 0 0 1 21 ${-22 + dy}Z`, mCol);
          if (actuated) {
            gSvg += so(2, -16 + dy, 22, C_RED, C_RED, 2, .16) + stxt(2, 22, "LOCK", 11, "middle", C_RED);
          }
        } else if (gName === "limit") {
          const lCol = dead ? SY_INK : actuated ? (isNc ? C_RED : C_GRN) : SY_INK;
          gSvg += sf(`M-6 ${-7 + dy}L6 ${-13 + dy}L3 ${1 + dy}Z`, lCol);
        } else if (gName === "door") {
          const dShift = closed ? 0 : 12;
          const dCol = dead ? SY_INK : closed ? C_GRN : C_AMB;
          gSvg += sl(`M0 ${closed ? -2 : -9}V-18`, dCol, 2.4)
            + sbox(-10 + dShift, -30, 20, 12, 1, dCol, closed ? C_GRN : SY_BG, closed ? .2 : 1);
        } else if (gName === "float") {
          const lift = actuated ? -5 : 0;
          const fCol = dead ? SY_INK : actuated ? C_CYN : SY_INK;
          gSvg += sl(`M0 ${-9 + lift * .4}V${-16 + lift}`, fCol, 2.4)
            + so(0, -24 + lift, 8, fCol, actuated ? C_CYN : SY_BG, 2.5, actuated ? .35 : 1)
            + sl(`M-19 ${-24 + lift}H-8M8 ${-24 + lift}H19`, C_CYN, actuated ? 2.8 : 2.2);
        } else if (gName === "press") {
          const pCol = dead ? SY_INK : actuated ? C_CYN : SY_INK;
          gSvg += sl("M0 -9V-18", pCol, 2.4)
            + `<path d="M-14 -18A14 ${actuated ? 16 : 12} 0 0 1 14 -18Z" fill="${actuated ? C_CYN : "none"}" fill-opacity=".3" stroke="${pCol}" stroke-width="2.8"/>`;
        } else if (gName === "flow") {
          const fCol = dead ? SY_INK : actuated ? C_CYN : SY_INK;
          gSvg += `<g transform="rotate(${actuated ? 20 : 0} 0 -9)">${sl("M0 -9V-30L15 -24L0 -18", fCol, actuated ? 3 : 2.4)}</g>`;
        } else if (gName === "therm") {
          const hCol = st.fault ? C_RED : SY_INK;
          gSvg += sl("M2 -8V-16M-10 -16H2V-24H14V-16H2", hCol, st.fault ? 3.2 : 2.4);
          if (st.fault) gSvg += stxt(0, 22, "TRIP", 11, "middle", C_RED);
        } else if (gName === "reed") {
          const rCol = dead ? SY_INK : closed ? C_GRN : SY_ACC;
          gSvg += `<rect x="-30" y="-27" width="60" height="38" rx="18" fill="${closed ? C_GRN : "none"}" fill-opacity=".14" stroke="${rCol}" stroke-width="${closed ? 3 : 2.4}"/>`;
          if (isPlc && kind === "reed") {
            const ext = clamp(st.kin?.cyl ?? (closed ? 1 : 0), 0, 1);
            gSvg += sbox(-26, 15, 52, 9, 3, SY_INK, SY_BG)
              + `<rect x="-24" y="17" width="${n(Math.max(4, 48 * ext))}" height="5" rx="2" fill="${ext > 0.9 ? C_GRN : C_CYN}"/>`;
          }
        } else if (gName === "pulse") {
          const pCol = dead ? SY_INK : closed ? C_GRN : SY_ACC;
          gSvg += sl("M-18 -24H-8V-32H4V-24H18", pCol, closed ? 3.2 : 2.4);
          if (isPlc && st.displayLines?.[0]) {
            gSvg += stxt(0, 22, st.displayLines[0], 12, "middle", pCol);
          }
        }
      }
    }

    // ---- 2. Coils, Lamps, LEDs, Multi-Lamps, Relays, SSR, MOSFET, Buzzer ----
    else if (gName === "coil") {
      const col = on0 ? C_AMB : SY_INK;
      gSvg += sl("M-46 0H-20M20 0H46", col, on0 ? 3.6 : 3)
        + sbox(-20, -15, 40, 30, 2, col, on0 ? C_AMB : SY_BG, on0 ? .36 : 1);
      if (on0) {
        gSvg += sl("M-26 -10A14 14 0 0 0 -26 10M26 -10A14 14 0 0 1 26 10", C_AMB, 2.6)
          + stxt(0, 5, "ON", 11, "middle", "#92400e");
      }
    } else if (gName === "lamp") {
      const col = kind === "lamp_ac" ? "#facc15" : (PILOT_COL[item.variant] || C_GRN);
      const stCol = on0 ? (col === "#f8fafc" ? C_CYN : col) : SY_INK;
      gSvg += sl("M-46 0H-20M20 0H46", stCol, on0 ? 3.5 : 3);
      if (on0) {
        gSvg += so(0, 0, 27, col, col, 0, .25)
          + sl("M-22 -22L-28 -28M22 -22L28 -28M-22 22L-28 28M22 22L28 28", stCol, 2.5);
      }
      gSvg += so(0, 0, 20, stCol, on0 ? col : SY_BG, 3, on0 ? .78 : 1)
        + sl("M-14 -14L14 14M14 -14L-14 14", on0 ? "#0f172a" : SY_INK, 2.8);
    } else if (gName === "led") {
      const col = item.variant === "blue" || kind === "led_builtin" ? "#3b82f6" : "#ef4444";
      const stCol = on0 ? col : SY_INK;
      if (on0) gSvg += so(0, 0, 26, col, col, 0, .24);
      gSvg += sl("M-46 0H-14M14 0H46", stCol, on0 ? 3.5 : 3)
        + `<path d="M-14 -15V15L14 0Z" fill="${on0 ? col : SY_BG}" fill-opacity="${on0 ? .88 : 1}" stroke="${stCol}" stroke-width="3"/>`
        + sl("M14 -15V15", stCol, 3)
        + srays(-2, -16, on0 ? col : SY_ACC, on0 ? 3 : 2.2);
    } else if (gName === "leds") {
      if (kind === "traffic") {
        const cols = ["#ef4444", "#facc15", "#22c55e"], xs = [-28, 0, 28];
        cols.forEach((c, i) => {
          const on = !dead && bit(values[item.tags?.[i]?.key]);
          if (on) gSvg += so(xs[i], 0, 16, c, c, 0, .3);
          gSvg += so(xs[i], 0, 11, on ? c : SY_INK, on ? c : SY_BG, 2.6, on ? .85 : 1)
            + sl(`M${xs[i] - 7} -7L${xs[i] + 7} 7M${xs[i] + 7} -7L${xs[i] - 7} 7`, on ? "#0f172a" : SY_INK, 2);
          if (canCtl) {
            gSvg += `<circle cx="${xs[i]}" cy="0" r="14" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(item.tags?.[i]?.name || "")}</title></circle>`;
          }
        });
      } else if (kind === "rgb_led") {
        const cols = ["#ef4444", "#22c55e", "#3b82f6"], labs = ["R", "G", "B"], xs = [-28, 0, 28];
        const ons = [0, 1, 2].map((i) => !dead && bit(values[item.tags?.[i]?.key]));
        if (ons.some(Boolean)) {
          const mix = `rgb(${ons[0] ? 255 : 25},${ons[1] ? 255 : 25},${ons[2] ? 255 : 25})`;
          gSvg += so(0, -18, 13, mix, mix, 0, .35) + so(0, -18, 8, mix, mix, 2, .9);
        }
        cols.forEach((c, i) => {
          const on = ons[i];
          if (on) gSvg += so(xs[i], 6, 15, c, c, 0, .28);
          gSvg += so(xs[i], 6, 11, on ? c : SY_INK, on ? c : SY_BG, 2.6, on ? .85 : 1)
            + stxt(xs[i], 10, labs[i], 11, "middle", on ? "#fff" : SY_INK);
          if (canCtl) {
            gSvg += `<circle cx="${xs[i]}" cy="6" r="14" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(item.tags?.[i]?.name || labs[i])}</title></circle>`;
          }
        });
      } else if (kind === "tower") {
        const cols = ["#ef4444", "#facc15", "#22c55e"], xs = [-31, -9, 13];
        cols.forEach((c, i) => {
          const on = !dead && bit(values[item.tags?.[i]?.key]);
          if (on) gSvg += so(xs[i], 0, 14, c, c, 0, .3);
          gSvg += so(xs[i], 0, 9.5, on ? c : SY_INK, on ? c : SY_BG, 2.4, on ? .85 : 1)
            + sl(`M${xs[i] - 6} -6L${xs[i] + 6} 6M${xs[i] + 6} -6L${xs[i] - 6} 6`, on ? "#0f172a" : SY_INK, 1.8);
          if (canCtl) {
            gSvg += `<circle cx="${xs[i]}" cy="0" r="12" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(item.tags?.[i]?.name || "")}</title></circle>`;
          }
        });
        const bz = !dead && bit(values[item.tags?.[3]?.key]);
        gSvg += `<g transform="translate(34 2)">`
          + `<path d="M-9 8A9 9 0 0 1 9 8Z" fill="${bz ? C_AMB : SY_BG}" stroke="${bz ? C_ORG : SY_INK}" stroke-width="2.4"/>`
          + (bz ? `<g class="sim-waves">${sl("M-6 -5L-9 -10M0 -4V-11M6 -5L9 -10", C_ORG, 2.4)}</g>` : sl("M-5 -5L-7 -9M0 -4V-9M5 -5L7 -9", SY_ACC, 1.8))
          + `</g>`;
        if (canCtl) {
          gSvg += `<circle cx="34" cy="0" r="13" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:3"><title>${esc(item.tags?.[3]?.name || "Buzzer")}</title></circle>`;
        }
      } else {
        // NeoPixel WS2812B
        const on = !dead && bit(values[`__sim:${uid}:on`]);
        const hue = num(values[`__sim:${uid}:hue`], 210);
        for (let i = 0; i < 5; i++) {
          const x = -32 + i * 16, c = hslToHex(hue + i * 36);
          if (on) gSvg += so(x, 0, 10, c, c, 0, .3);
          gSvg += so(x, 0, 6.5, on ? c : SY_INK, on ? c : SY_BG, 2.2, on ? .95 : 1);
        }
        if (canCtl) {
          gSvg += `<rect x="-42" y="-20" width="84" height="40" rx="6" fill="transparent" class="sim-ctl-hit" data-sim-act="neopixel:${esc(uid)}" data-sim-wheel="neopixel:${esc(uid)}"><title>${esc($t("คลิกเพื่อเปิด/ปิด · หมุนลูกกลิ้งเปลี่ยนสี"))}</title></rect>`;
        }
      }
    } else if (gName === "relay") {
      const count = kind === "relay2" ? 2 : kind === "relay4" ? 4 : kind === "relay8" ? 8 : 1;
      if (count === 1) {
        const col = on0 ? C_AMB : SY_INK, swCol = on0 ? C_GRN : SY_INK;
        gSvg += sbox(-40, -13, 30, 26, 2, col, on0 ? C_AMB : SY_BG, on0 ? .35 : 1)
          + `<path d="M-10 0H5" fill="none" stroke="${on0 ? C_AMB : SY_ACC}" stroke-width="${on0 ? 2.8 : 2}" stroke-dasharray="4 3"/>`
          + sl("M6 14V4M6 -28V-18M22 14V4M22 -28V-18", swCol, 2.6);
        if (on0) {
          // Contacts snap vertically CLOSED!
          gSvg += sl("M6 4V-18M22 4V-18", C_GRN, 3.2) + so(6, -18, 2.6, C_GRN, C_GRN, 1) + so(22, -18, 2.6, C_GRN, C_GRN, 1);
        } else {
          gSvg += sl("M6 4L-3 -16M22 4L13 -16", SY_INK, 2.6);
        }
      } else {
        // Multi-channel relay (2, 4, or 8): individual live coil + snapping contact cells!
        const cols = count === 8 ? 4 : count, rows = count === 8 ? 2 : 1;
        const spanW = Math.min((sym.w || 124) - 24, count === 8 ? 280 : count === 4 ? 176 : 108);
        const cellW = spanW / cols, cellH = rows === 2 ? 32 : 54;
        const x0 = -spanW / 2, y0 = rows === 2 ? -32 : -27;
        for (let i = 0; i < count; i++) {
          const on = !dead && bit(values[item.tags?.[i]?.key]);
          const rx = x0 + (i % cols) * cellW, ry = y0 + ((i / cols) | 0) * cellH;
          const mcx = rx + cellW / 2, mcy = ry + cellH / 2;
          const cCoil = on ? C_AMB : SY_INK, cSw = on ? C_GRN : SY_INK;
          gSvg += sbox(rx + 2, ry + 2, cellW - 4, cellH - 4, 3, on ? C_AMB : "#94a3b8", on ? C_AMB : SY_BG, on ? .16 : 1)
            + sbox(mcx - 14, mcy - 8, 12, 16, 1.5, cCoil, on ? C_AMB : SY_BG, on ? .45 : 1)
            + sl(`M${n(mcx + 9)} ${n(mcy + 10)}V${n(mcy + 5)}M${n(mcx + 9)} ${n(mcy - 10)}V${n(mcy - 5)}`, cSw, 2)
            + (on ? sl(`M${n(mcx + 9)} ${n(mcy + 5)}V${n(mcy - 5)}`, C_GRN, 2.8) : sl(`M${n(mcx + 9)} ${n(mcy + 5)}L${n(mcx + 3)} ${n(mcy - 5)}`, SY_INK, 2))
            + stxt(mcx - 8, mcy + 3.5, String(i + 1), 9.5, "middle", on ? "#92400e" : SY_INK);
          if (canCtl) {
            gSvg += `<rect x="${n(rx + 1)}" y="${n(ry + 1)}" width="${n(cellW - 2)}" height="${n(cellH - 2)}" rx="3" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:${i}"><title>${esc(item.tags?.[i]?.name || `K${i + 1}`)}</title></rect>`;
          }
        }
      }
    } else if (gName === "ssr") {
      const ledC = on0 ? "#ef4444" : SY_INK, outC = on0 ? C_AMB : SY_INK;
      gSvg += sl("M-34 -14V14M-42 8H-26", ledC, 2.8)
        + `<path d="M-42 -8H-26L-34 8Z" fill="${on0 ? "#ef4444" : SY_BG}" stroke="${ledC}" stroke-width="2.8"/>`
        + srays(-20, 4, on0 ? C_AMB : SY_ACC, on0 ? 3 : 2.2)
        + sbox(8, -18, 30, 36, 2, outC, on0 ? C_AMB : SY_BG, on0 ? .35 : 1)
        + stxt(23, 7, "~", 22, "middle", on0 ? "#92400e" : SY_INK);
    } else if (gName === "fet") {
      const col = on0 ? C_AMB : SY_INK, chCol = on0 ? C_GRN : SY_INK;
      gSvg += sl("M-36 10H-14M-14 -14V18", col, on0 ? 3.5 : 3)
        + sl("M-6 -16V-6M-6 -2V8M-6 12V20", chCol, on0 ? 3.5 : 3)
        + sl("M-6 -11H16V-30M-6 16H16V30M-6 3H16V16", chCol, on0 ? 3.6 : 3)
        + sf("M-4 3L6 -2V8Z", chCol);
      if (on0) gSvg += sl("M-6 -14V18", C_GRN, 2.2);
    } else if (gName === "horn") {
      const col = on0 ? C_ORG : SY_INK;
      gSvg += `<path d="M-22 20A22 22 0 0 1 22 20Z" fill="${on0 ? C_AMB : SY_BG}" fill-opacity="${on0 ? .45 : 1}" stroke="${col}" stroke-width="3"/>`;
      if (on0) {
        gSvg += `<g class="sim-waves">${sl("M-14 -12L-20 -24M0 -10V-24M14 -12L20 -24", C_ORG, 3.2)}${sl("M-20 -18A26 26 0 0 1 20 -18", C_AMB, 2.4)}</g>`;
      } else {
        gSvg += sl("M-14 -14L-18 -22M0 -10V-20M14 -14L18 -22", SY_ACC, 2.4);
      }
    }

    // ---- 3. Valves, Motors, Fans, Drives ----
    else if (gName === "valve") {
      const dual = isPlc && kind === "valve" && item.variant === "dual";
      const aOn = !dead && bit(values[item.tags?.[0]?.key]);
      const bOn = !dead && dual && bit(values[item.tags?.[1]?.key]);
      const any = aOn || bOn;
      const flCol = kind === "valve_water" ? C_CYN : "#38bdf8";
      gSvg += `<path d="M-30 0V26L30 0V26Z" fill="${any ? flCol : SY_BG}" fill-opacity="${any ? .42 : 1}" stroke="${any ? C_CYN : SY_INK}" stroke-width="3" stroke-linejoin="round"/>`
        + sl("M0 13V-6", any ? C_AMB : SY_INK, 3);
      if (dual) {
        gSvg += sbox(-34, -30, 30, 24, 2, aOn ? C_AMB : SY_INK, aOn ? C_AMB : SY_BG, aOn ? .42 : 1)
          + sl("M-34 -6L-4 -30", aOn ? "#92400e" : SY_INK, 2.4) + stxt(-19, -14, "A", 11, "middle", aOn ? "#92400e" : SY_INK)
          + sbox(4, -30, 30, 24, 2, bOn ? C_CYN : SY_INK, bOn ? C_CYN : SY_BG, bOn ? .42 : 1)
          + sl("M4 -6L34 -30", bOn ? "#075985" : SY_INK, 2.4) + stxt(19, -14, "B", 11, "middle", bOn ? "#075985" : SY_INK);
        if (canCtl) {
          gSvg += `<rect x="-36" y="-32" width="34" height="28" rx="3" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:0"><title>SOL A</title></rect>`
            + `<rect x="2" y="-32" width="34" height="28" rx="3" fill="transparent" class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:1"><title>SOL B</title></rect>`;
        }
      } else {
        gSvg += sbox(-16, -30, 32, 24, 2, aOn ? C_AMB : SY_INK, aOn ? C_AMB : SY_BG, aOn ? .42 : 1)
          + sl("M-16 -6L16 -30", aOn ? "#92400e" : SY_INK, 2.6);
      }
    } else if (gName === "valvep") {
      const pos = dead ? 0 : clamp(st.kin?.pos ?? numOf(k0, 0), 0, 100);
      const frac = pos / 100;
      const openCol = frac > 0.02 ? C_CYN : SY_INK;
      gSvg += `<path d="M-30 0V26L30 0V26Z" fill="${C_CYN}" fill-opacity="${n(0.08 + frac * 0.55)}" stroke="${openCol}" stroke-width="3" stroke-linejoin="round"/>`
        + sl(`M0 13V${n(-6 - frac * 4)}`, openCol, 3)
        + `<path d="M-20 -6A20 20 0 0 1 20 -6Z" fill="${C_CYN}" fill-opacity="${n(0.08 + frac * 0.5)}" stroke="${openCol}" stroke-width="3"/>`
        + stxt(0, -10, `${Math.round(pos)}%`, 10, "middle", frac > 0.3 ? "#075985" : SY_INK);
      if (canCtl) {
        const barX = (gx - 38) * k, barW = 76 * k;
        gSvg += `<rect x="-40" y="-30" width="80" height="60" rx="6" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="scrub:${esc(uid)}:${esc(k0)}:${n(barX)}:${n(barW)}" data-sim-wheel="scrub:${esc(uid)}:${esc(k0)}"><title>${esc($t("ลากเพื่อปรับตำแหน่งวาล์ว 0–100%"))}</title></rect>`;
      }
    } else if (gName === "motor") {
      if (!isPlc && kind === "servo") {
        const ang = dead ? 90 : clamp(st.kin?.angle ?? num(values[`__sim:${uid}:angle`], 90), 0, 180);
        const rot = ang - 90;
        gSvg += so(0, 0, 28, SY_INK, SY_BG, 3)
          + sl(arcPath(0, 0, 22, -90, 90), "#cbd5e1", 3)
          + sl(arcPath(0, 0, 22, -90, rot), C_CYN, 4)
          + `<g transform="rotate(${n(rot)})">${sl("M0 2V-22", C_ORG, 4)}${so(0, -20, 3, C_ORG, C_ORG, 1)}</g>`
          + so(0, 0, 4.5, C_CYN, C_CYN, 1)
          + stxt(0, 16, `${Math.round(ang)}°`, 11, "middle", C_CYN);
        if (canCtl) {
          gSvg += `<circle cx="0" cy="0" r="32" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="servo:${esc(uid)}" data-sim-wheel="servo:${esc(uid)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งปรับมุมเซอร์โว 0–180°"))}</title></circle>`;
        }
      } else {
        // PLC servo motor / generic motor
        const rot = st.kin?.rotor || 0;
        gSvg += so(0, 0, 28, active ? C_GRN : SY_INK, active ? C_GRN : SY_BG, 3, active ? .14 : 1);
        if (active) {
          gSvg += `<g transform="rotate(${n(rot)})">${sl("M0 -24A24 24 0 0 1 21 -12", C_GRN, 3.5)}${sf("M24 -10L17 -16L24 -18Z", C_GRN)}${sl("M0 24A24 24 0 0 1 -21 12", C_GRN, 3.5)}</g>`;
        }
        gSvg += stxt(0, 8, sym.arg || "M", 22, "middle", active ? C_GRN : SY_INK);
      }
    } else if (gName === "fan") {
      const rot = active ? (st.kin?.rotor || 0) : 0;
      const col = active ? C_CYN : SY_INK;
      gSvg += so(0, 0, 28, col, active ? C_CYN : SY_BG, 3, active ? .1 : 1)
        + `<g transform="rotate(${n(rot)})">`
        + sf("M0 0C-16 -6 -18 -20 -6 -23C0 -18 2 -8 0 0ZM0 0C16 6 18 20 6 23C0 18 -2 8 0 0Z", col)
        + sf("M0 0C6 -16 20 -18 23 -6C18 0 8 2 0 0ZM0 0C-6 16 -20 18 -23 6C-18 0 -8 -2 0 0Z", col, .7)
        + so(0, 0, 4, SY_BG, SY_BG, 1) + `</g>`;
    } else if (gName === "drive") {
      const lines = st.displayLines || ["0.0", "STOP"];
      const hz = dead ? 0 : Math.abs(st.kin?.hz || 0);
      const run = !dead && hz > 0.2;
      const rev = (st.kin?.hz || 0) < -0.1;
      const outCol = plcState?.fault ? C_RED : run ? (rev ? C_AMB : C_GRN) : SY_ACC;
      const hasBtns = canCtl && isPlc && kind === "vfd" && item.tags?.length >= 2;
      const topY = hasBtns ? -32 : -26, boxH = hasBtns ? 48 : 52;
      gSvg += sbox(-36, topY, 72, boxH, 2, run ? outCol : SY_INK, SY_BG)
        + (run ? sf(`M-36 ${topY + boxH}L36 ${topY}V${topY + boxH}Z`, outCol, .16) : "")
        + sl(`M-36 ${topY + boxH}L36 ${topY}`, SY_INK, 2.4)
        + stxt(-20, topY + 18, "~", 20, "middle", SY_INK)
        + stxt(12, topY + boxH - 16, `${lines[0]}`, 13, "middle", outCol)
        + stxt(16, topY + boxH - 4, run ? (rev ? "REV" : "FWD") : "Hz", 9, "middle", outCol);
      if (hasBtns) {
        const fOn = bit(values[item.tags[0].key]), rOn = bit(values[item.tags[1].key]);
        gSvg += `<g class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:0"><title>FWD (STF)</title><rect x="-36" y="21" width="34" height="16" rx="3" fill="${fOn ? "#15803d" : "#1e293b"}" stroke="${fOn ? "#fff" : "#94a3b8"}" stroke-width="1.2"/><text x="-19" y="32" font-size="9.5" font-weight="700" text-anchor="middle" fill="#fff">FWD</text></g>`
          + `<g class="sim-ctl-hit" data-sim-act="ch:${esc(uid)}:1"><title>REV (STR)</title><rect x="2" y="21" width="34" height="16" rx="3" fill="${rOn ? "#d97706" : "#1e293b"}" stroke="${rOn ? "#fff" : "#94a3b8"}" stroke-width="1.2"/><text x="19" y="32" font-size="9.5" font-weight="700" text-anchor="middle" fill="#fff">REV</text></g>`;
      }
    } else if (gName === "driver") {
      if (!isPlc && kind === "l298n") {
        const sA = dead ? 0 : (st.kin?.speedA || 0), sB = dead ? 0 : (st.kin?.speedB || 0);
        const drawM = (mx, spd, rot, lab, prop) => {
          const on = Math.abs(spd) > 1, col = on ? (spd < 0 ? C_AMB : C_CYN) : SY_INK;
          let m = so(mx, 0, 18, col, on ? col : SY_BG, 2.6, on ? .15 : 1);
          if (on) m += `<g transform="rotate(${n(rot)} ${mx} 0)">${sl(`M${mx} -14V14M${mx - 14} 0H${mx + 14}`, col, 2.2)}</g>`;
          m += so(mx, 0, 9, col, SY_BG, 1.8) + stxt(mx, 4.5, lab, 12, "middle", col);
          if (canCtl) m += `<circle cx="${mx}" cy="0" r="20" fill="transparent" class="sim-ctl-hit" data-sim-act="motor:${esc(uid)}:${prop}"><title>${esc(prop === "speedA" ? $t("คลิกสลับเดินหน้า/หยุด/ถอยหลัง มอเตอร์ A") : $t("คลิกสลับเดินหน้า/หยุด/ถอยหลัง มอเตอร์ B"))}</title></circle>`;
          return m;
        };
        gSvg += drawM(-22, sA, st.kin?.rotorA || 0, "A", "speedA") + drawM(22, sB, st.kin?.rotorB || 0, "B", "speedB");
      } else {
        const run = active, rot = st.kin?.rotor || 0;
        const col = run ? C_GRN : SY_INK;
        gSvg += sbox(-40, -22, 38, 44, 2, col, run ? C_GRN : SY_BG, run ? .14 : 1)
          + sl("M-2 -8H10M-2 8H10", col, 2.5)
          + sl("M-32 8H-24V-8H-16V8H-8", run ? C_GRN : SY_ACC, run ? 3 : 2.4)
          + so(24, 0, 16, col, run ? C_GRN : SY_BG, 2.6, run ? .16 : 1);
        if (run) gSvg += `<g transform="rotate(${n(rot)} 24 0)">${sl("M24 -13V13M11 0H37", C_GRN, 2)}</g>`;
        gSvg += so(24, 0, 8, col, SY_BG, 1.6) + stxt(24, 4.5, "M", 12, "middle", col);
        if (canCtl && !isPlc) {
          gSvg += `<rect x="-42" y="-26" width="84" height="52" rx="6" fill="transparent" class="sim-ctl-hit" data-sim-act="step:${esc(uid)}"><title>${esc($t("คลิกเปิด/หยุดสเต็ปเปอร์"))}</title></rect>`;
        }
      }
    }

    // ---- 4. Interactive Controls: Potentiometer, Encoder, Joystick, Keypad ----
    else if (gName === "pot") {
      const pct = dead ? 50 : clamp(numOf(k0, 50), 0, 100);
      const wx = -26 + (pct / 100) * 52;
      gSvg += sbox(-30, -9, 60, 18, 1, SY_INK, SY_BG)
        + `<rect x="-28.5" y="-7.5" width="${n(Math.max(2, (pct / 100) * 57))}" height="15" fill="${C_CYN}" fill-opacity=".35"/>`
        + sl("M-46 0H-30M30 0H46", SY_INK, 3)
        + sl(`M${n(wx)} 30V13M${n(wx - 6)} 19L${n(wx)} 10L${n(wx + 6)} 19`, C_CYN, 3.2);
      if (canCtl) {
        gSvg += `<rect x="-44" y="-22" width="88" height="56" rx="6" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="dial:${esc(uid)}" data-sim-wheel="dial:${esc(uid)}"><title>${esc($t("ลากซ้าย-ขวา หรือหมุนลูกกลิ้งเพื่อหมุนปุ่ม"))}</title></rect>`;
      }
    } else if (gName === "enc") {
      const steps = dead ? 0 : Math.round(isPlc ? (st.kin?.steps || 0) : numOf(k0, 0));
      const deg = (steps * 18) % 360;
      const col = active ? C_GRN : SY_INK;
      gSvg += so(0, 0, 26, col, active ? C_GRN : SY_BG, 3, active ? .1 : 1)
        + `<g transform="rotate(${n(deg)})">`
        + sl("M0 -25V-15M0 25V17M-25 0H-17M25 0H17M-18 -18L-12 -12M18 18L12 12M18 -18L12 -12M-18 18L-12 12", SY_INK, 2.4)
        + sl("M0 0V-23", C_CYN, 4) + so(0, -21, 3.5, C_CYN, C_CYN, 1) + `</g>`
        + so(0, 0, 5, C_CYN, SY_BG, 2.5);
      if (canCtl) {
        gSvg += `<circle cx="0" cy="0" r="32" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="enc:${esc(uid)}" data-sim-wheel="enc:${esc(uid)}"><title>${esc(isPlc ? $t("ลากหรือหมุนลูกกลิ้งส่งพัลส์ A/B/Z") : $t("ลากหรือหมุนลูกกลิ้งเพื่อหมุนเอนโค้ดเดอร์"))}</title></circle>`;
      }
    } else if (gName === "stick") {
      const jx = dead ? 50 : clamp(numOf(item.tags?.[0]?.key, 50), 0, 100);
      const jy = dead ? 50 : clamp(numOf(item.tags?.[1]?.key, 50), 0, 100);
      const sw = !dead && bit(values[item.tags?.[2]?.key]);
      const ox = ((jx - 50) / 50) * 20, oy = ((50 - jy) / 50) * 20;
      gSvg += so(0, 0, 26, SY_INK, SY_BG, 2.8)
        + sl("M-22 0H22M0 -22V22", "#cbd5e1", 1.8)
        + sl(`M0 0L${n(ox)} ${n(oy)}`, sw ? C_GRN : C_CYN, 4.5)
        + so(ox, oy, 8.5, SY_INK, sw ? C_GRN : C_CYN, 2.4);
      if (canCtl) {
        gSvg += `<circle cx="0" cy="0" r="30" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="joy:${esc(uid)}:${n(gx * k)}:${n(gy * k)}:${n(26 * k)}"><title>${esc($t("ลากจอยสติก 2 แกน (กด Shift ค้างเพื่อค้างตำแหน่ง) · คลิกเพื่อกดปุ่ม SW"))}</title></circle>`;
      }
    } else if (gName === "keys") {
      const curKey = dead ? 0 : Math.round(numOf(k0, 0));
      const flash = st.keyFlash || 0;
      for (let i = 0; i < 16; i++) {
        const colI = i % 4, rowI = (i / 4) | 0, idx = i + 1;
        const x = -40 + colI * 20.5, y = -32 + rowI * 16.5;
        const actK = !dead && (flash === idx || curKey === idx);
        gSvg += sbox(x, y, 18, 14, 2.5, actK ? C_GRN : SY_INK, actK ? C_GRN : SY_BG, actK ? .38 : 1)
          + stxt(x + 9, y + 10.5, KEYPAD_KEYS[i], 10, "middle", actK ? "#14532d" : SY_INK);
        if (canCtl) {
          gSvg += `<rect x="${n(x)}" y="${n(y)}" width="18" height="14" rx="2.5" fill="transparent" class="sim-ctl-hit" data-sim-act="key:${esc(uid)}:${idx}"><title>${esc($t`กดปุ่ม ${KEYPAD_KEYS[i]}`)}</title></rect>`;
        }
      }
    }

    // ---- 5. Thermal, Environmental, Optical, Electrical & Position Sensors ----
    else if (gName === "thermo") {
      const f = fracOf(k0, 0.35), col = heatCol(f), hBar = 4 + f * 30;
      gSvg += sl("M-5 8V-24A5 5 0 0 1 5 -24V8A12 12 0 1 1 -5 8Z", SY_INK, 2.8)
        + so(0, 16, 8, col, col, 0, .9)
        + sl(`M0 16V${n(10 - hBar)}`, col, 5.5)
        + sl("M12 -22H20M12 -12H20M12 -2H20", SY_INK, 2.2);
      wantScrub = true;
    } else if (gName === "thermohum") {
      const ft = fracOf(item.tags?.[0]?.key, 0.35), fh = fracOf(item.tags?.[1]?.key, 0.55);
      const tCol = heatCol(ft), hBar = 4 + ft * 30;
      gSvg += `<g transform="translate(-16 0)">`
        + sl("M-5 8V-24A5 5 0 0 1 5 -24V8A12 12 0 1 1 -5 8Z", SY_INK, 2.6)
        + so(0, 16, 7.5, tCol, tCol, 0, .9) + sl(`M0 16V${n(10 - hBar)}`, tCol, 5)
        + sl("M10 -20H16M10 -10H16M10 0H16", SY_INK, 2) + `</g>`;
      const dropY = 17 - fh * 34;
      gSvg += `<g transform="translate(24 4)">`
        + `<path d="M0 -20C8 -8 12 -2 12 5A12 12 0 0 1 -12 5C-12 -2 -8 -8 0 -20Z" fill="${C_CYN}" fill-opacity="${n(0.12 + fh * 0.65)}" stroke="${C_CYN}" stroke-width="2.6"/>`
        + sl(`M-9 ${n(Math.max(-8, dropY))}H9`, "#0369a1", 2) + `</g>`;
      wantScrub = true;
    } else if (gName === "ntc" || gName === "rtd" || gName === "res") {
      const f = fracOf(k0, 0.35), col = heatCol(f);
      gSvg += sl("M-46 0H-24M24 0H46", SY_INK, 3)
        + sbox(-24, -9, 48, 18, 1, SY_INK, SY_BG)
        + `<rect x="-22.5" y="-7.5" width="${n(Math.max(3, f * 45))}" height="15" fill="${col}" fill-opacity=".55"/>`;
      if (gName !== "res") {
        gSvg += sl("M-28 20H-18L18 -20", col, 2.8) + stxt(34, -10, gName === "ntc" ? "-t°" : "+t°", 13, "middle", col);
      }
      wantScrub = true;
    } else if (gName === "tc") {
      const f = fracOf(k0, 0.4), col = heatCol(f);
      gSvg += sl("M-46 0H-10L0 12L10 0H46", col, 3.2) + so(0, 12, 4.5, col, col, 1) + stxt(0, -10, "TC", 14, "middle", col);
      wantScrub = true;
    } else if (gName === "drop") {
      const f = fracOf(k0, 0.5);
      const fillTop = 24 - f * 48;
      gSvg += `<path d="M0 -28C12 -10 18 -2 18 8A18 18 0 0 1 -18 8C-18 -2 -12 -10 0 -28Z" fill="${C_CYN}" fill-opacity="${n(0.1 + f * 0.65)}" stroke="${C_CYN}" stroke-width="3"/>`
        + sl(`M${n(-13 * Math.max(.3, 1 - Math.abs(fillTop) / 30))} ${n(clamp(fillTop, -14, 20))}H${n(13 * Math.max(.3, 1 - Math.abs(fillTop) / 30))}`, "#0369a1", 2.5)
        + sl("M-8 10A9 9 0 0 0 0 18", "#e0f2fe", 2.2);
      wantScrub = true;
    } else if (gName === "level") {
      const f = fracOf(k0, 0.45), wy = 22 - f * 40;
      gSvg += `<path d="M-23 ${n(wy)}C-15 ${n(wy - 4)} -7 ${n(wy + 4)} 0 ${n(wy)}S15 ${n(wy - 4)} 23 ${n(wy)}V23H-23Z" fill="${C_CYN}" fill-opacity=".42"/>`
        + sl(`M-23 ${n(wy)}C-15 ${n(wy - 4)} -7 ${n(wy + 4)} 0 ${n(wy)}S15 ${n(wy - 4)} 23 ${n(wy)}`, C_CYN, 2.8)
        + sl("M-24 -24V24H24V-24", SY_INK, 3);
      wantScrub = true;
    } else if (gName === "scale") {
      const f = fracOf(k0, 0.25), deg = -72 + f * 144, col = f > 0.8 ? C_AMB : C_CYN;
      const rad = ((deg - 90) * Math.PI) / 180;
      gSvg += sl("M-34 16A36 36 0 0 1 34 16", "#cbd5e1", 4)
        + sl(arcPath(0, 16, 36, -72, deg), col, 4)
        + sl(`M0 16L${n(30 * Math.cos(rad))} ${n(16 + 30 * Math.sin(rad))}`, C_ORG, 3.2)
        + so(0, 16, 3.5, SY_INK, SY_INK, 1)
        + stxt(0, 32, sym.arg || sym.text || "", 13, "middle", SY_INK);
      wantScrub = m0?.tag?.type !== "bool";
    } else if (gName === "press0") {
      const f = fracOf(k0, 0.4), deg = -125 + f * 250, col = f > 0.8 ? C_RED : C_CYN;
      const rad = ((deg - 90) * Math.PI) / 180;
      gSvg += so(0, 0, 26, SY_INK, SY_BG, 2.8)
        + sl(arcPath(0, 0, 20, -125, 125), "#cbd5e1", 3)
        + sl(arcPath(0, 0, 20, -125, deg), col, 3.5)
        + sl(`M0 0L${n(17 * Math.cos(rad))} ${n(17 * Math.sin(rad))}`, C_ORG, 3)
        + so(0, 0, 3.5, SY_INK, SY_INK, 1);
      wantScrub = true;
    } else if (gName === "light") {
      const f = fracOf(k0, 0.5), rOut = 17 + f * 14, col = f > 0.15 ? C_YLW : "#94a3b8";
      if (f > 0.2) gSvg += so(0, 0, 14 + f * 10, "#fde047", "#fde047", 0, .28);
      gSvg += so(0, 0, 10, col, "#fde047", 2.6, 0.2 + f * 0.8);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        gSvg += sl(`M${n(14 * Math.cos(a))} ${n(14 * Math.sin(a))}L${n(rOut * Math.cos(a))} ${n(rOut * Math.sin(a))}`, col, 2.6);
      }
      wantScrub = true;
    } else if (gName === "gas") {
      const f = fracOf(k0, 0.2), col = f < 0.35 ? C_GRN : f < 0.7 ? C_AMB : C_RED;
      gSvg += `<path d="M-20 14A12 12 0 0 1 -18 -10A16 16 0 0 1 12 -14A13 13 0 0 1 20 14Z" fill="${col}" fill-opacity="${n(0.12 + f * 0.48)}" stroke="${col}" stroke-width="3"/>`
        + [[-8, 2], [4, -3], [10, 6], [-2, 8]].slice(0, 2 + Math.round(f * 2)).map(([x, y]) => so(x, y, 2.5 + f * 2, col, col, 0)).join("");
      wantScrub = true;
    } else if (gName === "wave") {
      const f = fracOf(k0, 0.4), wallX = 2 + f * 32;
      gSvg += sl("M-34 -16V16", SY_INK, 3.2)
        + sl("M-24 -10A16 16 0 0 1 -24 10", C_CYN, 2.6)
        + (wallX > 8 ? sl("M-14 -16A26 26 0 0 1 -14 16", C_CYN, 2.6) : "")
        + (wallX > 20 ? sl("M-4 -22A36 36 0 0 1 -4 22", C_CYN, 2.6) : "")
        + sl(`M${n(wallX)} -18V18`, f < 0.25 ? C_RED : SY_INK, 5);
      wantScrub = true;
    } else if (gName === "motion") {
      const col = on0 ? C_GRN : SY_ACC;
      if (on0) gSvg += sf("M-30 22L0 -18L30 22Z", C_GRN, .24);
      gSvg += sl("M-30 22L0 -18L30 22", on0 ? C_GRN : SY_INK, 3)
        + so(0, -18, 5, on0 ? C_GRN : SY_INK, on0 ? C_GRN : SY_BG, 2.6)
        + sl("M-12 10A18 18 0 0 1 12 10M-20 20A30 30 0 0 1 20 20", col, on0 ? 3.2 : 2.2);
    } else if (gName === "prox") {
      const col = on0 ? C_GRN : SY_INK;
      gSvg += `<path d="M0 -26L26 0L0 26L-26 0Z" fill="${on0 ? C_GRN : SY_BG}" fill-opacity="${on0 ? .32 : 1}" stroke="${col}" stroke-width="3"/>`
        + sl("M-12 -6H12M-12 6H12", on0 ? "#14532d" : SY_ACC, 3);
    } else if (gName === "photo") {
      const col = on0 ? C_GRN : SY_INK;
      gSvg += `<path d="M0 -26L26 0L0 26L-26 0Z" fill="${on0 ? C_GRN : SY_BG}" fill-opacity="${on0 ? .32 : 1}" stroke="${col}" stroke-width="3"/>`
        + srays(-12, 8, on0 ? C_GRN : SY_ACC, on0 ? 3 : 2.4);
      if (isPlc && kind === "fiber" && st.displayLines?.[0]) {
        gSvg += stxt(0, -10, st.displayLines[0], 10, "middle", on0 ? "#14532d" : SY_ACC);
      }
    } else if (gName === "curtain") {
      const ok = on0;
      const col = dead ? SY_INK : ok ? C_GRN : C_RED;
      gSvg += sl("M-30 -26V26M30 -26V26", SY_INK, 5);
      for (const y of [-18, -6, 6, 18]) {
        gSvg += `<path d="M-24 ${y}H24" fill="none" stroke="${col}" stroke-width="${ok ? 2.8 : 3}"${ok ? "" : ` stroke-dasharray="7 5"`}/>`;
      }
      if (!dead && !ok) {
        gSvg += so(0, 0, 12, C_RED, C_RED, 2, .9) + stxt(0, 5, "✕", 14, "middle", "#fff");
      }
    } else if (gName === "mic") {
      const f = fracOf(k0, 0.22), col = f > 0.7 ? C_RED : f > 0.4 ? C_AMB : C_GRN;
      const hFill = Math.max(2, f * 28);
      gSvg += sbox(-9, -28, 18, 32, 9, SY_INK, SY_BG)
        + `<rect x="-7" y="${n(2 - hFill)}" width="14" height="${n(hFill)}" rx="6" fill="${col}" fill-opacity=".8"/>`
        + sl("M-18 -4A18 18 0 0 0 18 -4M0 14V26M-10 26H10", SY_INK, 2.8);
      if (f > 0.45) gSvg += sl("M-24 -16A18 18 0 0 0 -24 2M24 -16A18 18 0 0 1 24 2", col, 2.4);
      wantScrub = true;
    } else if (gName === "flame") {
      const col = on0 ? C_ORG : "#c2410c";
      gSvg += `<path d="M0 26C-16 26 -18 8 -8 -4C-6 4 0 2 -2 -12C-1 -20 4 -26 8 -28C8 -16 20 -6 18 10C16 22 8 26 0 26Z" fill="${on0 ? "#f97316" : "none"}" fill-opacity="${on0 ? .82 : 1}" stroke="${col}" stroke-width="3"/>`;
      if (on0) gSvg += sf("M0 22C-7 22 -8 12 -2 5C2 9 7 4 7 12C7 19 4 22 0 22Z", "#fde047", .92);
    } else if (gName === "hall") {
      const col = on0 ? C_GRN : SY_INK;
      gSvg += sbox(-22, -18, 44, 36, 2, col, on0 ? C_GRN : SY_BG, on0 ? .28 : 1)
        + stxt(0, 7, "H", 20, "middle", on0 ? "#14532d" : SY_ACC);
      if (on0) gSvg += sl("M-28 -12A16 16 0 0 0 -28 12M28 -12A16 16 0 0 1 28 12", C_CYN, 2.4);
    } else if (gName === "vib") {
      const col = on0 ? C_RED : SY_ACC;
      gSvg += sl(on0 ? "M-32 0L-24 -24L-14 24L-4 -28L6 28L16 -20L26 14L34 0" : "M-30 0L-22 -14L-12 14L-2 -18L8 16L18 -10L26 6L32 0", col, on0 ? 3.8 : 2.6);
    } else if (gName === "amp" || gName === "volt" || gName === "loop" || gName === "ph") {
      const f = fracOf(k0, 0.5);
      const col = gName === "ph" ? (numOf(k0, 7) < 6 ? C_RED : numOf(k0, 7) > 8 ? "#7c3aed" : C_GRN) : C_CYN;
      const deg1 = -135 + f * 270;
      if (gName === "amp" || gName === "volt") gSvg += sl("M-46 0H-25M25 0H46", SY_INK, 2.8);
      gSvg += so(0, 0, 26, SY_INK, SY_BG, 2.8)
        + sl(arcPath(0, 0, 21, -135, deg1), col, 4);
      if (gName === "loop") gSvg += stxt(0, -1, sym.arg || "4–20", 14, "middle", SY_INK) + stxt(0, 14, "mA", 11, "middle", col);
      else gSvg += stxt(0, 7, gName === "amp" ? "A" : gName === "volt" ? "V" : "pH", 19, "middle", col);
      wantScrub = true;
    } else if (gName === "ct") {
      const f = fracOf(k0, 0.25);
      gSvg += sl("M-36 -12A9 9 0 0 1 -18 -12A9 9 0 0 1 0 -12A9 9 0 0 1 18 -12A9 9 0 0 1 36 -12", SY_INK, 2.8)
        + sl("M-36 6H36", f > 0.05 ? C_AMB : SY_ACC, 3 + f * 3);
      wantScrub = true;
    } else if (gName === "power") {
      const wVal = isPlc ? (st.displayLines?.[2] || "0W") : `${Math.round(numOf("ac_w", numOf(k0, 0)))}W`;
      gSvg += sbox(-34, -22, 68, 44, 3, active || !dead ? C_AMB : SY_INK, "#0f172a")
        + stxt(0, -3, isPlc ? (st.displayLines?.[0] || "230V") : `${Math.round(numOf("ac_v", 228))}V`, 11, "middle", "#94a3b8")
        + stxt(0, 14, wVal, 15, "middle", "#4ade80");
      wantScrub = !isPlc;
    } else if (gName === "gout" || gName === "gin") {
      const col = on0 ? (gName === "gout" ? C_GRN : C_CYN) : SY_INK;
      if (gName === "gout") {
        gSvg += sbox(-32, -20, 44, 40, 6, col, on0 ? C_GRN : SY_BG, on0 ? .32 : 1)
          + stxt(-10, 6, on0 ? "ON" : "DO", 15, "middle", on0 ? "#14532d" : SY_INK)
          + sl("M12 0H34M26 -8L36 0L26 8", on0 ? C_GRN : SY_ACC, on0 ? 3.8 : 2.8);
      } else {
        gSvg += sl("M-36 0H-14M-22 -8L-12 0L-22 8", on0 ? C_CYN : SY_ACC, on0 ? 3.8 : 2.8)
          + sbox(-12, -20, 44, 40, 6, col, on0 ? C_CYN : SY_BG, on0 ? .32 : 1)
          + stxt(10, 6, on0 ? "HI" : "DI", 15, "middle", on0 ? "#0c4a6e" : SY_INK);
      }
    } else if (gName === "adc") {
      const f = fracOf(k0, 0.5);
      gSvg += `<path d="M-34 -20H10L32 0L10 20H-34Z" fill="${C_CYN}" fill-opacity="${n(0.1 + f * 0.35)}" stroke="${SY_INK}" stroke-width="2.8"/>`
        + stxt(-6, 7, "A/D", 16, "middle", C_CYN);
      wantScrub = true;
    } else if (gName === "load") {
      const f = fracOf(k0, 0.2), dyL = f * 5;
      gSvg += `<path d="M-28 18H28L20 ${n(-8 + dyL)}H-20Z" fill="${C_GRN}" fill-opacity="${n(0.12 + f * 0.45)}" stroke="${SY_INK}" stroke-width="2.8"/>`
        + sl(`M0 ${n(-8 + dyL)}V${n(-18 + dyL)}`, SY_INK, 2.8) + so(0, -23 + dyL, 5, C_GRN, SY_BG, 2.4);
      wantScrub = true;
    } else if (gName === "axes") {
      const ax = clamp(numOf("accel_x", 0), -2, 2), ay = clamp(numOf("accel_y", 0), -2, 2);
      const tilt = ax * 14, col = Math.abs(ax) > 0.3 || Math.abs(ay) > 0.3 ? C_AMB : C_CYN;
      gSvg += `<g transform="rotate(${n(tilt)} 0 8)">`
        + sl("M0 8V-26M0 8L26 22M0 8L-26 22", col, 3)
        + sf("M0 -32L5 -23H-5ZM32 26L22 24L26 17ZM-32 26L-22 24L-26 17Z", col) + `</g>`;
      wantScrub = true;
    } else if (gName === "sat") {
      const col = dead ? SY_INK : C_GRN;
      gSvg += so(0, 4, 16, col, col, 2.6, dead ? 0 : .14)
        + so(0, 4, 4.5, col, col, 1)
        + sl("M0 -24V-12M0 20V30M-28 4H-16M16 4H28", SY_INK, 2.6);
      wantScrub = true;
    }

    // ---- 6. Live Displays (OLED, LCD, TFT, e-Paper, TM1637, TempCtl, HMI) ----
    else if (gName === "disp" || gName === "seg" || gName === "hmi") {
      const lines = st.displayLines || [];
      if (dead) {
        gSvg += sbox(-40, -26, 80, 52, 3, "#64748b", "#0f172a")
          + sl("M-32 -18L32 18", C_RED, 2.4) + stxt(0, 5, "OFF", 13, "middle", "#94a3b8");
      } else if (gName === "seg") {
        gSvg += sbox(-38, -22, 76, 44, 3, SY_INK, "#180c0d");
        if (lines.length >= 2) {
          gSvg += stxt(0, -2, lines[0].slice(0, 6), 16, "middle", "#ef4444")
            + stxt(0, 15, lines[1].slice(0, 6), 13, "middle", "#22c55e");
        } else {
          gSvg += stxt(0, 8, (lines[0] || "0000").slice(0, 6), 20, "middle", "#ff3b30");
        }
      } else if (gName === "hmi") {
        const hdr = plcState?.fault ? "ALARM" : plcState?.running ? "RUN" : "READY";
        const hCol = plcState?.fault ? "#ef4444" : plcState?.running ? "#22c55e" : "#38bdf8";
        gSvg += sbox(-42, -28, 84, 56, 4, SY_INK, "#0c1526")
          + `<rect x="-40" y="-26" width="80" height="14" rx="2" fill="${hCol}" fill-opacity=".28"/>`
          + stxt(0, -15.5, hdr, 9.5, "middle", hCol)
          + lines.slice(0, 3).map((ln, i) => `<text x="-36" y="${-2 + i * 12}" font-size="9.5" font-weight="600" fill="#7dd3fc">${esc(ln.slice(0, 14))}</text>`).join("");
      } else {
        const isLcd = kind === "lcd1602" || kind === "lcd2004";
        const isEp = kind === "epaper";
        const bg = isLcd ? "#1d4ed8" : isEp ? "#eef0ea" : "#060c18";
        const fg = isLcd ? "#eff6ff" : isEp ? "#111827" : "#7dd3fc";
        const maxL = kind === "lcd1602" ? 2 : 3;
        gSvg += sbox(-40, -26, 80, 52, 3, SY_INK, bg)
          + lines.slice(0, maxL).map((ln, i) => `<text x="-35" y="${(maxL === 2 ? -5 : -10) + i * (maxL === 2 ? 20 : 15)}" font-size="${maxL === 2 ? 12 : 10}" font-weight="700" fill="${fg}">${esc(ln.slice(0, 13))}</text>`).join("");
      }
    }

    // ---- 7. Comms, Bus, RTC Clock, Expansion, PSU, Generic Chip ----
    else if (gName === "clock") {
      const sec = Math.floor((snap.elapsedMs || 0) / 1000);
      const aMin = ((sec * 6) % 360), aHr = ((sec * 0.5 + 300) % 360);
      gSvg += so(0, 0, 25, dead ? SY_INK : C_CYN, SY_BG, 2.8)
        + `<g transform="rotate(${n(aHr)})">${sl("M0 0V-12", SY_INK, 3.2)}</g>`
        + `<g transform="rotate(${n(aMin)})">${sl("M0 0V-18", C_CYN, 2.4)}</g>`
        + so(0, 0, 3, C_CYN, C_CYN, 1);
    } else if (gName === "psu") {
      const col = dead ? SY_INK : C_GRN;
      gSvg += sbox(-34, -24, 68, 48, 2, col, SY_BG)
        + sl("M-34 24L34 -24", SY_INK, 2.4)
        + stxt(-17, -5, "~", 22, "middle", SY_INK)
        + sl("M6 10H26M6 17H26", col, 3.4)
        + so(24, -14, 4, col, col, 1);
    } else if (gName === "bus") {
      const col = dead ? SY_INK : C_GRN;
      gSvg += sl("M-38 -12H38M-38 12H38", dead ? SY_ACC : C_CYN, 3)
        + sl("M-20 -12V12M20 -12V12", SY_INK, 2.4)
        + sbox(-24, -13, 48, 26, 3, col, SY_BG)
        + stxt(0, 6, sym.arg || sym.text || "BUS", 14, "middle", SY_INK)
        + so(18, -7, 3.2, col, col, 1);
    } else if (gName === "eth") {
      const col = dead ? SY_INK : C_GRN;
      gSvg += sbox(-18, -26, 36, 24, 2, col, col, dead ? 0 : .12)
        + sbox(-40, 8, 26, 18, 2, SY_INK, SY_BG)
        + sbox(14, 8, 26, 18, 2, SY_INK, SY_BG)
        + sl("M0 -2V2M-27 8V2H27V8", col, 3)
        + so(10, -18, 3.5, col, col, 1);
    } else if (gName === "radio") {
      const col = dead ? SY_ACC : C_GRN;
      gSvg += sl("M0 28V-8M-9 28H9", SY_INK, 3) + so(0, -12, 4.5, col, col, 1)
        + sl("M-12 -2A16 16 0 0 1 -12 -22M12 -2A16 16 0 0 0 12 -22M-21 5A28 28 0 0 1 -21 -29M21 5A28 28 0 0 0 21 -29", col, dead ? 2.2 : 3);
    } else if (gName === "card") {
      const col = dead ? SY_INK : C_GRN;
      gSvg += `<path d="M-20 -26H10L20 -16V26H-20Z" fill="${SY_BG}" stroke="${col}" stroke-width="3"/>`
        + sl("M-12 -26V-14M-4 -26V-14M4 -26V-14", C_AMB, 2.6)
        + so(10, 16, 4, col, col, 1);
    } else if (gName === "exp" || gName === "chip") {
      const col = dead ? SY_INK : C_GRN;
      gSvg += sbox(-26, -20, 52, 40, 3, col, SY_BG)
        + sl("M-38 -10H-26M-38 0H-26M-38 10H-26M26 -10H38M26 0H38M26 10H38", col, 2.6)
        + stxt(0, 6, sym.arg || sym.text || "IC", 14, "middle", SY_INK)
        + so(18, -12, 3.5, col, col, 1);
    } else {
      // Ultimate safe fallback (never empty)
      gSvg += sbox(-24, -18, 48, 36, 3, active ? C_GRN : SY_INK, SY_BG) + stxt(0, 6, sym.text || kind.slice(0, 4), 13, "middle", SY_INK);
    }

    // Direct drag/wheel scrubber overlay for analog sensors in Symbol look!
    if (wantScrub && canCtl && k0 && m0?.tag?.type !== "bool") {
      const barX = (gx - 38) * k, barW = 76 * k;
      gSvg += `<rect x="-42" y="-30" width="84" height="62" rx="6" fill="transparent" class="sim-ctl-hit sim-drag" data-sim-act="scrub:${esc(uid)}:${esc(k0)}:${n(barX)}:${n(barW)}" data-sim-wheel="scrub:${esc(uid)}:${esc(k0)}"><title>${esc($t("ลากหรือหมุนลูกกลิ้งเพื่อปรับค่าเซนเซอร์"))}</title></rect>`;
    }

    return `<g class="sim-sym-glyph${dead ? " dead" : ""}"${dead ? ` opacity=".42"` : ""} transform="scale(${k}) translate(${n(gx)} ${n(gy)})">${gSvg}</g>${extra}`;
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

      const inner = ctx.look === "symbol" && it.g?.sym
        ? drawLiveSymbol(p, it, st, ctx)
        : (isPlc ? drawPlcDevice(p, it, st, ctx) : drawBoardPart(p, it, st, ctx));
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
