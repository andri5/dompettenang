import { Router } from 'express';
import { debtsService } from '../services/debts.service.js';
import { authMiddleware, requireProMiddleware, validate } from '../middlewares/index.js';
import { paramString } from '../utils/params.js';
import {
  createDebtPaymentSchema,
  createDebtSchema,
  updateDebtSchema,
} from '../utils/validation.js';
import type { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../types/index.js';

const router = Router();

router.use(authMiddleware);
router.use(requireProMiddleware);

router.get('/', async (req: Request, res: Response) => {
  const { userId } = (req as AuthenticatedRequest).user!;
  const dueSoon = String(req.query.dueSoon || '') === '1';
  const debts = dueSoon
    ? await debtsService.listDueSoon(userId)
    : await debtsService.list(userId);
  res.json({ success: true, data: debts });
});

router.post('/', validate(createDebtSchema), async (req: Request, res: Response) => {
  try {
    const { userId } = (req as AuthenticatedRequest).user!;
    const debt = await debtsService.create(userId, req.body);
    res.status(201).json({ success: true, data: debt });
  } catch (e) {
    res.status(400).json({
      success: false,
      message: e instanceof Error ? e.message : 'Gagal membuat utang',
    });
  }
});

router.patch('/:id', validate(updateDebtSchema), async (req: Request, res: Response) => {
  try {
    const { userId } = (req as AuthenticatedRequest).user!;
    const id = paramString(req.params.id);
    const debt = await debtsService.update(userId, id, req.body);
    res.json({ success: true, data: debt });
  } catch (e) {
    res.status(400).json({
      success: false,
      message: e instanceof Error ? e.message : 'Gagal memperbarui utang',
    });
  }
});

router.post(
  '/:id/payments',
  validate(createDebtPaymentSchema),
  async (req: Request, res: Response) => {
    try {
      const { userId } = (req as AuthenticatedRequest).user!;
      const id = paramString(req.params.id);
      const debt = await debtsService.addPayment(userId, id, req.body);
      res.status(201).json({ success: true, data: debt });
    } catch (e) {
      res.status(400).json({
        success: false,
        message: e instanceof Error ? e.message : 'Gagal mencatat pembayaran',
      });
    }
  }
);

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { userId } = (req as AuthenticatedRequest).user!;
    const id = paramString(req.params.id);
    await debtsService.delete(userId, id);
    res.json({ success: true, message: 'Utang dihapus' });
  } catch (e) {
    res.status(400).json({
      success: false,
      message: e instanceof Error ? e.message : 'Gagal menghapus utang',
    });
  }
});

export default router;
