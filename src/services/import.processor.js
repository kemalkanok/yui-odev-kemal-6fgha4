const fs = require('fs');
const { parse } = require('csv-parse');
const prisma = require('../config/prisma');

const BATCH_SIZE = 500;

function isValidTurkishId(tckn) {
  if (!/^[1-9]\d{10}$/.test(tckn)) return false;
  const digits = tckn.split('').map(Number);
  const oddSum = digits[0] + digits[2] + digits[4] + digits[6] + digits[8];
  const evenSum = digits[1] + digits[3] + digits[5] + digits[7];
  const digit10 = ((oddSum * 7 - evenSum) % 10 + 10) % 10;
  if (digit10 !== digits[9]) return false;
  const firstTenSum = digits.slice(0, 10).reduce((acc, n) => acc + n, 0);
  return firstTenSum % 10 === digits[10];
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function parseOptionalDate(value) {
  if (!value) return { valid: true, date: null };
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { valid: false, date: null };
  return { valid: true, date: parsed };
}

function normalizeRow(row) {
  return {
    customerId: String(row['Customer ID'] ?? row.customer_id ?? row.customerId ?? '').trim(),
    firstName: String(row['First Name'] ?? row.first_name ?? row.firstName ?? '').trim(),
    lastName: String(row['Last Name'] ?? row.last_name ?? row.lastName ?? '').trim(),
    nationalId: String(row['National ID'] ?? row.national_id ?? row.nationalId ?? '').trim(),
    email: String(row['Email'] ?? row.email ?? '').trim(),
    phone: String(row['Phone'] ?? row.phone ?? '').trim(),
    birthDateRaw: String(row['Birth Date'] ?? row.birth_date ?? row.birthDate ?? '').trim(),
    createdDateRaw: String(row['Created Date'] ?? row.created_date ?? row.createdDate ?? '').trim(),
  };
}

function validateCustomerRow(data, seenInBatchIds) {
  const reasons = [];

  if (!data.customerId) reasons.push('Customer ID zorunludur');
  if (!data.firstName) reasons.push('First Name zorunludur');
  if (!data.lastName) reasons.push('Last Name zorunludur');

  if (!data.nationalId) {
    reasons.push('National ID zorunludur');
  } else if (!isValidTurkishId(data.nationalId)) {
    reasons.push('Geçersiz T.C. Kimlik Numarası');
  }

  if (!data.email) {
    reasons.push('Email zorunludur');
  } else if (!isValidEmail(data.email)) {
    reasons.push('Geçersiz e-posta formatı');
  }

  const birthDateCheck = parseOptionalDate(data.birthDateRaw);
  if (!birthDateCheck.valid) reasons.push('Geçersiz Birth Date formatı');

  const createdDateCheck = parseOptionalDate(data.createdDateRaw);
  if (!createdDateCheck.valid) reasons.push('Geçersiz Created Date formatı');

  if (data.customerId && seenInBatchIds.has(data.customerId)) {
    reasons.push('Dosya içinde mükerrer Customer ID');
  }

  return {
    isValid: reasons.length === 0,
    reasons,
    birthDate: birthDateCheck.date,
    createdAt: createdDateCheck.date || new Date(),
  };
}

async function flushBatch(jobId, batchRows, counters) {
  if (batchRows.length === 0) return;

  const seenInBatchIds = new Set();
  const candidateRows = [];
  const errorEntries = [];

  for (const item of batchRows) {
    const check = validateCustomerRow(item.data, seenInBatchIds);
    if (item.data.customerId) {
      seenInBatchIds.add(item.data.customerId);
    }

    if (!check.isValid) {
      counters.failedRows += 1;
      errorEntries.push({
        jobId,
        rowNumber: item.rowNumber,
        reason: check.reasons.join('; '),
        rawData: JSON.stringify(item.raw).slice(0, 1000),
      });
      continue;
    }

    candidateRows.push({
      rowNumber: item.rowNumber,
      record: {
        customerId: item.data.customerId,
        firstName: item.data.firstName,
        lastName: item.data.lastName,
        nationalId: item.data.nationalId,
        email: item.data.email,
        phone: item.data.phone || null,
        birthDate: check.birthDate,
        createdAt: check.createdAt,
      },
    });
  }

  if (candidateRows.length > 0) {
    const ids = candidateRows.map((c) => c.record.customerId);
    const existing = await prisma.customer.findMany({
      where: { customerId: { in: ids } },
      select: { customerId: true },
    });
    const existingSet = new Set(existing.map((e) => e.customerId));

    const toInsert = [];
    for (const candidate of candidateRows) {
      if (existingSet.has(candidate.record.customerId)) {
        counters.duplicateRows += 1;
        errorEntries.push({
          jobId,
          rowNumber: candidate.rowNumber,
          reason: 'Mükerrer müşteri kaydı (Customer ID zaten mevcut)',
          rawData: JSON.stringify(candidate.record).slice(0, 1000),
        });
      } else {
        toInsert.push(candidate.record);
      }
    }

    if (toInsert.length > 0) {
      const created = await prisma.customer.createMany({
        data: toInsert,
        skipDuplicates: true,
      });
      counters.successRows += created.count;
    }
  }

  if (errorEntries.length > 0) {
    await prisma.importError.createMany({ data: errorEntries });
  }

  counters.processedRows += batchRows.length;

  await prisma.importJob.update({
    where: { id: jobId },
    data: {
      totalRows: counters.totalRows,
      processedRows: counters.processedRows,
      successRows: counters.successRows,
      failedRows: counters.failedRows,
      duplicateRows: counters.duplicateRows,
    },
  });
}

async function processCsvFile({ jobId, filePath, onProgress }) {
  const counters = {
    totalRows: 0,
    processedRows: 0,
    successRows: 0,
    failedRows: 0,
    duplicateRows: 0,
  };

  await prisma.importJob.update({
    where: { id: jobId },
    data: { status: 'Processing', startedAt: new Date() },
  });

  try {
    const parser = fs.createReadStream(filePath).pipe(
      parse({
        columns: true,
        skip_empty_lines: true,
        trim: true,
        bom: true,
      })
    );

    let batch = [];
    let rowNumber = 1;

    for await (const raw of parser) {
      rowNumber += 1;
      counters.totalRows += 1;
      batch.push({
        rowNumber,
        raw,
        data: normalizeRow(raw),
      });

      if (batch.length >= BATCH_SIZE) {
        await flushBatch(jobId, batch, counters);
        if (onProgress) await onProgress(counters);
        batch = [];
      }
    }

    if (batch.length > 0) {
      await flushBatch(jobId, batch, counters);
      if (onProgress) await onProgress(counters);
    }

    const finalStatus =
      counters.failedRows > 0 || counters.duplicateRows > 0
        ? 'Partially_Completed'
        : 'Completed';

    await prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: finalStatus,
        totalRows: counters.totalRows,
        processedRows: counters.processedRows,
        successRows: counters.successRows,
        failedRows: counters.failedRows,
        duplicateRows: counters.duplicateRows,
        finishedAt: new Date(),
      },
    });

    return { status: finalStatus, ...counters };
  } catch (err) {
    await prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: 'Failed',
        errorMessage: err.message,
        finishedAt: new Date(),
      },
    });
    throw err;
  }
}

module.exports = {
  processCsvFile,
  validateCustomerRow,
  isValidTurkishId,
  isValidEmail,
};
