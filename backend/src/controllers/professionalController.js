const prisma = require('../../db');
const bcrypt = require('bcrypt');
const { getDateFilter } = require('../utils/dateFilter');
const notificationService = require('../services/notificationService');
const { saveBase64Image } = require('../utils/fileUpload');

const BANK_FIELD_LABELS = {
    bankName: 'Bank Name',
    bankAccountNumber: 'Account Number',
    bankAccountHolderName: 'Account Holder Name',
    bankBranchName: 'Branch Name',
};

const getMissingBankFields = (profile) => {
    const missing = [];
    if (!profile?.bankName || !String(profile.bankName).trim()) missing.push('bankName');
    if (!profile?.bankAccountNumber || !String(profile.bankAccountNumber).trim()) missing.push('bankAccountNumber');
    if (!profile?.bankAccountHolderName || !String(profile.bankAccountHolderName).trim()) missing.push('bankAccountHolderName');
    if (!profile?.bankBranchName || !String(profile.bankBranchName).trim()) missing.push('bankBranchName');
    return missing;
};

const getBankCompletionPercentage = (missingFields) => {
    const completed = Math.max(0, 4 - (missingFields?.length || 0));
    return Math.round((completed / 4) * 100);
};

exports.getDashboard = async (req, res) => {
    try {
        const { filter, customStart, customEnd } = req.query;
        const dateFilter = getDateFilter(filter, customStart, customEnd);
        const prof = await prisma.professionalProfile.findUnique({ where: { userId: req.user.id } });
        if (!prof) return res.status(200).json({ appointments: [], stats: { pending: 0, homeVisits: 0, completed: 0, canceled: 0 }, recents: [] });

        const appointments = await prisma.appointment.findMany({
            where: {
                professionalId: prof.id,
                ...(dateFilter && { scheduledDate: dateFilter })
            },
            include: {
                patient: { include: { user: true } },
                messages: { orderBy: { createdAt: 'asc' } },
                prescriptions: true
            },
            orderBy: { createdAt: 'desc' }
        });

        const stats = {
            pending: appointments.filter(a => a.status === 'PENDING').length,
            homeVisits: appointments.filter(a => a.status === 'CONFIRMED').length,
            completed: appointments.filter(a => a.status === 'COMPLETED').length,
            canceled: appointments.filter(a => a.status === 'CANCELED').length
        };

        const recents = appointments.slice(0, 7);
        const missingBankFields = getMissingBankFields(prof);
        const bankCompletionPercentage = getBankCompletionPercentage(missingBankFields);

        res.status(200).json({
            appointments,
            stats,
            recents,
            profile: prof,
            missingBankFields,
            bankCompletionPercentage,
            isBankDetailsComplete: missingBankFields.length === 0
        });
    } catch (error) {
        console.error("Dashboard error:", error);
        res.status(500).json({ message: "Error fetching dashboard", error: error.message });
    }
};

exports.cancelAppointment = async (req, res) => {
    try {
        const { id } = req.params;
        const appointment = await prisma.appointment.update({
            where: { id },
            data: { status: 'CANCELED_BY_DOCTOR' },
            include: { patient: { include: { user: true } }, professional: { include: { user: true } } }
        });
        
        await notificationService.sendNotification(
            appointment.patient.userId,
            "Appointment Canceled",
            `Dr. ${appointment.professional.user.fullName} has canceled your appointment.`,
            "APPOINTMENT",
            appointment.id
        );
        
        res.status(200).json({ message: "Appointment canceled" });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error canceling" });
    }
};

exports.confirmAppointment = async (req, res) => {
    try {
        const { id } = req.params;
        const appointment = await prisma.appointment.update({
            where: { id },
            data: { status: 'CONFIRMED' },
            include: { patient: { include: { user: true } }, professional: { include: { user: true } } }
        });

        await notificationService.sendNotification(
            appointment.patient.userId,
            "Appointment Confirmed",
            `Your appointment with Dr. ${appointment.professional.user.fullName} has been confirmed.`,
            "APPOINTMENT",
            appointment.id
        );

        res.status(200).json({ message: "Appointment confirmed" });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error confirming" });
    }
};

