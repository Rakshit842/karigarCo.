import { Response } from 'express';
import { z } from 'zod';
import { NewsletterSubscriber } from '../models';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';

const emailSchema = z.object({ email: z.string().email().toLowerCase() });

export const subscribe = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { email } = emailSchema.parse(req.body);

  await NewsletterSubscriber.findOneAndUpdate(
    { email },
    { isActive: true, $setOnInsert: { email } },
    { upsert: true, setDefaultsOnInsert: true }
  );

  res.json({ success: true, message: 'Subscribed to newsletter!' });
});

export const unsubscribe = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { email } = emailSchema.parse(req.body);
  await NewsletterSubscriber.updateMany({ email }, { isActive: false });
  res.json({ success: true, message: 'Unsubscribed' });
});
