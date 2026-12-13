
import express, { Router } from 'express';
import incidentsController from '../controllers/incidentsController';
import { requireAuth } from '../middleware/auth.middleware';

const router: Router = express.Router();

/**
 * GET /api/incidents
 * List student health incidents
 */
router.get('/', incidentsController.list);

/**
 * GET /api/incidents/history
 * List resolved incidents that have been moved into incident_history
 */
router.get('/history', incidentsController.listHistory);

// POST /api/incidents (reporter identity comes from the verified session,
// not the request body - see auth.middleware.ts)
router.post('/', express.json(), requireAuth, incidentsController.create);

// GET /api/incidents/:id
router.get('/:id', incidentsController.getById);

// PUT /api/incidents/:id
router.put('/:id', express.json(), incidentsController.update);

// DELETE /api/incidents/:id
router.delete('/:id', incidentsController.remove);

export default router;