exports.completeAppointment = async (req, res) => {
    try {
        const { id } = req.params;

        const selectedMethod = req.body.paymentMethod;

        const appointment = await prisma.appointment.findUnique({
            where: { id },
            include: {
                patient: { include: { user: true } },
                professional: { include: { user: true } }
            }
        });

        if (!appointment) {
            return res.status(404).json({ message: "Appointment not found" });
        }

        if (appointment.status !== "COMPLETED") {
            const roundMoney = (v) => Math.round((Number(v) || 0) * 100) / 100;
            const totalFee = roundMoney(appointment.totalAmount);
            const initialMethod = appointment.paymentMethod || "CASH";
            const finalMethod = selectedMethod || initialMethod;
            const wasSwitched = selectedMethod && selectedMethod !== appointment.paymentMethod;
            const switchNote = wasSwitched ? ` [Payment Method Switched from ${initialMethod} to ${finalMethod}]` : '';

            let commissionPercent = 30;
            try {
                const setting = await prisma.systemSetting.findUnique({
                    where: { key: "COMMISSION_PERCENTAGE" }
                });
                if (setting && setting.value) {
                    commissionPercent = parseFloat(setting.value);
                }
            } catch (setErr) {}

            const commissionAmount = roundMoney(totalFee * (commissionPercent / 100));
            const professionalIncome = roundMoney(totalFee - commissionAmount);

            await prisma.$transaction(async (tx) => {
                const freshApt = await tx.appointment.findUnique({ where: { id } });
                if (!freshApt || freshApt.status === "COMPLETED") return;

                const existingWalletTx = await tx.walletTransaction.findFirst({
                    where: { appointmentId: appointment.id }
                });

                if (finalMethod === "CARD") {
                    // For CARD payment: If patient already paid online earlier AND no wallet tx exists yet, credit now.
                    // If a wallet tx already exists (from PayHere webhook or verifyAppointmentPayment), NEVER double-credit!
                    if (freshApt.paymentStatus === "PAID" && !existingWalletTx && totalFee > 0) {
                        const freshProf = await tx.professionalProfile.findUnique({ where: { id: appointment.professional.id } });
                        const currentBalance = roundMoney(freshProf?.walletBalance || 0);
                        const newBalance = roundMoney(currentBalance + professionalIncome);

                        await tx.professionalProfile.update({
                            where: { id: appointment.professional.id },
                            data: { walletBalance: newBalance }
                        });
                        await tx.walletTransaction.create({
                            data: {
                                professionalId: appointment.professional.id,
                                appointmentId: appointment.id,
                                amount: professionalIncome,
                                type: "CREDIT",
                                paymentMethod: "CARD",
                                totalFee: totalFee,
                                commissionAmount: commissionAmount,
                                description: `Card Payment Cleared${switchNote} (Total: Rs. ${totalFee.toFixed(2)}, Platform Fee: Rs. ${commissionAmount.toFixed(2)}, Your Share: +Rs. ${professionalIncome.toFixed(2)})`,
                                balanceAfter: newBalance
                            }
                        });
                    }
                    await tx.appointment.update({
                        where: { id },
                        data: {
                            status: "COMPLETED",
                            paymentMethod: "CARD",
                            completedAt: new Date()
                        }
                    });
                } else {
                    // Cash payment -> Collected by doctor on visit, company commission is debited (-)
                    if (!existingWalletTx && totalFee > 0) {
                        const walletChange = roundMoney(-commissionAmount);
                        const freshProf = await tx.professionalProfile.findUnique({ where: { id: appointment.professional.id } });
                        const currentBalance = roundMoney(freshProf?.walletBalance || 0);
                        const newBalance = roundMoney(currentBalance + walletChange);

                        await tx.professionalProfile.update({
                            where: { id: appointment.professional.id },
                            data: { walletBalance: newBalance }
                        });
                        await tx.walletTransaction.create({
                            data: {
                                professionalId: appointment.professional.id,
                                appointmentId: appointment.id,
                                amount: walletChange,
                                type: "DEBIT",
                                paymentMethod: "CASH",
                                totalFee: totalFee,
                                commissionAmount: commissionAmount,
                                description: `Cash Collected by Doctor${switchNote} (Total: Rs. ${totalFee.toFixed(2)}, Platform Fee Due: -Rs. ${commissionAmount.toFixed(2)})`,
                                balanceAfter: newBalance
                            }
                        });
                    }
                    await tx.appointment.update({
                        where: { id },
                        data: {
                            status: "COMPLETED",
                            paymentMethod: "CASH",
                            paymentStatus: "PAID",
                            completedAt: new Date()
                        }
                    });
                }
            });
        }

        try {
            const profRole = appointment.professional?.user?.role;
            const profDisplayName = profRole === 'DOCTOR'
                ? `Dr. ${appointment.professional.user.fullName}`
                : appointment.professional.user.fullName;
            const totalFee = Number(appointment.totalAmount) || 0;
            const finalMethod = selectedMethod || appointment.paymentMethod || 'CASH';

            let completionMsg = `Your appointment with ${profDisplayName} has been completed.`;
            if (finalMethod === 'CARD' && appointment.paymentStatus !== 'PAID' && totalFee > 0) {
                completionMsg = `Your appointment with ${profDisplayName} is complete. Please proceed to pay Rs. ${totalFee.toFixed(2)} via Card in the app.`;
            } else if (totalFee > 0) {
                completionMsg = `Your appointment with ${profDisplayName} is complete. Payment of Rs. ${totalFee.toFixed(2)} (${finalMethod}) has been recorded.`;
            }

            await notificationService.sendNotification(
                appointment.patient.userId,
                "Appointment Completed ✅",
                completionMsg,
                "APPOINTMENT",
                appointment.id
            );
        } catch (notiError) {}

        return res.status(200).json({ message: "Appointment Completed and Payment processed successfully!" });
    } catch (error) {
        console.log("Complete Appointment Error:", error);
        return res.status(500).json({ message: "Error completing appointment!", error: error.message });
    }
};

