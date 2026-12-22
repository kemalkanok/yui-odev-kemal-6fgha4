const { Queue } = require('bullmq');
const connection = require('../config/redis');

const IMPORT_QUEUE_NAME = 'customer-csv-import';

const importQueue = new Queue(IMPORT_QUEUE_NAME, {
  connection,
  defaultJobOptions: {
    attempts: 2,
    backoff: {
      type: 'exponential',
      delay: 3000,
    },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

module.exports = {
  IMPORT_QUEUE_NAME,
  importQueue,
};
