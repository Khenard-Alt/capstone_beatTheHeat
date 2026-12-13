jest.mock('../config/supabase', () => ({
  getSupabaseAdminClient: jest.fn(),
  isSupabaseConfigured: jest.fn(() => false),
}));

const { incidentsController } = require('../controllers/incidentsController');
const { getSupabaseAdminClient } = require('../config/supabase');

describe('incidentsController.create', () => {
  let req, res, next;

  beforeEach(() => {
    jest.resetAllMocks();
    // create() reads the reporter id from req.user (set by requireAuth in the
    // real request pipeline), not from req.body - set it here to simulate
    // having already passed through that middleware.
    req = { body: {}, user: { id: 'reporter-1' } };
    res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    next = jest.fn();
  });

  test('returns 400 when missing fields', async () => {
    req.body = { type: '', description: '' };
    await incidentsController.create(req, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  test('inserts into supabase when configured', async () => {
    const mockSingle = jest.fn().mockResolvedValue({ data: { id: 'i1' }, error: null });
    const mockInsert = jest.fn(() => ({ select: jest.fn(() => ({ single: mockSingle })) }));
    const mockFrom = jest.fn(() => ({ insert: mockInsert }));
    getSupabaseAdminClient.mockReturnValue({ from: mockFrom });

    req.body = { type: 'heat_exhaustion', description: 'desc' };
    await incidentsController.create(req, res, next);

    expect(getSupabaseAdminClient).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  test('falls back to local file when supabase not configured', async () => {
    getSupabaseAdminClient.mockReturnValue(null);
    jest.spyOn(require('fs/promises'), 'appendFile').mockResolvedValue();

    req.body = { type: 'heat_exhaustion', description: 'desc' };
    await incidentsController.create(req, res, next);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});
