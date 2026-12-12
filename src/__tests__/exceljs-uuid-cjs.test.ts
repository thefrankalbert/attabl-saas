// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// En production exceljs est charge par Node (serverExternalPackages) sans
// require() d'ESM. Une dependance ESM seule (uuid 12+) casse alors tout
// l'import/export Excel (ERR_REQUIRE_ESM) alors que typecheck et build restent
// verts. Le drapeau reproduit ce runtime dans un processus Node separe.
const ALLER_RETOUR = `
const ExcelJS = require('exceljs');
const classeur = new ExcelJS.Workbook();
classeur.addWorksheet('Carte').addRow(['Plat']);
classeur.xlsx.writeBuffer()
  .then((octets) => new ExcelJS.Workbook().xlsx.load(octets))
  .then((relu) => process.stdout.write(String(relu.getWorksheet('Carte').getCell('A1').value)));
`;

describe('exceljs', () => {
  it("se charge, ecrit et relit un classeur sans require() d'ESM", () => {
    const sortie = execFileSync(
      process.execPath,
      ['--no-experimental-require-module', '-e', ALLER_RETOUR],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    expect(sortie).toBe('Plat');
  });
});
