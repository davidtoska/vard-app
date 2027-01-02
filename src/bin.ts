#!/usr/bin/env node
// The vard-app command.
import { main } from "./cli.ts";

process.exit(await main(process.argv.slice(2)));
