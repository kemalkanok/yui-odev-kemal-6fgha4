const express = require('express');
const router = express.Router();
const importController = require('../controllers/import.controller');

router.post(
  '/',
  importController.uploadMiddleware,
  importController.createImportJob,
  importController.handleMulterError
);
router.get('/', importController.listImportJobs);
router.get('/:id', importController.getImportJobStatus);
router.get('/:id/errors', importController.getImportJobErrors);
router.get('/:id/errors/csv', importController.exportImportErrorsCsv);

module.exports = router;
