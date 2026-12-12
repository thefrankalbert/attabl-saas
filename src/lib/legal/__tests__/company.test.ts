import { describe, it, expect } from 'vitest';
import { COMPANY, emailFooterLine, filledCompanyFields } from '../company';

const VIDE = {
  legalName: '',
  legalForm: '',
  rccm: '',
  niu: '',
  headOffice: '',
  burkinaAddress: '',
};

describe('filledCompanyFields', () => {
  it('omet tous les champs vides: aucune ligne provisoire pour le public', () => {
    expect(filledCompanyFields(VIDE)).toEqual([]);
  });

  it('ne garde que les champs renseignes, dans l ordre, sans espaces', () => {
    const rows = filledCompanyFields({ ...VIDE, niu: ' M1234 ', legalName: 'ATTABL SARL' });
    expect(rows).toEqual([
      { key: 'legalName', value: 'ATTABL SARL' },
      { key: 'niu', value: 'M1234' },
    ]);
  });

  it('un champ fait d espaces compte comme vide', () => {
    expect(filledCompanyFields({ ...VIDE, rccm: '   ' })).toEqual([]);
  });
});

describe('COMPANY', () => {
  it('porte l identite de l editeur: nom, forme, registre, numero fiscal et siege', () => {
    expect(filledCompanyFields(COMPANY).map((f) => f.key)).toEqual([
      'legalName',
      'legalForm',
      'rccm',
      'niu',
      'headOffice',
    ]);
  });
});

describe('emailFooterLine', () => {
  it('sans identite renseignee: le nom du produit seul, ni forme juridique ni ville', () => {
    expect(emailFooterLine(VIDE)).toBe('ATTABL');
  });

  it('reprend la raison sociale et le siege renseignes', () => {
    expect(
      emailFooterLine({ ...VIDE, legalName: 'ATTABL SARL', headOffice: ' Yaounde, Cameroun ' }),
    ).toBe('ATTABL - ATTABL SARL - Yaounde, Cameroun');
  });
});
