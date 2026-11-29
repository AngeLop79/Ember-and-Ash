import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/orderDate.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports });

test("fulfillment dates are validated as calendar dates and formatted for Italy", () => {
  assert.equal(exports.isValidFulfillmentDate("2026-12-12"), true);
  assert.equal(exports.isValidFulfillmentDate("2026-02-29"), false);
  assert.equal(exports.isValidFulfillmentDate("2026-13-01"), false);
  assert.equal(exports.isValidFulfillmentDate("12/12/2026"), false);
  assert.equal(exports.formatFulfillmentDate("2026-12-12"), "12/12/2026");
});
