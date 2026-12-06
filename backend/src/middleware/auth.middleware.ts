import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { User, SellerProfile, UserRole } from '../models';
import { AppError } from '../utils/AppError';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: UserRole;
    sellerId?: string;
  };
}

const extractToken = (req: Request): string | undefined => {
  const authHeader = req.headers.authorization;
  return authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : req.cookies?.token;
};

/** Verify the JWT, then re-load the user so deactivated accounts and role changes apply immediately. */
const resolveUser = async (token: string) => {
  const decoded = jwt.verify(token, config.jwtSecret) as { id: string };
  const user = await User.findById(decoded.id).select('email role isActive');
  if (!user || !user.isActive) return null;
  const seller = await SellerProfile.findOne({ userId: user._id }).select('_id');
  return {
    id: String(user._id),
    email: user.email,
    role: user.role,
    sellerId: seller ? String(seller._id) : undefined,
  };
};

export const authenticate = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) throw new AppError('Authentication required', 401);

    const user = await resolveUser(token);
    if (!user) throw new AppError('User not found or deactivated', 401);

    req.user = user;
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) return next(new AppError('Token expired', 401));
    if (error instanceof jwt.JsonWebTokenError) return next(new AppError('Invalid token', 401));
    next(error);
  }
};

/** Role-based access control: enforced on the server for every protected route. */
export const authorize = (...roles: UserRole[]) => {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new AppError('Authentication required', 401));
    if (!roles.includes(req.user.role)) return next(new AppError('Insufficient permissions', 403));
    next();
  };
};

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) return next();
    const user = await resolveUser(token);
    if (user) req.user = user;
    next();
  } catch {
    next();
  }
};
