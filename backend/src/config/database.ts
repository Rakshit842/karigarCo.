import mongoose from 'mongoose';
import { config } from './index';
import { logger } from '../utils/logger';

mongoose.set('strictQuery', true);

export async function connectDB(): Promise<typeof mongoose> {
  const conn = await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  // Make sure unique / lookup indexes exist (idempotent)
  await mongoose.connection.syncIndexes?.().catch((e: Error) => logger.warn(`syncIndexes: ${e.message}`));
  return conn;
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}

export default mongoose;
