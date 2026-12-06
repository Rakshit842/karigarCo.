import { Response } from 'express';
import { z } from 'zod';
import { SupportTicket, TicketStatus, TicketPriority } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';

const createTicketSchema = z.object({
  subject: z.string().min(5).max(200),
  message: z.string().min(10),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
});

export const createTicket = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { subject, message, priority } = createTicketSchema.parse(req.body);

  const ticket = await SupportTicket.create({
    userId: req.user!.id,
    sellerId: req.user!.sellerId,
    subject,
    priority: priority || TicketPriority.MEDIUM,
    messages: [{ senderId: req.user!.id, message }],
  });

  res.status(201).json({ success: true, data: { ticket } });
});

export const getMyTickets = asyncHandler(async (req: AuthRequest, res: Response) => {
  const found = await SupportTicket.find({ userId: req.user!.id }).sort({ updatedAt: -1 });
  // Only the first (opening) message per ticket in the list view
  const tickets = found.map((t) => {
    const json: any = t.toJSON();
    json.messages = (json.messages || []).slice(0, 1);
    return json;
  });
  res.json({ success: true, data: { tickets } });
});

export const getTicketMessages = asyncHandler(async (req: AuthRequest, res: Response) => {
  const ticket = await SupportTicket.findOne({ _id: req.params.id, userId: req.user!.id });
  if (!ticket) throw new AppError('Ticket not found', 404);
  res.json({ success: true, data: { ticket } });
});

export const addMessage = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { message } = z.object({ message: z.string().min(1) }).parse(req.body);

  const ticket = await SupportTicket.findOneAndUpdate(
    { _id: req.params.id, userId: req.user!.id },
    {
      $push: { messages: { senderId: req.user!.id, message } },
      $set: { status: TicketStatus.IN_PROGRESS },
    }
  );
  if (!ticket) throw new AppError('Ticket not found', 404);

  res.json({ success: true, message: 'Message sent' });
});
