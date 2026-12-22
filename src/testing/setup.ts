// The Vitest setup file. It runs before each test file.
// Modules that extend a Grayjay class, and the entry file that sets `source`, need the globals when they load.

import { beforeEach } from "vitest"
import { resetState } from "../plugin/state.ts"
import { installStub } from "./stub.ts"

installStub()

beforeEach(() => {
    resetState()
})
