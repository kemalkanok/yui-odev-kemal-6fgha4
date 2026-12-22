const multer = require('multer');
const { parse } = require('csv-parse/sync');
const prisma = require('../config/prisma');

const allowedCsvMimeTypes = new Set([
  'text/csv',
  'application/vnd.ms-excel',
  'text/plain',
]);

const fileFilter = (req, file, cb) => {
  const isCsvExt = file.originalname.toLowerCase().endsWith('.csv');
  if (allowedCsvMimeTypes.has(file.mimetype) || isCsvExt) {
    cb(null, true);
  } else {
    cb(new Error('Only .csv files are allowed.'), false);
  }
};

const uploader = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
  },
});

exports.uploadCsvMiddleware = uploader.single('file');

exports.uploadCsv = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No CSV file uploaded. Send form-data with field name "file".' });
    }

    const csvText = req.file.buffer.toString('utf8');

    const records = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'CSV file contains no data rows.' });
    }

    const validRows = [];
    const errors = [];

    records.forEach((row, index) => {
      const rowNumber = index + 2; 
      const email = row.email ? String(row.email).trim() : '';
      const name = row.name ? String(row.name).trim() : null;

      if (!email || !email.includes('@')) {
        errors.push({ row: rowNumber, reason: 'Invalid or missing email' });
        return;
      }

      validRows.push({ email, name });
    });

    let insertedCount = 0;
    if (validRows.length > 0) {
      const result = await prisma.user.createMany({
        data: validRows,
        skipDuplicates: true, 
      });
      insertedCount = result.count;
    }

    return res.status(201).json({
      message: 'CSV processed',
      totalRowsParsed: records.length,
      validRowsCount: validRows.length,
      insertedCount,
      skippedOrInvalidRows: errors,
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
};

exports.handleCsvError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    return res.status(400).json({ error: err.message });
  }
  return next();
};

