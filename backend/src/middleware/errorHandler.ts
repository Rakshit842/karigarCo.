import { Request, Response, NextFunction } from 'express';
import { Error as MongooseError } from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../utils/AppError';
import { logger } from '../utils/logger';
import { config } from '../config';

/** Centralised error handler: every error leaves the API as { success:false, message, errors? }. */
export const errorHandler = (err: any, _req: Request, res: Response, _next: NextFunction) => {
  // Operational errors (thrown on purpose) are expected - log them quietly
  if (err instanceof AppError) {
    logger.warn(`${err.statusCode} ${err.message}`);
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(config.isDev && { stack: err.stack }),
    });
  }

  logger.error(err);

  // Zod request validation
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: err.errors.map((e) => ({ field: e.path.join('.'), message: e.message })),
    });
  }

  // Mongoose schema validation
  if (err instanceof MongooseError.ValidationError) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: Object.values(err.errors).map((e) => ({ field: e.path, message: e.message })),
    });
  }

  // Malformed ObjectId in a URL/body (e.g. /api/products/abc)
  if (err instanceof MongooseError.CastError) {
    return res.status(400).json({ success: false, message: `Invalid ${err.path}` });
  }

  // Duplicate key (unique index)
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {}).join(', ') || 'field';
    return res.status(409).json({ success: false, message: `${field} already exists` });
  }

  // Invalid JSON body
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Invalid JSON body' });
  }

  res.status(500).json({
    success: false,
    message: config.isDev ? err.message : 'Internal server error',
    ...(config.isDev && { stack: err.stack }),
  });
};
