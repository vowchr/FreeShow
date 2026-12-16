/*
 * bmd-keytest.js  –  Diagnose für getrennte Key/Fill-Ausgabe (DeckLink, externer Keyer)
 *
 * Läuft mit der installierten FreeShow-App (ohne eigenen Build):
 *   FreeShow beenden, dann im Terminal:
 *   ELECTRON_RUN_AS_NODE=1 /Applications/FreeShow.app/Contents/MacOS/FreeShow ~/Downloads/bmd-keytest.js
 *
 * Optionen:
 *   --device "Key/Fill"   Gerät per Name (Teilstring) oder Index wählen (Standard: "Key/Fill")
 *   --mode 1080p50        Display-Mode (Standard: 1080p50)
 *   --seconds 20          Dauer pro Test (Standard: 20)
 *   --macadam <pfad>      Pfad zum macadam-Modul, falls nicht automatisch gefunden
 *
 * Der Test gibt nur Testbilder aus und verändert keine Einstellungen der Karte.
 */
"use strict"
const path = require("path")
const fs = require("fs")

function arg(name, def) {
    const i = process.argv.indexOf("--" + name)
    return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : def
}
const DEVICE = arg("device", "Key/Fill")
const MODE = arg("mode", "1080p50")
const SECONDS = Number(arg("seconds", "20"))

function log(...a) {
    console.log("[KEYTEST]", ...a)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- macadam laden ----------
function loadMacadam() {
    const candidates = [
        arg("macadam"),
        "/Applications/FreeShow.app/Contents/Resources/app.asar/node_modules/macadam",
        "/Applications/FreeShow.app/Contents/Resources/app.asar.unpacked/node_modules/macadam",
        path.join(process.cwd(), "node_modules/macadam"),
        "macadam"
    ].filter(Boolean)
    for (const c of candidates) {
        try {
            const m = require(c)
            log("macadam geladen aus:", c)
            return m
        } catch (e) {
            log("macadam nicht ladbar aus", c, "->", String(e.message).split("\n")[0])
        }
    }
    throw new Error("macadam konnte nicht geladen werden (Option --macadam <pfad> verwenden)")
}

// ---------- Testbild ----------
// Fill: weiss (gerade/straight), Alpha:
//   oben links   : Kasten 100 % deckend
//   oben rechts  : Kasten 50 % deckend
//   unten        : Balken mit Verlauf 0 % -> 100 % (links -> rechts)
//   Rest         : 0 % (durchsichtig)
// Am ATEM sollte der Key-Eingang die Alpha-Form als Graustufen zeigen.
function makeFrame(width, height, order /* "BGRA" | "ARGB" */, premultiplied) {
    const buf = Buffer.alloc(width * height * 4)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let a = 0
            if (y > height * 0.1 && y < height * 0.4) {
                if (x > width * 0.05 && x < width * 0.45) a = 255
                else if (x > width * 0.55 && x < width * 0.95) a = 128
            } else if (y > height * 0.6 && y < height * 0.85 && x > width * 0.05 && x < width * 0.95) {
                a = Math.round(((x - width * 0.05) / (width * 0.9)) * 255)
            }
            // Fill-Farbe: weiss, im unteren Balken orange, damit man Fill und Key unterscheiden kann
            let r = 255, g = 255, b = 255
            if (y > height * 0.6) { r = 255; g = 140; b = 0 }
            if (premultiplied) { r = Math.round((r * a) / 255); g = Math.round((g * a) / 255); b = Math.round((b * a) / 255) }
            const i = (y * width + x) * 4
            if (order === "BGRA") { buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = a }
            else { buf[i] = a; buf[i + 1] = r; buf[i + 2] = g; buf[i + 3] = b }
        }
    }
    return buf
}

