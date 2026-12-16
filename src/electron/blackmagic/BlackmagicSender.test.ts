import { describe, expect, it } from "vitest"
import { BlackmagicSender } from "./BlackmagicSender"

describe("BlackmagicSender keying", () => {
    describe("resolveExternalKeying", () => {
        const both = { supportsExternalKeying: true, supportsInternalKeying: true }

        it("keeps the previous default: external when supported", () => {
            expect(BlackmagicSender.resolveExternalKeying(both, undefined)).toBe(true)
            expect(BlackmagicSender.resolveExternalKeying(undefined, undefined)).toBe(true)
            expect(BlackmagicSender.resolveExternalKeying({ supportsExternalKeying: false, supportsInternalKeying: true }, undefined)).toBe(false)
        })

        it("uses internal keying when chosen and supported", () => {
            expect(BlackmagicSender.resolveExternalKeying(both, false)).toBe(false)
        })

        it("falls back to the mode the device supports", () => {
            expect(BlackmagicSender.resolveExternalKeying({ supportsExternalKeying: true, supportsInternalKeying: false }, false)).toBe(true)
            expect(BlackmagicSender.resolveExternalKeying({ supportsExternalKeying: false, supportsInternalKeying: true }, true)).toBe(false)
        })
    })

    describe("convertVideoFrameFormat alpha", () => {
        const size = { width: 1, height: 1 }
        // premultiplied white at 50 % (as rendered by Chromium)
        const frame = () => Buffer.from([128, 128, 128, 128])

        it("sends premultiplied pixels unchanged", () => {
            BlackmagicSender.devicePixelMode = "BGRA"
            expect([...BlackmagicSender.convertVideoFrameFormat(frame(), "8-bit BGRA", size, undefined, false)]).toEqual([128, 128, 128, 128])
        })

        it("un-premultiplies for straight alpha", () => {
            BlackmagicSender.devicePixelMode = "BGRA"
            const out = BlackmagicSender.convertVideoFrameFormat(frame(), "8-bit BGRA", size, undefined, true)
            expect(out[3]).toBe(128)
            expect(out[0]).toBeGreaterThanOrEqual(254)
        })
    })
})
