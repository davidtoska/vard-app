#!/usr/bin/env node
// The vard-app command.
import { main } from "./cli.ts";

// Not process.exit: on Windows that ends Node in the middle of closing what a request used.
process.exitCode = await main(process.argv.slice(2));