exports.issuePrescription = async (req, res) => {
    try {
        const { appointmentId, patientId, notes } = req.body;
        const prof = await prisma.professionalProfile.findUnique({ where: { userId: req.user.id } });
        if (!prof) return res.status(404).json({ message: "Professional profile not found" });

        await prisma.prescription.create({
            data: {
                appointmentId,
                patientId,
                professionalId: prof.id,
                notes
            }
        });

        const appointment = await prisma.appointment.update({
            where: { id: appointmentId },
            data: { status: 'COMPLETED', completedAt: new Date() },
            include: { patient: { include: { user: true } } }
        });

        await notificationService.sendNotification(
            appointment.patient.userId,
            "Prescription Issued",
            `Dr. ${req.user.fullName} has issued a prescription for your recent visit.`,
            "PRESCRIPTION",
            appointmentId
        );

        res.status(201).json({ message: "Prescription issued" });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error issuing prescription" });
    }
};

exports.getActiveSOS = async (req, res) => {
    try {
        const profile = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id },
        });

        // Fetch unassigned SOS requests (waiting for a paramedic)
        const activeSOS = await prisma.emergencySOS.findMany({
            where: { status: { in: ["TRIGGERED", "TRIGGERED_EMERGENCY", "TRIGGERED_TRANSPORT"] } },
            include: {
                patient: { include: { user: true } }
            },
            orderBy: { triggeredAt: 'desc' }
        });

        // Also fetch any SOS currently accepted by THIS paramedic (in-progress)
        let myAcceptedSOS = null;
        if (profile) {
            myAcceptedSOS = await prisma.emergencySOS.findFirst({
                where: {
                    paramedicId: profile.id,
                    status: "ACCEPTED"
                },
                include: {
                    patient: { include: { user: true } }
                }
            });
        }

        return res.status(200).json({ 
            message: 'Active SOS fetched successfully', 
            activeSOS,
            myAcceptedSOS
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

exports.acceptSOS = async (req, res) => {
    try {
        const { id: sosId } = req.params;
        const profile = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id },
            include: { user: true }
        });

        if (!profile) return res.status(404).json({ message: "Profile not found" });

        // 1. Check if the SOS exists and is still unassigned
        const existingSOS = await prisma.emergencySOS.findUnique({
            where: { id: sosId },
            include: { paramedic: { include: { user: true } } }
        });

        if (!existingSOS) {
            return res.status(404).json({ message: "SOS request not found or has been cancelled." });
        }

        if (existingSOS.status !== "TRIGGERED" && 
            existingSOS.status !== "TRIGGERED_EMERGENCY" && 
            existingSOS.status !== "TRIGGERED_TRANSPORT") {
            const acceptedByName = existingSOS.paramedic?.fullName || existingSOS.paramedic?.user?.fullName || "another paramedic";
            return res.status(409).json({ 
                alreadyAccepted: true,
                message: `This SOS has already been accepted by ${acceptedByName}.` 
            });
        }

        // 2. Atomically assign to this paramedic
        const updatedSOS = await prisma.emergencySOS.update({
            where: { id: sosId },
            data: {
                status: "ACCEPTED", 
                paramedicId: profile.id
            },
            include: { 
                patient: { include: { user: true } },
                paramedic: { include: { user: true } }
            }
        });

        // 3. Mark paramedic as BUSY/ON_DUTY
        await prisma.professionalProfile.update({
            where: { id: profile.id },
            data: { availabilityStatus: 'ON_DUTY' }
        });

        // 4. Notify patient that this specific paramedic is rushing to their location
        const driverName = profile.user?.fullName || profile.fullName || "Ambulance Paramedic";
        const vehicleNumber = profile.ambulanceVehicleNumber ? ` (${profile.ambulanceVehicleNumber})` : '';
        await notificationService.sendNotification(
            updatedSOS.patient.userId,
            "Ambulance Dispatched! 🚑",
            `${driverName}${vehicleNumber} has accepted your emergency request and is rushing to your location!`,
            "SOS",
            updatedSOS.id
        );

        return res.status(200).json({ message: 'SOS accepted successfully', updatedSOS });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

exports.addAppointmentMessage = async (req, res) => {
    try {
        const { id } = req.params;
        const { text } = req.body;

        const appointment = await prisma.appointment.findUnique({
            where: { id },
            include: { patient: true, professional: { include: { user: true } } }
        });

        if (!appointment) return res.status(404).json({ message: 'Appointment not found' });

        const message = await prisma.appointmentMessage.create({
            data: {
                appointmentId: id,
                sender: 'PROFESSIONAL',
                text
            }
        });

        await notificationService.sendNotification(
            appointment.patient.userId,
            "New Message",
            `Dr. ${appointment.professional.user.fullName} sent you a message.`,
            "MESSAGE",
            id
        );

        return res.status(201).json({ message: 'Message sent', data: message });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};


exports.deleteAppointment = async(req, res) => {
    try {
        const { id } = req.params;
        await prisma.appointmentMessage.deleteMany({ where: { appointmentId: id } });
        const prescriptions = await prisma.prescription.findMany({ where: { appointmentId: id } });
        for (const rx of prescriptions) {
            await prisma.prescriptionItem.deleteMany({ where: { prescriptionId: rx.id } });
            await prisma.prescription.delete({ where: { id: rx.id } });
        }
        await prisma.appointment.delete({ where: { id } });
        res.status(200).json({ success: true, message: 'Appointment deleted' });
    } catch(err) {
        if (err.code === 'P2025') {
            return res.status(200).json({ success: true, message: 'Appointment already deleted' });
        }
        console.error('Delete error:', err);
        res.status(500).json({ success: false, message: 'Failed to delete appointment' });
    }
};


exports.completeSOS = async (req, res) => {
    try {
        const { id } = req.params;
        const { paymentMethod, totalAmount } = req.body;

        const existing = await prisma.emergencySOS.findUnique({
            where: { id },
            include: {
                patient: { include: { user: true } },
                paramedic: { include: { user: true } }
            }
        });

        if (!existing) {
            return res.status(404).json({ message: "SOS record not found" });
        }

        if (existing.status === 'COMPLETED') {
            return res.status(200).json({
                message: "SOS already completed",
                sos: existing
            });
        }

        const roundMoney = (v) => Math.round((Number(v) || 0) * 100) / 100;
        const fee = roundMoney(Number(totalAmount) || Number(existing.paramedic?.bookingFee) || 0);
        const method = (paymentMethod || 'CASH').toUpperCase();
        const paymentStatus = 'PAID';

        // Update SOS Record
        const sos = await prisma.emergencySOS.update({
            where: { id },
            data: { 
                status: 'COMPLETED',
                totalAmount: fee,
                paymentMethod: method,
                paymentStatus: paymentStatus,
                completedAt: new Date()
            },
            include: { patient: { include: { user: true } }, paramedic: { include: { user: true } } }
        });
        
        // Auto-rate the paramedic for SOS (5 stars)
        if (sos.paramedicId && sos.patientId) {
            try {
                await prisma.review.create({
                    data: {
                        patientId: sos.patientId,
                        professionalId: sos.paramedicId,
                        rating: 5,
                        comment: `Auto-generated 5-Star rating for Emergency Transport (Payment: ${method}).`
                    }
                });
                
                // Recalculate average rating
                const allReviews = await prisma.review.findMany({ where: { professionalId: sos.paramedicId }});
                const avgRating = allReviews.reduce((sum, r) => sum + r.rating, 0) / (allReviews.length || 1);
                await prisma.professionalProfile.update({
                    where: { id: sos.paramedicId },
                    data: { rating: avgRating, availabilityStatus: 'AVAILABLE' }
                });
            } catch (revErr) {
                console.error("Auto rating error:", revErr.message);
            }
        }

        // Wallet Accounting & Platform Commission (Similar to appointments)
        if (sos.paramedicId && fee > 0) {
            try {
                let commissionPercent = 15; // default 15% platform commission on emergency transport
                try {
                    const setting = await prisma.systemSetting.findUnique({
                        where: { key: "COMMISSION_PERCENTAGE" }
                    });
                    if (setting && setting.value) {
                        commissionPercent = parseFloat(setting.value);
                    }
                } catch (setErr) {}

                const commissionAmount = roundMoney(fee * (commissionPercent / 100));
                const paramedicIncome = roundMoney(fee - commissionAmount);

                await prisma.$transaction(async (tx) => {
                    const prof = await tx.professionalProfile.findUnique({
                        where: { id: sos.paramedicId }
                    });
                    if (!prof) return;

                    let walletChange = 0;
                    let transactionType = 'CREDIT';
                    let description = '';

                    if (method === 'CARD') {
                        walletChange = paramedicIncome;
                        transactionType = 'CREDIT';
                        description = `Emergency SOS Card Payment (Total: Rs. ${fee.toFixed(2)}, Platform Fee: Rs. ${commissionAmount.toFixed(2)}, Earned: +Rs. ${paramedicIncome.toFixed(2)})`;
                    } else {
                        walletChange = roundMoney(-commissionAmount);
                        transactionType = 'DEBIT';
                        description = `Emergency SOS Cash Payment Commission (Total Collected: Rs. ${fee.toFixed(2)}, Platform Fee Deducted: -Rs. ${commissionAmount.toFixed(2)})`;
                    }

                    const newBalance = roundMoney((prof.walletBalance || 0) + walletChange);

                    await tx.professionalProfile.update({
                        where: { id: prof.id },
                        data: { walletBalance: newBalance }
                    });

                    await tx.walletTransaction.create({
                        data: {
                            professionalId: prof.id,
                            amount: walletChange,
                            type: transactionType,
                            paymentMethod: method,
                            totalFee: fee,
                            commissionAmount: commissionAmount,
                            description: description,
                            balanceAfter: newBalance
                        }
                    });
                });
            } catch (walletErr) {
                console.error("SOS Wallet transaction error:", walletErr.message);
            }
        }

        // Notify Patient with Ride & Payment Summary
        await notificationService.sendNotification(
            sos.patient.userId,
            "Emergency Ride Completed 🚑",
            `Transport complete! Total: Rs. ${fee.toFixed(2)} (${method} Payment). Thank you for using our emergency response!`,
            "SOS_COMPLETED",
            sos.id
        );

        res.status(200).json({ 
            message: "SOS completed successfully", 
            sos,
            paymentSummary: {
                totalAmount: fee,
                paymentMethod: method,
                paymentStatus: paymentStatus
            }
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error completing SOS" });
    }
};

exports.getProfile = async (req, res) => {
    try {
        const profile = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id },
            include: { user: true }
        });
        if (!profile) return res.status(404).json({ message: 'Profile not found' });
        const missingBankFields = getMissingBankFields(profile);
        const bankCompletionPercentage = getBankCompletionPercentage(missingBankFields);
        res.status(200).json({
            ...profile,
            missingBankFields,
            bankCompletionPercentage,
            isBankDetailsComplete: missingBankFields.length === 0
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Error fetching profile' });
    }
};

exports.updateProfile = async (req, res) => {
    try {
        const { 
            bookingFee, 
            workingHospital, 
            locationLat, 
            locationLng, 
            serviceRadius, 
            serveEverywhere, 
            availabilityStatus,
            phone,
            address,
            profileImage,
            currentPassword,
            newPassword,
            visitStartHour,
            visitEndHour,
            visitDays,
            bankName,
            bankAccountNumber,
            bankAccountHolderName,
            bankBranchName
        } = req.body;
        
        const profile = await prisma.professionalProfile.findUnique({ 
            where: { userId: req.user.id },
            include: { user: true }
        });
        if (!profile) return res.status(404).json({ message: 'Profile not found' });

        // Compute effective bank details (incoming values or existing saved values)
        const effectiveBank = {
            bankName: bankName !== undefined ? (String(bankName).trim() || null) : profile.bankName,
            bankAccountNumber: bankAccountNumber !== undefined ? (String(bankAccountNumber).trim() || null) : profile.bankAccountNumber,
            bankAccountHolderName: bankAccountHolderName !== undefined ? (String(bankAccountHolderName).trim() || null) : profile.bankAccountHolderName,
            bankBranchName: bankBranchName !== undefined ? (String(bankBranchName).trim() || null) : profile.bankBranchName,
        };

        const effectiveMissingBank = getMissingBankFields(effectiveBank);
        const isSettingLocation =
            (locationLat !== undefined && locationLat !== null && locationLat !== profile.locationLat) ||
            (locationLng !== undefined && locationLng !== null && locationLng !== profile.locationLng);

        // Enforce 100% bank account details before allowing working location setup
        if (isSettingLocation && effectiveMissingBank.length > 0) {
            const pct = getBankCompletionPercentage(effectiveMissingBank);
            const labels = effectiveMissingBank.map(f => BANK_FIELD_LABELS[f] || f).join(', ');
            return res.status(400).json({
                code: 'BANK_DETAILS_INCOMPLETE',
                missingBankFields: effectiveMissingBank,
                bankCompletionPercentage: pct,
                message: `Your bank account details are only ${pct}% complete. Please fill in ${labels} before setting up your working location.`
            });
        }

        // If user wants to update password
        if (newPassword) {
            if (!currentPassword) {
                return res.status(400).json({ message: 'Current password is required to change password' });
            }
            const isMatch = await bcrypt.compare(currentPassword, profile.user.passwordHash);
            if (!isMatch) {
                const settings = await prisma.systemSetting.findMany({
                    where: { key: { in: ['SUPPORT_PHONE', 'SUPPORT_EMAIL'] } }
                });
                const contact = {};
                settings.forEach(s => contact[s.key] = s.value);
                const helpPhone = contact.SUPPORT_PHONE || '0112345678';
                const helpEmail = contact.SUPPORT_EMAIL || 'admin@medicalcare.com';

                return res.status(400).json({ 
                    message: `Current password is incorrect. If you forgot your password, please contact Admin at Phone: ${helpPhone} or Email: ${helpEmail} to reset your account.`,
                    adminContact: { phone: helpPhone, email: helpEmail }
                });
            }
            if (newPassword.length < 6) {
                return res.status(400).json({ message: 'New password must be at least 6 characters long' });
            }
            const newHash = await bcrypt.hash(newPassword, 10);
            await prisma.user.update({
                where: { id: req.user.id },
                data: { passwordHash: newHash }
            });
        }

        // If phone or address changed on User/Profile
        if (phone !== undefined) {
            await prisma.user.update({
                where: { id: req.user.id },
                data: { phone }
            });
        }

        let savedProfileImage = profile.profileImage;
        if (profileImage !== undefined) {
            if (profileImage && profileImage.startsWith('data:image')) {
                savedProfileImage = saveBase64Image(profileImage, 'professionals');
            } else {
                savedProfileImage = profileImage;
            }
        }

        const updated = await prisma.professionalProfile.update({
            where: { id: profile.id },
            data: {
                bookingFee: bookingFee !== undefined ? parseFloat(bookingFee) : profile.bookingFee,
                workingHospital: workingHospital !== undefined ? workingHospital : profile.workingHospital,
                address: address !== undefined ? address : profile.address,
                profileImage: savedProfileImage,
                locationLat: locationLat !== undefined ? parseFloat(locationLat) : profile.locationLat,
                locationLng: locationLng !== undefined ? parseFloat(locationLng) : profile.locationLng,
                serviceRadius: serviceRadius !== undefined ? parseInt(serviceRadius) : profile.serviceRadius,
                serveEverywhere: serveEverywhere !== undefined ? serveEverywhere : profile.serveEverywhere,
                availabilityStatus: availabilityStatus !== undefined ? availabilityStatus : profile.availabilityStatus,
                visitStartHour: visitStartHour !== undefined ? visitStartHour : profile.visitStartHour,
                visitEndHour: visitEndHour !== undefined ? visitEndHour : profile.visitEndHour,
                visitDays: visitDays !== undefined ? visitDays : profile.visitDays,
                bankName: effectiveBank.bankName,
                bankAccountNumber: effectiveBank.bankAccountNumber,
                bankAccountHolderName: effectiveBank.bankAccountHolderName,
                bankBranchName: effectiveBank.bankBranchName
            },
            include: { user: true }
        });

        const missingBankFields = getMissingBankFields(updated);
        const bankCompletionPercentage = getBankCompletionPercentage(missingBankFields);
        
        res.status(200).json({
            message: 'Profile updated successfully',
            profile: updated,
            missingBankFields,
            bankCompletionPercentage,
            isBankDetailsComplete: missingBankFields.length === 0
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Error updating profile', error: error.message });
    }
};

// ==============================
// PROFESSIONAL PACKAGES API
// ==============================

exports.getMyPackages = async (req, res) => {
    try {
        const prof = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id }
        });
        if (!prof) return res.status(404).json({ message: "Professional profile not found" });

        const packages = await prisma.professionalPackage.findMany({
            where: { professionalId: prof.id },
            orderBy: { createdAt: 'desc' }
        });

        res.status(200).json({ packages });
    } catch (error) {
        console.error("Get packages error:", error);
        res.status(500).json({ message: "Failed to fetch packages" });
    }
};

exports.createPackage = async (req, res) => {
    try {
        const prof = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id }
        });
        if (!prof) return res.status(404).json({ message: "Professional profile not found" });

        const { title, description, price, includeBookingFee, durationMinutes, durationType, durationValue, sessionsCount } = req.body;
        if (!title || price === undefined) {
            return res.status(400).json({ message: "Package title and price are required" });
        }

        const newPackage = await prisma.professionalPackage.create({
            data: {
                professionalId: prof.id,
                title: title.trim(),
                description: description ? description.trim() : null,
                price: parseFloat(price) || 0,
                includeBookingFee: Boolean(includeBookingFee),
                durationMinutes: durationMinutes ? parseInt(durationMinutes) : 45,
                durationType: durationType || 'MINUTES',
                durationValue: durationValue ? parseInt(durationValue) : 1,
                sessionsCount: sessionsCount ? parseInt(sessionsCount) : 1,
                isActive: true
            }
        });

        res.status(201).json({ message: "Package created successfully", package: newPackage });
    } catch (error) {
        console.error("Create package error:", error);
        res.status(500).json({ message: "Failed to create package", error: error.message });
    }
};

