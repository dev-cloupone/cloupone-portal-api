import type { RequestHandler } from 'express';
import { z } from 'zod';
import * as projectCostService from '../services/project-cost.service';
import { V } from '../utils/validation-messages';

const projectIdSchema = z.string().uuid(V.uuidInvalid('Projeto'));
const costIdSchema = z.string().uuid(V.uuidInvalid('Custo'));

const listQuerySchema = z.object({
  yearStart: z.coerce.number().int(),
  monthStart: z.coerce.number().int().min(1).max(12),
  yearEnd: z.coerce.number().int(),
  monthEnd: z.coerce.number().int().min(1).max(12),
});

const createCostSchema = z.object({
  description: z.string().min(1, V.required('Descrição')).max(255),
  amount: z.number().positive(V.greaterThanZero),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  category: z.string().max(100).optional(),
  notes: z.string().optional(),
  isRecurring: z.boolean().optional(),
});

const updateCostSchema = z.object({
  description: z.string().min(1, V.required('Descrição')).max(255).optional(),
  amount: z.number().positive(V.greaterThanZero).optional(),
  category: z.string().max(100).nullable().optional(),
  notes: z.string().nullable().optional(),
  isRecurring: z.boolean().optional(),
});

const list: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const query = listQuerySchema.parse(req.query);
    const data = await projectCostService.listCosts(projectId, query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
};

const listCategories: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const data = await projectCostService.listCategories(projectId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
};

const create: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const body = createCostSchema.parse(req.body);
    const result = await projectCostService.createCost(projectId, {
      description: body.description,
      amount: String(body.amount),
      year: body.year,
      month: body.month,
      category: body.category,
      notes: body.notes,
      isRecurring: body.isRecurring,
    }, req.userId!);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
};

const update: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const costId = costIdSchema.parse(req.params.costId);
    const body = updateCostSchema.parse(req.body);
    const result = await projectCostService.updateCost(projectId, costId, {
      description: body.description,
      amount: body.amount != null ? String(body.amount) : undefined,
      category: body.category,
      notes: body.notes,
      isRecurring: body.isRecurring,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

const remove: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const costId = costIdSchema.parse(req.params.costId);
    await projectCostService.removeCost(projectId, costId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
};

export const projectCostController = { list, listCategories, create, update, remove };
