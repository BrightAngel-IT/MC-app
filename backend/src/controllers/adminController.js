const prisma = require('../../db');
const { getDateFilter } = require('../utils/dateFilter');
const { sendNotification } = require('../services/notificationService');

exports.getPending = async(req,res)=>{
    try{
        const pendingUsers = await prisma.user.findMany({
            where: {verificationStatus: "PENDING"},
            include: {
                professionalProfile: true,
                pharmacistProfile: true,
            }
        });

        return res.status(200).json({message: 'Pending users fetched successfully', pendingUsers});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
};

exports.approveUser = async(req,res)=>{
    try{
        const {userId} = req.params;
        const updatedUser = await prisma.user.update({
            where: {id: userId},
            data: {verificationStatus: "APPROVED"}
        });

        // Record approval timestamp in ActivityLog so it is permanently tracked
        try {
            await prisma.activityLog.create({
                data: {
                    userId: userId,
                    actionType: 'ACCOUNT_APPROVED',
                    description: `User account approved by admin (${req.user?.fullName || req.user?.email || 'Admin'})`
                }
            });
        } catch (logErr) {
            console.log('Error creating approval activity log:', logErr.message);
        }

        // Notify the approved healthcare professional / pharmacist / elder home
        try {
            const roleLabel = (updatedUser.role || 'Account').replace(/_/g, ' ');
            await sendNotification(
                userId,
                'Registration Approved! ✅',
                `Congratulations ${updatedUser.fullName}! Your ${roleLabel} registration documents have been verified and approved by Admin. You can now use all features.`,
                'ACCOUNT_APPROVED',
                userId
            );
        } catch (notifErr) {
            console.log('Error sending approval notification:', notifErr.message);
        }

        return res.status(200).json({message: 'User approved successfully', updatedUser});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
};

exports.rejectUser = async(req,res)=>{
    try{
        const {userId} = req.params;
        const updatedUser = await prisma.user.update({
            where: {id: userId},
            data: {verificationStatus: "REJECTED"}
        });

        try {
            const roleLabel = (updatedUser.role || 'Account').replace(/_/g, ' ');
            await sendNotification(
                userId,
                'Registration Application Update',
                `Hello ${updatedUser.fullName}, your ${roleLabel} registration documents were not approved by Admin. Please contact support for more details.`,
                'ACCOUNT_REJECTED',
                userId
            );
        } catch (notifErr) {
            console.log('Error sending rejection notification:', notifErr.message);
        }

        return res.status(200).json({message: 'User rejected successfully', updatedUser});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
};

exports.undoRejectUser = async(req,res)=>{
    try{
        const {userId} = req.params;
        const updatedUser = await prisma.user.update({
            where: {id: userId},
            data: {verificationStatus: "PENDING"}
        });

        try {
            await sendNotification(
                userId,
                'Application Under Review',
                `Hello ${updatedUser.fullName}, Admin has moved your registration application back to pending review.`,
                'ACCOUNT_PENDING',
                userId
            );
        } catch (notifErr) {
            console.log('Error sending undo-reject notification:', notifErr.message);
        }

        return res.status(200).json({message: 'User returned to pending successfully', updatedUser});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
};

exports.getRejected = async(req,res)=>{
    try{
        const rejectedUsers = await prisma.user.findMany({
            where: {verificationStatus: "REJECTED"},
            include: {
                professionalProfile: true,
                pharmacistProfile: true,
            }
        });

        return res.status(200).json({message: 'Rejected users fetched successfully', rejectedUsers});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
};

exports.deleteUser = async(req,res)=>{
    try{
        const {userId} = req.params;
        
        // Find user to check if they are rejected
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                professionalProfile: true,
                pharmacistProfile: true,
                adminProfile: true
            }
        });

        if (user && user.verificationStatus === 'REJECTED') {
            // Find idCardNumber if any
            let idCardNum = null;
            if (user.professionalProfile) idCardNum = user.professionalProfile.idCardNumber;
            else if (user.pharmacistProfile) idCardNum = user.pharmacistProfile.idCardNumber;
            else if (user.adminProfile) idCardNum = user.adminProfile.idCardNumber;

            // Add to blacklist
            await prisma.rejectedRecord.create({
                data: {
                    email: user.email,
                    phone: user.phone || null,
                    idCardNumber: idCardNum || null
                }
            });
        }

        // Delete related profiles first to avoid foreign key constraint errors
        await prisma.professionalProfile.deleteMany({ where: { userId } });
        await prisma.pharmacistProfile.deleteMany({ where: { userId } });
        await prisma.patientProfile.deleteMany({ where: { userId } });
        await prisma.adminProfile.deleteMany({ where: { userId } });
        
        await prisma.user.delete({
            where: {id: userId}
        });
        return res.status(200).json({message: 'User deleted successfully'});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error - make sure cascade delete is setup or delete relations first."});
    }
};

exports.getAllUsers = async(req,res) => {
    try {
        const users = await prisma.user.findMany({
            include: {
                patientProfile: true,
                professionalProfile: {
                    include: {
                        elderHomeServices: true,
                        elderHomePosts: {
                            take: 5,
                            orderBy: { createdAt: 'desc' }
                        },
                        payoutRequests: {
                            orderBy: { createdAt: 'desc' }
                        }
                    }
                },
                pharmacistProfile: true,
                activityLogs: {
                    where: { actionType: 'ACCOUNT_APPROVED' },
                    orderBy: { createdAt: 'desc' },
                    take: 1
                }
            },
            orderBy: { createdAt: 'desc' }
        });
        return res.status(200).json({message: 'Users fetched successfully', users});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
};

exports.getStats = async (req,res)=>{
    try {
        const { filter, customStart, customEnd } = req.query;
        const dateFilter = getDateFilter(filter, customStart, customEnd);
        const whereClause = dateFilter ? { createdAt: dateFilter } : {};

        const patients = await prisma.user.count({where: {role: "PATIENT", ...whereClause}});
        const doctors = await prisma.user.count({where: {role: "DOCTOR", ...whereClause}});
        const vendors = await prisma.user.count({where: {role: "PHARMACIST", ...whereClause}});
        const totalUsers = await prisma.user.count({where: whereClause});
        
        const pendingCount = await prisma.user.count({where: {verificationStatus: "PENDING", role: { notIn: ["PATIENT", "ADMIN"] }, ...whereClause}});
        const approvedCount = await prisma.user.count({where: {verificationStatus: "APPROVED", role: { notIn: ["PATIENT", "ADMIN"] }, ...whereClause}});
        const rejectedCount = await prisma.user.count({where: {verificationStatus: "REJECTED", role: { notIn: ["PATIENT", "ADMIN"] }, ...whereClause}});
        
        const aptWhereClause = dateFilter ? { createdAt: dateFilter } : {};
        const totalAppointments = await prisma.appointment.count({where: aptWhereClause});
        const totalCompletedAppointments = await prisma.appointment.count({where: {status: "COMPLETED", ...aptWhereClause}});
        const totalInProgressAppointments = await prisma.appointment.count({where: {status: "IN_PROGRESS", ...aptWhereClause}});

        const stats = {
            patients: patients,
            doctors: doctors,
            vendors: vendors,
            total: totalUsers,
            pending: pendingCount,
            approved: approvedCount,
            rejected: rejectedCount,
            totalAppointments: totalAppointments,
            completedAppointments: totalCompletedAppointments,
            inProgressAppointments: totalInProgressAppointments
        };

        const recents = await prisma.user.findMany({
            where: whereClause,
            orderBy: { createdAt: 'desc' },
            take: 7,
            select: { id: true, fullName: true, role: true, email: true, createdAt: true, verificationStatus: true }
        });
        
        return res.status(200).json({message: 'Stats fetched successfully', stats, recents});
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Internal server error"});
    }
}
exports.getSettings = async(req, res) => {
    try {
        const settings = await prisma.systemSetting.findMany();
        let formatted = {};
        settings.forEach(s => formatted[s.key] = s.value);
        res.status(200).json(formatted);
    } catch(err) {
        res.status(500).json({message: 'Error fetching settings'});
    }
};

exports.updateSetting = async(req, res) => {
    try {
        const { key, value } = req.body;
        await prisma.systemSetting.upsert({
            where: { key },
            update: { value: String(value) },
            create: { key, value: String(value) }
        });
        res.status(200).json({message: 'Setting updated'});
    } catch(err) {
        res.status(500).json({message: 'Error updating setting'});
    }
};

exports.getAllAppointments = async(req, res) => {
    try {
        const { status, search } = req.query;
        let where = {};
        if (status && status !== 'ALL') {
            where.status = status;
        }
        if (search) {
            where.OR = [
                // Patient matches
                { patient: { fullName: { contains: search } } },
                { patient: { address: { contains: search } } },
                { patient: { emergencyContact: { contains: search } } },
                { patient: { user: { fullName: { contains: search } } } },
                { patient: { user: { phone: { contains: search } } } },
                { patient: { user: { email: { contains: search } } } },

                // Professional matches
                { professional: { fullName: { contains: search } } },
                { professional: { address: { contains: search } } },
                { professional: { specialization: { contains: search } } },
                { professional: { workingHospital: { contains: search } } },
                { professional: { user: { fullName: { contains: search } } } },
                { professional: { user: { phone: { contains: search } } } },
                { professional: { user: { email: { contains: search } } } },

                // Appointment details & symptoms/complaints
                { serviceType: { contains: search } },
                { symptoms: { contains: search } },
                { paymentMethod: { contains: search } },

                // Complaint / dispute messages sent within the appointment chat
                { messages: { some: { text: { contains: search } } } }
            ];
        }

        const appointments = await prisma.appointment.findMany({
            where,
            include: {
                patient: { include: { user: true } },
                professional: { include: { user: true } },
                prescriptions: {
                    include: {
                        items: true,
                        orders: {
                            orderBy: { createdAt: 'desc' },
                            include: {
                                pharmacist: {
                                    include: {
                                        user: { select: { fullName: true, phone: true } }
                                    }
                                }
                            }
                        }
                    }
                },
                messages: { orderBy: { createdAt: 'asc' } }
            },
            orderBy: { scheduledDate: 'desc' }
        });

        res.status(200).json({ success: true, appointments });
    } catch(err) {
        console.error('Error fetching admin appointments:', err);
        res.status(500).json({ message: 'Error fetching appointments' });
    }
};
