import { Request, Response, NextFunction } from 'express';
import { deviceSessionService } from '../services/deviceSession.service';

declare global {
	// eslint-disable-next-line @typescript-eslint/no-namespace
	namespace Express {
		interface Request {
			user?: { id: string };
		}
	}
}

// Requires a valid `Authorization: Bearer <token>` header matching an active
// row in active_sessions, and sets req.user.id from that session - never from
// a client-supplied userId in the body/query, which anyone can spoof.
// Applied selectively (see index.ts) to the endpoints flagged as trusting an
// unverified caller-supplied id; not yet applied project-wide.
export const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
	const header = req.headers.authorization ?? '';
	const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';

	if (!token) {
		res.status(401).json({ success: false, message: 'Missing or invalid Authorization header.' });
		return;
	}

	const session = await deviceSessionService.findSessionByToken(token);
	if (!session) {
		res.status(401).json({ success: false, message: 'Session is invalid or has expired. Please log in again.' });
		return;
	}

	req.user = { id: session.user_id };
	next();
};
