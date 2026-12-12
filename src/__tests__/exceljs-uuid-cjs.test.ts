// @vitest-environment node
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// exceljs est charge par Node (serverExternalPackages) et fait require('uuid').
// Un uuid sans entree CommonJS casse tout l'import/export Excel en production
// (ERR_REQUIRE_ESM), alors que typecheck, build et tests restent verts.
const depuisExceljs = createRequire(createRequire(import.meta.url).resolve('exceljs'));

describe('exceljs', () => {
  it('resout un uuid chargeable par require()', () => {
    expect(depuisExceljs.resolve('uuid')).toMatch(/[\\/]cjs[\\/]/);
  });
});