// ---------- Hauptablauf ----------
async function main() {
    log("Node", process.version, "| Plattform", process.platform, process.arch)
    const macadam = loadMacadam()

    // 1) Geräteinfo
    const info = macadam.getDeviceInfo()
    log("Gefundene Geräte:", info.length)
    info.forEach((d, i) => {
        log(`#${i} ${d.displayName || ""} | Modell: ${d.modelName} | externalKey: ${d.supportsExternalKeying} | internalKey: ${d.supportsInternalKeying} | HDKey: ${d.supportsHDKeying}`)
        const om = (d.outputDisplayModes || []).find((m) => m.name === MODE)
        log(`    Output ${MODE} Pixelformate: ${om ? JSON.stringify(om.videoModes) : "(Mode nicht gemeldet)"}`)
        const im = (d.inputDisplayModes || []).find((m) => m.name === MODE)
        log(`    Input  ${MODE} Pixelformate: ${im ? JSON.stringify(im.videoModes) : "(Mode nicht gemeldet)"}`)
    })

    let deviceIndex = /^\d+$/.test(DEVICE) ? Number(DEVICE) : info.findIndex((d) => (d.displayName || "").toLowerCase().includes(DEVICE.toLowerCase()))
    if (deviceIndex < 0 || !info[deviceIndex]) {
        log(`Gerät "${DEVICE}" nicht gefunden. Mit --device <Index> wählen.`)
        return
    }
    const dev = info[deviceIndex]
    log(`Verwende Gerät #${deviceIndex}: ${dev.displayName} (${dev.modelName})`)

    const displayMode = macadam["bmdModeHD" + MODE] ?? macadam.bmdModeHD1080p50
    const modeInfo = (dev.outputDisplayModes || []).find((m) => m.name === MODE) || { width: 1920, height: 1080 }
    const width = modeInfo.width || 1920
    const height = modeInfo.height || 1080

    const tests = [
        { name: "A: 8-bit BGRA OHNE Keying", fmt: "BGRA", keying: false, expect: "Fill zeigt Testbild (auf Schwarz), Key bleibt schwarz" },
        { name: "B: 8-bit BGRA MIT externem Keying (straight)", fmt: "BGRA", keying: true, premult: false, expect: "Fill auf SDI 3, Key (Graustufen) auf SDI 4" },
        { name: "C: 8-bit BGRA MIT externem Keying (premultiplied)", fmt: "BGRA", keying: true, premult: true, expect: "wie B, unterer Verlauf im Fill dunkler" },
        { name: "D: 8-bit ARGB MIT externem Keying (straight)", fmt: "ARGB", keying: true, premult: false, expect: "wie B" }
    ]

    for (const t of tests) {
        log("------------------------------------------------------------")
        log(`TEST ${t.name}`)
        log(`Erwartet: ${t.expect}`)
        const pixelFormat = t.fmt === "BGRA" ? macadam.bmdFormat8BitBGRA : macadam.bmdFormat8BitARGB
        const opts = { deviceIndex, displayMode, pixelFormat }
        if (t.keying) { opts.enableKeying = true; opts.isExternal = true }
        let pb
        try {
            pb = await macadam.playback(opts)
            log(`OK: playback gestartet | enableKeying=${pb.enableKeying} isExternal=${pb.isExternal} pixelFormat=${pb.pixelFormat} ${pb.width}x${pb.height}`)
        } catch (e) {
            log(`FEHLER beim Start: ${e && e.message ? e.message : e}`)
            continue
        }
        const frame = makeFrame(width, height, t.fmt, !!t.premult)
        const end = Date.now() + SECONDS * 1000
        let frames = 0, errors = 0, lastErr = ""
        log(`Gebe ${SECONDS} s lang aus. Jetzt bitte am ATEM-Multiview Key- und Fill-Eingang ansehen (Foto machen).`)
        while (Date.now() < end) {
            try { await pb.displayFrame(frame); frames++ } catch (e) { errors++; lastErr = String(e && e.message ? e.message : e) }
            await sleep(100)
        }
        log(`Ausgegeben: ${frames} Frames, Fehler: ${errors}${lastErr ? " (letzter: " + lastErr + ")" : ""}`)
        try { pb.stop() } catch (e) { log("stop() Fehler:", e.message) }
        await sleep(1500)
    }
    log("------------------------------------------------------------")
    log("Fertig. Bitte die komplette Terminal-Ausgabe und die Fotos schicken.")
}

main().then(() => process.exit(0), (e) => { log("ABBRUCH:", e && e.stack ? e.stack : e); process.exit(1) })
