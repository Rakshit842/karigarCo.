import app from './app';
import { config } from './config';
import { connectDB, disconnectDB } from './config/database';
import { logger } from './utils/logger';

async function main() {
  try {
    await connectDB();
    logger.info('✅ MongoDB connected');

    app.listen(config.port, () => {
      logger.info(`🚀 KarigarCo. API running on port ${config.port}`);
      logger.info(`📚 Swagger docs: http://localhost:${config.port}/api-docs`);
      logger.info(`🌍 Environment: ${config.nodeEnv} | payments: ${config.paymentMode}`);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    await disconnectDB().catch(() => undefined);
    process.exit(1);
  }
}

const shutdown = (label: string) => async () => {
  await disconnectDB().catch(() => undefined);
  logger.info(`Database disconnected on ${label}`);
  process.exit(0);
};
process.on('SIGINT', shutdown('shutdown'));
process.on('SIGTERM', shutdown('termination'));

main();
