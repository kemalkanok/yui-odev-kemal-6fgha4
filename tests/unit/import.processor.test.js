const {
  isValidTurkishId,
  isValidEmail,
  validateCustomerRow,
} = require('../../src/services/import.processor');


function makeValidTckn(firstNine = '123456789') {
  const d = firstNine.split('').map(Number);
  const oddSum = d[0] + d[2] + d[4] + d[6] + d[8];
  const evenSum = d[1] + d[3] + d[5] + d[7];
  const d10 = (((oddSum * 7 - evenSum) % 10) + 10) % 10;
  const d11 = (d.reduce((a, b) => a + b, 0) + d10) % 10;
  return `${firstNine}${d10}${d11}`;
}

describe('Import Processor - Unit Tests', () => {
  test('isValidTurkishId geçerli 11 haneli T.C. Kimlik No için true döner', () => {
    const validId = makeValidTckn('246813579');
    expect(isValidTurkishId(validId)).toBe(true);
  });

  test('isValidTurkishId hatalı hane, 0 ile başlama veya bozuk kontrol hanesinde false döner', () => {
    expect(isValidTurkishId('01234567890')).toBe(false);
    expect(isValidTurkishId('10000000000')).toBe(false);
    expect(isValidTurkishId('12345')).toBe(false);
  });

  test('isValidEmail geçerli ve geçersiz e-postaları ayırt eder', () => {
    expect(isValidEmail('musteri@ornek.com.tr')).toBe(true);
    expect(isValidEmail('hatali-eposta')).toBe(false);
    expect(isValidEmail('eksik@.com')).toBe(false);
  });

  test('validateCustomerRow zorunlu alan eksiklerini ve mükerrer Customer ID tespit eder', () => {
    const validId = makeValidTckn('357924681');
    const seenIds = new Set(['CUST-001']);

    const dupResult = validateCustomerRow(
      {
        customerId: 'CUST-001',
        firstName: 'Ali',
        lastName: 'Yılmaz',
        nationalId: validId,
        email: 'ali@example.com',
        birthDateRaw: '1990-05-12',
        createdDateRaw: '2025-01-10',
      },
      seenIds
    );

    expect(dupResult.isValid).toBe(false);
    expect(dupResult.reasons).toContain('Dosya içinde mükerrer Customer ID');

    const missingResult = validateCustomerRow(
      {
        customerId: '',
        firstName: '',
        lastName: '',
        nationalId: '10000000000',
        email: 'gecersiz',
        birthDateRaw: 'tarih-degil',
        createdDateRaw: '',
      },
      new Set()
    );

    expect(missingResult.isValid).toBe(false);
    expect(missingResult.reasons.length).toBeGreaterThanOrEqual(4);
  });
});
