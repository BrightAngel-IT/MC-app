const express = require('express');
const professionalController = require('../controllers/professionalController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/dashboard', protect, professionalController.getDashboard);
router.get('/profile', protect, professionalController.getProfile);
router.put('/profile', protect, professionalController.updateProfile);
router.put('/appointment/:id/confirm', protect, professionalController.confirmAppointment);
router.put('/appointment/:id/cancel', protect, professionalController.cancelAppointment);
router.put('/appointment/:id/complete', protect, professionalController.completeAppointment);
router.post('/appointment/:id/message', protect, professionalController.addAppointmentMessage);
router.post('/prescription', protect, professionalController.issuePrescription);
router.get('/sos', protect, professionalController.getActiveSOS);
router.post('/sos/:id/accept', protect, professionalController.acceptSOS);
router.post('/sos/:id/complete', protect, professionalController.completeSOS);

const reportController = require('../controllers/reportController');
router.get('/report', protect, reportController.getProfessionalReport);

// Packages routes
router.get('/packages', protect, professionalController.getMyPackages);
router.post('/packages', protect, professionalController.createPackage);
router.put('/packages/:id', protect, professionalController.updatePackage);
router.delete('/packages/:id', protect, professionalController.deletePackage);

router.delete('/appointment/:id', protect, professionalController.deleteAppointment);

module.exports = router;