exports.updatePackage = async (req, res) => {
    try {
        const prof = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id }
        });
        if (!prof) return res.status(404).json({ message: "Professional profile not found" });

        const { id } = req.params;
        const existing = await prisma.professionalPackage.findFirst({
            where: { id, professionalId: prof.id }
        });
        if (!existing) return res.status(404).json({ message: "Package not found" });

        const { title, description, price, includeBookingFee, durationMinutes, durationType, durationValue, sessionsCount, isActive } = req.body;

        const updated = await prisma.professionalPackage.update({
            where: { id },
            data: {
                ...(title !== undefined && { title: title.trim() }),
                ...(description !== undefined && { description: description ? description.trim() : null }),
                ...(price !== undefined && { price: parseFloat(price) || 0 }),
                ...(includeBookingFee !== undefined && { includeBookingFee: Boolean(includeBookingFee) }),
                ...(durationMinutes !== undefined && { durationMinutes: parseInt(durationMinutes) || 45 }),
                ...(durationType !== undefined && { durationType: durationType }),
                ...(durationValue !== undefined && { durationValue: parseInt(durationValue) || 1 }),
                ...(sessionsCount !== undefined && { sessionsCount: parseInt(sessionsCount) || 1 }),
                ...(isActive !== undefined && { isActive: Boolean(isActive) })
            }
        });

        res.status(200).json({ message: "Package updated successfully", package: updated });
    } catch (error) {
        console.error("Update package error:", error);
        res.status(500).json({ message: "Failed to update package" });
    }
};

exports.deletePackage = async (req, res) => {
    try {
        const prof = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id }
        });
        if (!prof) return res.status(404).json({ message: "Professional profile not found" });

        const { id } = req.params;
        const existing = await prisma.professionalPackage.findFirst({
            where: { id, professionalId: prof.id }
        });
        if (!existing) return res.status(404).json({ message: "Package not found" });

        await prisma.professionalPackage.delete({
            where: { id }
        });

        res.status(200).json({ message: "Package deleted successfully" });
    } catch (error) {
        console.error("Delete package error:", error);
        res.status(500).json({ message: "Failed to delete package" });
    }
};
