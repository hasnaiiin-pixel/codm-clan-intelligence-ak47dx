#!/usr/bin/env node
// Test di coerenza metadati: NON sostituisce la compilazione reale con Node 26.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
assert.equal(pkg.engines?.node, '^22.0.0 || ^24.0.0 || ^26.0.0', 'package.json deve accettare Node 26');
assert.equal(lock.packages?.['']?.engines?.node, pkg.engines.node, 'package-lock.json non allineato');
assert.ok([22,24,26].includes(Number(process.versions.node.split('.')[0])), 'Versione Node fuori intervallo');
console.log(`OK FIX31J: vincoli package/lock allineati; Node corrente ${process.versions.node} (22/24/26).`);
