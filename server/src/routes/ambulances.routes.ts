import { Router } from 'express';
import * as ambulances from '../controllers/ambulances.controller';

export const ambulancesRouter = Router();

ambulancesRouter.get('/ambulances', ambulances.listAmbulances);
