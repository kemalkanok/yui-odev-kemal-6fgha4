const path = require('path');
const fs = require('fs');
const request = require('supertest');

// İzole API entegrasyon testi için Prisma ve BullMQ kuyruğunu mockluyoruz
const mockJobs = new Map();
const mockErrors = [];
const queuedPayloads = [];

jest.mock('../../src/config/prisma', () => ({
  importJob: {
    create: jest.fn(async ({ data }) => {
      const job = {
        id: '11111111-1111-4111-8111-111111111111',
        fileName: data.fileName,
        filePath: data.filePath,
        status: data.status || 'Pending',
        uploadedAt: new Date('2026-12-14T10:00:00.000Z'),
        startedAt: null,
        finishedAt: null,
        totalRows: 0,
        processedRows: 0,
        successRows: 0,
        failedRows: 0,
        duplicateRows: 0,
        errorMessage: null,
      };
      mockJobs.set(job.id, job);
      return job;
    }),
    findMany: jest.fn(async () => Array.from(mockJobs.values())),
    count: jest.fn(async () => mockJobs.size),
    findUnique: jest.fn(async ({ where }) => mockJobs.get(where.id) || null),
  },
  importError: {
    findMany: jest.fn(async ({ where }) => mockErrors.filter((e) => e.jobId === where.jobId)),
    count: jest.fn(async ({ where }) => mockErrors.filter((e) => e.jobId === where.jobId).length),
  },
}));

jest.mock('../../src/queues/import.queue', () => ({
  IMPORT_QUEUE_NAME: 'customer-csv-import',
  importQueue: {
    add: jest.fn(async (name, payload) => {
      queuedPayloads.push({ name, payload });
      return { id: payload.importJobId };
    }),
  },
}));

const app = require('../../src/app');

describe('Import API - Integration Tests', () => {
  const tempCsvPath = path.join(__dirname, 'sample-test.csv');

  beforeAll(() => {
    fs.writeFileSync(
      tempCsvPath,
      'Customer ID,First Name,Last Name,National ID,Email\nCUST-1,Ayşe,Kaya,12345678901,ayse@test.com\n',
      'utf8'
    );
  });

  afterAll(() => {
    if (fs.existsSync(tempCsvPath)) {
      fs.unlinkSync(tempCsvPath);
    }
  });

  test('POST /api/imports CSV yükler, 202 döner ve işi kuyruğa ekler', async () => {
    const res = await request(app)
      .post('/api/imports')
      .attach('file', tempCsvPath);

    expect(res.status).toBe(202);
    expect(res.body.jobId).toBeDefined();
    expect(res.body.status).toBe('Pending');
    expect(queuedPayloads.length).toBe(1);
  });

  test('POST /api/imports dosya gönderilmezse 400 döner', async () => {
    const res = await request(app).post('/api/imports');
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  test('GET /api/imports/:id geçersiz ID için 404 döner', async () => {
    const res = await request(app).get('/api/imports/00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(404);
  });

  test('GET /api/imports/:id/errors/csv geçerli iş için text/csv raporu döner', async () => {
    const jobId = '11111111-1111-4111-8111-111111111111';
    mockErrors.push({
      id: 1,
      jobId,
      rowNumber: 5,
      reason: 'Geçersiz T.C. Kimlik Numarası',
      rawData: '{"Customer ID":"CUST-5"}',
    });

    const res = await request(app).get(`/api/imports/${jobId}/errors/csv`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain('row_number,reason,raw_data');
    expect(res.text).toContain('Geçersiz T.C. Kimlik Numarası');
  });
});
