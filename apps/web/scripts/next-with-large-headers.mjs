#!/usr/bin/env node
/**
 * Next.js server actions send Next-Router-State-Tree plus cookies as headers.
 * Node's default ~16kb cap returns 431. Raise the limit before launching `next`.
 */
import { spawn } from "node:child_process"
import { createRequire } from "node:module"

const HEADER_FLAG = "--max-http-header-size=131072"
const require = createRequire(`${process.cwd()}/package.json`)

let nextBin
try {
  nextBin = require.resolve("next/dist/bin/next")
} catch {
  console.error("next is not installed in this package")
  process.exit(1)
}

const child = spawn(
  process.execPath,
  [HEADER_FLAG, nextBin, ...process.argv.slice(2)],
  { stdio: "inherit", env: process.env },
)

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 1)
})
