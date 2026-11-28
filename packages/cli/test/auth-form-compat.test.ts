import { expect, test } from "bun:test"
import type { FormField as WireField, FormValue as WireValue } from "@aicraft/client"
import type { FormField as UtilField, FormValue as UtilValue } from "@aicraft/util/auth-form"

// The util mirror must stay structurally identical to the generated wire types:
// both directions must assign cleanly, so a field added or retyped on either
// side fails typecheck instead of drifting silently.
const wireToUtil = (value: WireField | WireValue): UtilField | UtilValue => value
const utilToWire = (value: UtilField | UtilValue): WireField | WireValue => value

test("auth-form mirrors the client wire types", () => {
  expect(wireToUtil).toBeFunction()
  expect(utilToWire).toBeFunction()
})
