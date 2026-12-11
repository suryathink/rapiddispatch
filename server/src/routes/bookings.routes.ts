import { Router } from 'express';
import * as bookings from '../controllers/bookings.controller';

export const bookingsRouter = Router();

bookingsRouter.post('/bookings', bookings.createBooking);
bookingsRouter.get('/bookings', bookings.listBookings);
bookingsRouter.get('/bookings/:id', bookings.getBooking);
bookingsRouter.post('/bookings/:id/assign', bookings.assignAmbulance);
bookingsRouter.patch('/bookings/:id/status', bookings.updateStatus);
