import type { RequestHandler } from 'express';
import { z } from 'zod';
import * as projectFinancialOverviewService from '../services/project-financial-overview.service';
import { buildFinancialOverviewWorkbook, buildFinancialOverviewExportFilename } from '../services/project-financial-export.service';
import { V } from '../utils/validation-messages';

const projectIdSchema = z.string().uuid(V.uuidInvalid('Projeto'));

const rangeQuerySchema = z.object({
  yearStart: z.coerce.number().int(),
  monthStart: z.coerce.number().int().min(1).max(12),
  yearEnd: z.coerce.number().int(),
  monthEnd: z.coerce.number().int().min(1).max(12),
});

const get: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const range = rangeQuerySchema.parse(req.query);
    const result = await projectFinancialOverviewService.getFinancialOverview(projectId, range);
    res.json(result);
  } catch (err) {
    next(err);
  }
};

const exportXlsx: RequestHandler = async (req, res, next) => {
  try {
    const projectId = projectIdSchema.parse(req.params.projectId);
    const range = rangeQuerySchema.parse(req.query);
    const result = await projectFinancialOverviewService.getFinancialOverview(projectId, range);
    const buffer = buildFinancialOverviewWorkbook(result);
    const filename = buildFinancialOverviewExportFilename(result.project.name);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
};

export const projectFinancialOverviewController = { get, exportXlsx };
