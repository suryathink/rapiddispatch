import { Router } from 'express';
import * as reports from '../controllers/reports.controller';

export const reportsRouter = Router();

reportsRouter.get('/reports/daily-summary', reports.getDailySummary);
