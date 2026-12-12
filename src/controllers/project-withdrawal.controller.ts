import type { RequestHandler } from 'express';
import { z } from 'zod';
import * as projectWithdrawalService from '../services/project-withdrawal.service';
import { V } from '../utils/validation-messages';

const projectIdSchema = z.string().uuid(V.uuidInvalid('Projeto'));
const withdrawalIdSchema = z.string().uuid(V.uuidInvalid('Saque'));

const listQuerySchema = z.object({
  yearStart: z.coerce.number().int(),
  monthStart: z.coerce.number().int().min(1).max(12),
  yearEnd: z.coerce.number().int(),
  monthEnd: z.coerce.number().int().min(1).max(12),
});

const createWithdrawalSchema = z.object({
  description: z.string().min(1, V.required('Descrição')).max(255),
  amount: z.number().positive(V.greaterThanZero),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  notes: z.string().optional(),
});

const updateWithdrawalSchema = z.object({
  description: z.string().min(1, V.required('Descrição')).max(255).optional(),
  amount: z.number().positive(V.greaterThanZero).optional(),
  notes: z.string().nullable().optional(),
});

const list: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const query = listQuerySchema.parse(req.query);
    const data = await projectWithdrawalService.listWithdrawals(projectId, query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
};

const create: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const body = createWithdrawalSchema.parse(req.body);
    const result = await projectWithdrawalService.createWithdrawal(projectId, {
      description: body.description,
      amount: String(body.amount),
      year: body.year,
      month: body.month,
      notes: body.notes,
    }, req.userId!);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
};

const update: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const withdrawalId = withdrawalIdSchema.parse(req.params.withdrawalId);
    const body = updateWithdrawalSchema.parse(req.body);
    const result = await projectWithdrawalService.updateWithdrawal(projectId, withdrawalId, {
      description: body.description,
      amount: body.amount != null ? String(body.amount) : undefined,
      notes: body.notes,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

const remove: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const withdrawalId = withdrawalIdSchema.parse(req.params.withdrawalId);
    await projectWithdrawalService.removeWithdrawal(projectId, withdrawalId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
};

export const projectWithdrawalController = { list, create, update, remove };
