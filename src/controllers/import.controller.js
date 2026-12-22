const fs = require('fs');
const path = require('path');
const multer = require('multer');
const prisma = require('../config/prisma');
const { importQueue } = require('../queues/import.queue');

const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB
const uploadDir = path.join(__dirname, '../../uploads/imports');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const isCsv =
    file.originalname.toLowerCase().endsWith('.csv') ||
    ['text/csv', 'application/vnd.ms-excel', 'text/plain'].includes(file.mimetype);
  if (!isCsv) {
    return cb(new Error('Yalnızca .csv uzantılı dosyalar kabul edilmektedir.'));
  }
  return cb(null, true);
};

exports.uploadMiddleware = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
}).single('file');

exports.handleMulterError = (err, _req, res, next) => {
  if (err) {
    return res.status(400).json({ error: err.message });
  }
  return next();
};

// POST /api/imports
exports.createImportJob = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Lütfen "file" alanında bir CSV dosyası gönderin.' });
    }

    const job = await prisma.importJob.create({
      data: {
        fileName: req.file.originalname,
        filePath: req.file.path,
        status: 'Pending',
      },
    });

    await importQueue.add(
      'process-customer-csv',
      {
        importJobId: job.id,
        filePath: req.file.path,
      },
      {
        jobId: job.id, 
      }
    );

    return res.status(202).json({
      message: 'CSV dosyası kuyruğa alındı.',
      jobId: job.id,
      status: job.status,
      uploadedAt: job.uploadedAt,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// GET /api/imports
exports.listImportJobs = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      prisma.importJob.findMany({
        orderBy: { uploadedAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          fileName: true,
          uploadedAt: true,
          startedAt: true,
          finishedAt: true,
          status: true,
          totalRows: true,
          processedRows: true,
          successRows: true,
          failedRows: true,
          duplicateRows: true,
        },
      }),
      prisma.importJob.count(),
    ]);

    return res.status(200).json({ data: items, page, limit, total });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// GET /api/imports/:id
exports.getImportJobStatus = async (req, res) => {
  try {
    const job = await prisma.importJob.findUnique({
      where: { id: req.params.id },
    });

    if (!job) {
      return res.status(404).json({ error: 'İşlem kaydı bulunamadı.' });
    }

    const progressPercent =
      job.totalRows > 0
        ? Math.min(100, Number(((job.processedRows / job.totalRows) * 100).toFixed(2)))
        : 0;

    return res.status(200).json({
      ...job,
      progressPercent,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// GET /api/imports/:id/errors
exports.getImportJobErrors = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const skip = (page - 1) * limit;

    const [errors, total] = await Promise.all([
      prisma.importError.findMany({
        where: { jobId: req.params.id },
        orderBy: { rowNumber: 'asc' },
        skip,
        take: limit,
      }),
      prisma.importError.count({ where: { jobId: req.params.id } }),
    ]);

    return res.status(200).json({ data: errors, page, limit, total });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// GET /api/imports/:id/errors/csv
exports.exportImportErrorsCsv = async (req, res) => {
  try {
    const job = await prisma.importJob.findUnique({ where: { id: req.params.id } });
    if (!job) {
      return res.status(404).json({ error: 'İşlem kaydı bulunamadı.' });
    }

    const errors = await prisma.importError.findMany({
      where: { jobId: req.params.id },
      orderBy: { rowNumber: 'asc' },
    });

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = ['row_number,reason,raw_data'];

    for (const e of errors) {
      lines.push([escapeCsv(e.rowNumber), escapeCsv(e.reason), escapeCsv(e.rawData)].join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-errors-${job.id}.csv"`);
    return res.status(200).send(lines.join('\n'));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
