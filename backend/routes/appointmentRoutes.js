const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const service = require('../services/appointments');
const router = express.Router();
router.use(protect, authorize('normal_student', 'advising_student', 'advisor'));
const advisor = authorize('advisor');
const student = authorize('normal_student', 'advising_student');
const handle = (work, status = 200) => async (req, res) => {
    try { res.status(status).json(await work(req)); }
    catch (error) {
        if (!error.status && error.code !== 11000) console.error('Appointment request failed:', error.message);
        res.status(error.status || (error.code === 11000 ? 409 : 500)).json({ message: error.status ? error.message
            : error.code === 11000 ? 'This time has already been booked. Reload and choose another slot.' : 'The appointment request could not be completed.' });
    }
};
router.put('/exceptions/:date', advisor, handle(req => service.setBlockedDate(req.user, req.params.date, true)));
router.delete('/exceptions/:date', advisor, handle(req => service.setBlockedDate(req.user, req.params.date, false)));
router.get('/availability', handle(req => service.availability(req.user, req.query)));
router.post('/office-hours', advisor, handle(req => service.saveHours(req.user, null, req.body || {}), 201));
router.put('/office-hours/:id', advisor, handle(req => service.saveHours(req.user, req.params.id, req.body || {})));
router.delete('/office-hours/:id', advisor, handle(req => service.removeHours(req.user, req.params.id)));
router.patch('/slots/:id', advisor, handle(req => service.changeSlot(req.user, req.params.id, req.body || {})));
router.delete('/slots/:id', advisor, handle(req => service.changeSlot(req.user, req.params.id, null)));
router.get('/', handle(req => service.list(req.user, req.query)));
router.post('/', student, handle(req => service.book(req.user, req.body || {}), 201));
router.get('/:id', handle(req => service.detail(req.user, req.params.id)));
router.post('/:id/reschedule', student, handle(req => service.book(req.user, { ...(req.body || {}), rescheduleId: req.params.id })));
router.post('/:id/cancel', handle(req => service.cancel(req.user, req.params.id, req.body || {})));
module.exports = router;
