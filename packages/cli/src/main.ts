#!/usr/bin/env node
import { guardPipes, realIo } from "./io.js"
import { run } from "./run.js"

guardPipes(process, (code) => process.exit(code))
process.exitCode = await run(process.argv.slice(2), realIo())
