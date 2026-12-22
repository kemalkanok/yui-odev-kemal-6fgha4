require('dotenv').config();
const { Worker } = require('bullmq');
const connection = require('../config/redis');
const prisma = require('../config/prisma');
const { IMPORT_QUEUE_NAME } = require('../queues/import.queue');
const { processCsvFile } = require('../services/import.processor');

const concurrency = Number(process.env.WORKER_CONCURRENCY) || 3;

const worker = new Worker(
  IMPORT_QUEUE_NAME,
  async (bullJob) => {
    const { importJobId, filePath } = bullJob.data;
    console.log(`[Worker] İş başlatıldı -> JobID: ${importJobId}`);

    const result = await processCsvFile({
      jobId: importJobId,
      filePath,
      onProgress: async (counters) => {
        await bullJob.updateProgress(counters);
      },
    });

    console.log(`[Worker] İş tamamlandı -> JobID: ${importJobId}`, result);
    return result;
  },
  {
    connection,
    concurrency,
  }
);

worker.on('failed', (job, err) => {
  console.error(`[Worker] İş başarısız -> BullID: ${job?.id}`, err.message);
});

async function shutdown(signal) {
  console.log(`[Worker] ${signal} alındı, aktif işler bitirilip kapanıyor...`);
  await worker.close();
  await prisma.$disconnect();
  await connection.quit();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

console.log(`[Worker] Dinleniyor: ${IMPORT_QUEUE_NAME} (concurrency=${concurrency})`);
