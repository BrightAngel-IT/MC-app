const prisma = require('../../db');
const { sendNotification, sendNotificationToAdmins } = require('../services/notificationService');

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

exports.getMyWallet = async (req, res) => {
    try {
        const wallet = await prisma.professionalProfile.findUnique({
            where:{userId: req.user.id},
            include: {
                walletTransactions: {
                    orderBy:{createdAt: 'desc'}
                }
            }
        });

        if(!wallet){
            return res.status(404).json({message: 'Doctor not found'});
        }

        // Fetch related appointments for transactions that have appointmentId
        const aptIds = wallet.walletTransactions.map(t => t.appointmentId).filter(Boolean);
        let appointmentsMap = {};
        if (aptIds.length > 0) {
            const appointments = await prisma.appointment.findMany({
                where: { id: { in: aptIds } },
                include: {
                    patient: { include: { user: true } }
                }
            });
            appointments.forEach(a => {
                appointmentsMap[a.id] = a;
            });
        }

        const enrichedTransactions = wallet.walletTransactions.map(tx => {
            const apt = tx.appointmentId ? appointmentsMap[tx.appointmentId] : null;
            return {
                ...tx,
                appointment: apt ? {
                    id: apt.id,
                    serviceType: apt.serviceType,
                    scheduledDate: apt.scheduledDate,
                    status: apt.status,
                    paymentStatus: apt.paymentStatus,
                    locationLat: apt.locationLat,
                    locationLng: apt.locationLng,
                    patientName: apt.patient?.user?.fullName || apt.patient?.fullName || 'Patient',
                    patientPhone: apt.patient?.user?.phone || apt.patient?.emergencyContact || '',
                    patientAddress: apt.patient?.address || ''
                } : null
            };
        });

        const savedBankDetails = {
            bankName: wallet.bankName || '',
            accountNumber: wallet.bankAccountNumber || '',
            accountHolderName: wallet.bankAccountHolderName || '',
            branchName: wallet.bankBranchName || ''
        };
        const isBankDetailsComplete = Boolean(
            savedBankDetails.bankName.trim() &&
            savedBankDetails.accountNumber.trim() &&
            savedBankDetails.accountHolderName.trim() &&
            savedBankDetails.branchName.trim()
        );

        return res.status(200).json({
            walletBalance: wallet.walletBalance,
            isWalletBlocked: wallet.isWalletBlocked,
            savedBankDetails,
            isBankDetailsComplete,
            transactions: enrichedTransactions
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({message: 'Error Fetching Wallet!'});
    }
};

exports.getProfessionalWalletByAdmin = async (req,res) => {
    try {
        const {professionalId} = req.params;
        const prof = await prisma.professionalProfile.findUnique({
            where:{id: professionalId},
            include: {
             user:true,
             walletTransactions:{
                orderBy:{createdAt: 'desc'}
             },
             payoutRequests:{
                orderBy:{createdAt: 'desc'}
             }
            }
        });

        if(!prof){
            return res.status(404).json({message: "Professional Not Found!"});
        }

        return res.status(200).json({
            professionalId: prof.id,
            doctorName: prof.user.fullName,
            walletBalance: prof.walletBalance,
            isWalletBlocked: prof.isWalletBlocked,
            bankDetails: {
                bankName: prof.bankName || '',
                accountNumber: prof.bankAccountNumber || '',
                accountHolderName: prof.bankAccountHolderName || '',
                branchName: prof.bankBranchName || ''
            },
            transactions: prof.walletTransactions,
            payoutRequests: prof.payoutRequests || []
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: 'Error Fetching Wallet!'});
    }
};

// Auto-check and block professionals who have a negative balance with unpaid debit > 30 days
// Or manual block by passing professionalId in body
exports.blockwallets = async (req, res) => {
    try {
        const { professionalId } = req.body;

        // If specific professionalId passed, manually block/toggle
        if (professionalId) {
            const updated = await prisma.professionalProfile.update({
                where: { id: professionalId },
                data: { isWalletBlocked: true },
                include: { user: true }
            });
            await sendNotification(
                updated.userId,
                'Wallet Blocked ⚠️',
                `Your wallet has been blocked by Admin due to outstanding commission dues (Balance: Rs. ${Number(updated.walletBalance || 0).toFixed(2)}). Please settle your dues to continue receiving bookings.`,
                'WALLET',
                updated.id
            );
            return res.status(200).json({ message: `Wallet for ${updated.user.fullName} blocked successfully!`, profile: updated });
        }

        // Automatic block: negative balance and an unsettled DEBIT older than 30 days
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const overdueProfessionals = await prisma.professionalProfile.findMany({
            where: {
                walletBalance: { lt: 0 },
                isWalletBlocked: false,
                walletTransactions: {
                    some: {
                        type: 'DEBIT',
                        createdAt: { lt: thirtyDaysAgo }
                    }
                }
            }
        });

        const blockedIds = overdueProfessionals.map(p => p.id);
        if (blockedIds.length > 0) {
            await prisma.professionalProfile.updateMany({
                where: { id: { in: blockedIds } },
                data: { isWalletBlocked: true }
            });
            await Promise.all(
                overdueProfessionals.map(p =>
                    sendNotification(
                        p.userId,
                        'Wallet Blocked — Overdue Commission ⚠️',
                        `Your wallet has been blocked because your commission dues (Rs. ${Math.abs(Number(p.walletBalance || 0)).toFixed(2)}) are overdue by more than 30 days. Please settle via PayHere in the app.`,
                        'WALLET',
                        p.id
                    )
                )
            );
        }

        return res.status(200).json({
            message: `${blockedIds.length} overdue wallet(s) blocked successfully!`,
            blockedCount: blockedIds.length,
            blockedIds
        });
    } catch (error) {
        console.log("Error in blockwallets:", error);
        return res.status(500).json({ message: "Error blocking wallets!", error: error.message });
    }
};

// Admin unblock wallet once settled
exports.unblockWallet = async (req, res) => {
    try {
        const { professionalId } = req.body;
        if (!professionalId) {
            return res.status(400).json({ message: "professionalId is required" });
        }

        const updated = await prisma.professionalProfile.update({
            where: { id: professionalId },
            data: { isWalletBlocked: false },
            include: { user: true }
        });

        await sendNotification(
            updated.userId,
            'Wallet Unblocked ✅',
            'Your wallet has been unblocked by Admin. You can now continue receiving appointments and services.',
            'WALLET',
            updated.id
        );

        return res.status(200).json({
            message: `Wallet for ${updated.user.fullName} unblocked successfully!`,
            profile: updated
        });
    } catch (error) {
        console.log("Error unblocking wallet:", error);
        return res.status(500).json({ message: "Error unblocking wallet!", error: error.message });
    }
};

// Fetch all blocked wallets for Admin review
exports.findBlockedWallets = async (req, res) => {
    try {
        const blockedProfessionals = await prisma.professionalProfile.findMany({
            where: { isWalletBlocked: true },
            include: {
                user: {
                    select: { fullName: true, email: true, phone: true, role: true }
                },
                walletTransactions: {
                    orderBy: { createdAt: 'desc' },
                    take: 5
                }
            }
        });

        const formatted = blockedProfessionals.map(p => ({
            id: p.id,
            fullName: p.user.fullName,
            email: p.user.email,
            phone: p.user.phone,
            role: p.user.role,
            walletBalance: p.walletBalance,
            isWalletBlocked: p.isWalletBlocked,
            recentTransactions: p.walletTransactions
        }));

        return res.status(200).json({
            count: formatted.length,
            blockedProfessionals: formatted
        });
    } catch (error) {
        console.log("Error in findBlockedWallets:", error);
        return res.status(500).json({ message: "Error fetching blocked wallets!", error: error.message });
    }
};

// Admin Master Financial Ledger: All transactions, all doctor balances, total commissions
exports.getAllFinancialLedger = async (req, res) => {
    try {
        const { type, paymentMethod } = req.query;

        const whereClause = {};
        if (type && type !== 'ALL') whereClause.type = type;
        if (paymentMethod && paymentMethod !== 'ALL') whereClause.paymentMethod = paymentMethod;

        // 1. Fetch line by line transactions across all professionals
        const transactions = await prisma.walletTransaction.findMany({
            where: whereClause,
            include: {
                professional: {
                    include: {
                        user: {
                            select: { fullName: true, email: true, role: true, phone: true }
                        }
                    }
                }
            },
            orderBy: { createdAt: 'desc' },
            take: 250
        });

        // 2. Fetch all professionals with their current wallet balances
        const professionals = await prisma.professionalProfile.findMany({
            include: {
                user: {
                    select: { fullName: true, email: true, role: true, phone: true }
                }
            },
            orderBy: { walletBalance: 'asc' } // Debtor/negative balances first
        });

        // 3. Calculate Platform Overview Totals accurately across ALL transactions
        const allTransactions = await prisma.walletTransaction.findMany({
            select: {
                professionalId: true,
                amount: true,
                type: true,
                paymentMethod: true,
                totalFee: true,
                commissionAmount: true,
                description: true
            }
        });

        let totalCompanyCommission = 0;
        let totalDebitsDue = 0;
        let totalCreditsPayable = 0;
        let totalPayoutsTransferred = 0;
        let totalDueSettledByDoctors = 0;
        let totalGrossBookingVolume = 0;
        const ledgerSumByProf = {};

        allTransactions.forEach(tx => {
            const amt = Number(tx.amount || 0);
            const comm = Number(tx.commissionAmount || 0);
            const fee = Number(tx.totalFee || 0);
            const method = (tx.paymentMethod || '').toUpperCase();
            const desc = (tx.description || '').toLowerCase();

            ledgerSumByProf[tx.professionalId] = roundMoney((ledgerSumByProf[tx.professionalId] || 0) + amt);
            totalCompanyCommission += comm;

            if (method === 'BANK_TRANSFER') {
                totalPayoutsTransferred += Math.abs(amt);
            } else if (tx.type === 'CREDIT' && comm === 0 && desc.includes('settlement')) {
                totalDueSettledByDoctors += Math.abs(amt);
            } else {
                totalGrossBookingVolume += fee;
            }
        });

        totalCompanyCommission = roundMoney(totalCompanyCommission);
        totalPayoutsTransferred = roundMoney(totalPayoutsTransferred);
        totalDueSettledByDoctors = roundMoney(totalDueSettledByDoctors);
        totalGrossBookingVolume = roundMoney(totalGrossBookingVolume);

        let allWalletsBalanced = true;
        const mappedProfessionals = professionals.map(p => {
            const bal = roundMoney(p.walletBalance || 0);
            const ledgerCalculatedBalance = roundMoney(ledgerSumByProf[p.id] || 0);
            const balanceDiff = roundMoney(bal - ledgerCalculatedBalance);
            const isBalanced = Math.abs(balanceDiff) < 0.01;
            if (!isBalanced) allWalletsBalanced = false;

            if (bal < 0) {
                totalDebitsDue = roundMoney(totalDebitsDue + Math.abs(bal));
            } else if (bal > 0) {
                totalCreditsPayable = roundMoney(totalCreditsPayable + bal);
            }

            return {
                id: p.id,
                name: p.user?.fullName || 'Professional',
                doctorName: p.user?.fullName || 'Professional',
                specialization: p.specialization || '',
                role: p.user?.role,
                phone: p.user?.phone,
                walletBalance: bal,
                ledgerCalculatedBalance,
                balanceDiff,
                isBalanced,
                isWalletBlocked: p.isWalletBlocked,
                bankName: p.bankName || '',
                bankAccountNumber: p.bankAccountNumber || '',
                bankAccountHolderName: p.bankAccountHolderName || '',
                bankBranchName: p.bankBranchName || ''
            };
        });

        return res.status(200).json({
            summary: {
                // Primary + alias keys so all clients read exact figures
                totalCompanyCommission,
                totalPlatformCommissionEarned: totalCompanyCommission,
                totalDebitsDue, // Cash commissions owed to Company
                totalDebitsReceivable: totalDebitsDue,
                totalCreditsPayable, // Net earnings owed to Doctors from Card
                totalPayoutsTransferred,
                totalDueSettledByDoctors,
                totalGrossBookingVolume,
                allWalletsBalanced,
                totalTransactionsCount: allTransactions.length,
                totalProfessionalsCount: professionals.length
            },
            professionals: mappedProfessionals,
            transactions: transactions.map(tx => ({
                id: tx.id,
                professionalId: tx.professionalId,
                doctorName: tx.professional?.user?.fullName || 'Doctor',
                doctorRole: tx.professional?.user?.role,
                amount: roundMoney(tx.amount),
                type: tx.type, // 'CREDIT' | 'DEBIT'
                paymentMethod: tx.paymentMethod, // 'CARD' | 'CASH' | 'BANK_TRANSFER'
                totalFee: roundMoney(tx.totalFee),
                commissionAmount: roundMoney(tx.commissionAmount),
                balanceAfter: roundMoney(tx.balanceAfter),
                description: tx.description,
                createdAt: tx.createdAt
            }))
        });
    } catch (error) {
        console.log("Error in getAllFinancialLedger:", error);
        return res.status(500).json({ message: "Error fetching financial ledger", error: error.message });
    }
};

// Initiate PayHere Payment for Doctor Due Settlement
exports.initiatePayHereSettlement = async (req, res) => {
    try {
        const crypto = require('crypto');
        const professional = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id },
            include: { user: true }
        });

        if (!professional) {
            return res.status(404).json({ message: "Professional profile not found." });
        }

        const currentBalance = Number(professional.walletBalance || 0);
        if (currentBalance >= 0) {
            return res.status(400).json({ message: "You have no outstanding commission dues to settle." });
        }

        const dueAmount = Math.abs(currentBalance);
        const orderId = `DUE-${professional.id.slice(0, 8)}-${Date.now()}`;
        const merchantId = process.env.PAYHERE_MERCHANT_ID || '1211149';
        const merchantSecret = process.env.PAYHERE_SECRET || '4T5A9b8c7d6e5f4a3b2c1d0e';
        const currency = 'LKR';

        // Format amount with 2 decimal places as required by PayHere
        const formattedAmount = dueAmount.toFixed(2);

        // PayHere Hash generation: uppercase(md5(merchant_id + order_id + amountFormatted + currency + uppercase(md5(merchant_secret))))
        const hashedSecret = crypto.createHash('md5').update(merchantSecret).digest('hex').toUpperCase();
        const hashString = merchantId + orderId + formattedAmount + currency + hashedSecret;
        const hash = crypto.createHash('md5').update(hashString).digest('hex').toUpperCase();

        const isSandbox = (process.env.PAYHERE_MODE || 'sandbox').toLowerCase() === 'sandbox';

        return res.status(200).json({
            sandbox: isSandbox,
            merchant_id: merchantId,
            order_id: orderId,
            items: `Commission Due Settlement - Dr. ${professional.user.fullName}`,
            amount: formattedAmount,
            currency: currency,
            hash: hash,
            first_name: professional.user.fullName.split(' ')[0] || 'Doctor',
            last_name: professional.user.fullName.split(' ').slice(1).join(' ') || 'Professional',
            email: professional.user.email,
            phone: professional.user.phone || '0771234567',
            address: professional.address || 'Sri Lanka',
            city: 'Colombo',
            country: 'Sri Lanka',
            custom_1: professional.id, // Store professionalId for webhook verification
            custom_2: 'WALLET_SETTLEMENT'
        });
    } catch (error) {
        console.error("Error initiating PayHere settlement:", error);
        return res.status(500).json({ message: "Error initiating payment", error: error.message });
    }
};

// PayHere Server-to-Server IPN (Instant Payment Notification) Webhook
exports.handlePayHereNotify = async (req, res) => {
    try {
        const crypto = require('crypto');
        const {
            merchant_id,
            order_id,
            payhere_amount,
            payhere_currency,
            status_code,
            md5sig,
            custom_1,
            payment_id
        } = req.body;

        const merchantSecret = process.env.PAYHERE_SECRET || '4T5A9b8c7d6e5f4a3b2c1d0e';
        const hashedSecret = crypto.createHash('md5').update(merchantSecret).digest('hex').toUpperCase();
        const checkHashString = merchant_id + order_id + payhere_amount + payhere_currency + status_code + hashedSecret;
        const localMd5sig = crypto.createHash('md5').update(checkHashString).digest('hex').toUpperCase();

        // 1. Verify payment authenticity
        if (localMd5sig !== md5sig) {
            console.error("PayHere IPN signature verification failed!");
            return res.status(400).send("Signature verification failed");
        }

        // status_code 2 means Success
        if (parseInt(status_code) === 2) {
            const customType = req.body.custom_2;

            if (customType === 'APPOINTMENT_PAYMENT' || order_id.startsWith('APT-')) {
                const appointmentId = custom_1;
                const paidAmount = parseFloat(payhere_amount);

                if (appointmentId) {
                    const appointment = await prisma.appointment.findUnique({
                        where: { id: appointmentId },
                        include: {
                            patient: { include: { user: true } },
                            professional: { include: { user: true } }
                        }
                    });

                    if (appointment && appointment.paymentStatus !== 'PAID') {
                        const totalFee = roundMoney(Number(appointment.totalAmount) || paidAmount);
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

                        const credited = await prisma.$transaction(async (tx) => {
                            const freshApt = await tx.appointment.findUnique({ where: { id: appointmentId } });
                            const existingWalletTx = await tx.walletTransaction.findFirst({ where: { appointmentId } });
                            if (!freshApt || freshApt.paymentStatus === 'PAID' || existingWalletTx) {
                                return false;
                            }
                            const freshProf = await tx.professionalProfile.findUnique({ where: { id: appointment.professional.id } });
                            const currentBal = roundMoney(freshProf?.walletBalance || 0);
                            const newBal = roundMoney(currentBal + professionalIncome);

                            await tx.appointment.update({
                                where: { id: appointmentId },
                                data: {
                                    paymentStatus: "PAID",
                                    paymentMethod: "CARD"
                                }
                            });
                            await tx.professionalProfile.update({
                                where: { id: appointment.professional.id },
                                data: { walletBalance: newBal }
                            });
                            await tx.walletTransaction.create({
                                data: {
                                    professionalId: appointment.professional.id,
                                    appointmentId: appointment.id,
                                    amount: professionalIncome,
                                    type: 'CREDIT',
                                    paymentMethod: 'CARD',
                                    totalFee: totalFee,
                                    commissionAmount: commissionAmount,
                                    description: `Online Card Payment Cleared via Webhook (Order #${order_id}, Ref: ${payment_id || 'N/A'}, Doctor Share: +Rs. ${professionalIncome.toFixed(2)})`,
                                    balanceAfter: newBal
                                }
                            });
                            return true;
                        });

                        if (credited) {
                            console.log(`[PayHere Webhook] Cleared appointment payment for Apt ID: ${appointmentId}`);

                            await sendNotification(
                                appointment.professional.userId,
                                'Card Payment Received 💳',
                                `Patient ${appointment.patient?.user?.fullName || 'Patient'} completed card payment of Rs. ${totalFee.toFixed(2)}. Your wallet was credited Rs. ${professionalIncome.toFixed(2)}.`,
                                'PAYMENT',
                                appointment.id
                            );
                            await sendNotification(
                                appointment.patient.userId,
                                'Payment Confirmed ✅',
                                `Your card payment of Rs. ${totalFee.toFixed(2)} for ${appointment.professional?.user?.fullName || 'your appointment'} has been confirmed.`,
                                'PAYMENT',
                                appointment.id
                            );
                            await sendNotificationToAdmins(
                                'Appointment Payment Cleared 💳',
                                `${appointment.patient?.user?.fullName || 'Patient'} paid Rs. ${totalFee.toFixed(2)} (PayHere) for ${appointment.professional?.user?.fullName || 'Professional'}.`,
                                'PAYMENT',
                                appointment.id
                            );
                        }
                    }
                }
            } else {
                // Default: Doctor Wallet Settlement
                const professionalId = custom_1;
                const paidAmount = parseFloat(payhere_amount);

                if (professionalId) {
                    // 1. Check if this order_id is ALREADY processed to prevent duplicate settlement
                    const existingTx = await prisma.walletTransaction.findFirst({
                        where: {
                            professionalId: professionalId,
                            description: { contains: order_id }
                        }
                    });

                    if (existingTx) {
                        console.log(`Order ${order_id} already settled. Skipping duplicate.`);
                        return res.status(200).send("OK");
                    }

                    const professional = await prisma.professionalProfile.findUnique({
                        where: { id: professionalId },
                        include: { user: true }
                    });

                    if (professional) {
                        const currentBal = roundMoney(professional.walletBalance || 0);
                        const safePaid = roundMoney(paidAmount);
                        // Keep running balance strictly equal to sum of all transactions
                        const newBal = roundMoney(currentBal + safePaid);

                        await prisma.$transaction([
                            prisma.professionalProfile.update({
                                where: { id: professionalId },
                                data: {
                                    walletBalance: newBal,
                                    isWalletBlocked: false // Auto unblock on due settlement!
                                }
                            }),
                            prisma.walletTransaction.create({
                                data: {
                                    professionalId: professionalId,
                                    amount: safePaid,
                                    type: 'CREDIT',
                                    paymentMethod: 'CARD',
                                    totalFee: safePaid,
                                    commissionAmount: 0,
                                    balanceAfter: newBal,
                                    description: `Online Commission Due Settlement via PayHere (Order #${order_id}, Ref: ${payment_id || 'N/A'})`
                                }
                            })
                        ]);

                        console.log(`Successfully settled due of Rs. ${paidAmount} for Professional ID: ${professionalId}`);

                        await sendNotification(
                            professional.userId,
                            'Commission Due Settled ✅',
                            `Your commission settlement of Rs. ${paidAmount.toFixed(2)} was confirmed and your wallet is active.`,
                            'WALLET',
                            professional.id
                        );
                        await sendNotificationToAdmins(
                            'Commission Settlement Received 💰',
                            `${professional.user?.fullName || 'A professional'} settled Rs. ${paidAmount.toFixed(2)} in commission dues via PayHere.`,
                            'PAYMENT',
                            professional.id
                        );
                    }
                }
            }
        }

        return res.status(200).send("OK");
    } catch (error) {
        console.error("Error processing PayHere notify:", error);
        return res.status(500).send("Internal error");
    }
};

// Immediate client-side verification/fallback once PayHere completes
exports.verifyAndSettleDue = async (req, res) => {
    try {
        const { order_id, amount, payment_id } = req.body;
        const professional = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id },
            include: { user: true }
        });

        if (!professional) {
            return res.status(404).json({ message: "Professional profile not found." });
        }

        // 1. Check if this order_id was already settled by the webhook (IPN)
        if (order_id) {
            const alreadyProcessed = await prisma.walletTransaction.findFirst({
                where: {
                    professionalId: professional.id,
                    description: { contains: order_id }
                }
            });

            if (alreadyProcessed) {
                // Already settled via webhook, just return current zero/settled balance!
                return res.status(200).json({
                    message: "Wallet due already settled successfully!",
                    walletBalance: professional.walletBalance,
                    isWalletBlocked: professional.isWalletBlocked
                });
            }
        }

        const currentBal = roundMoney(professional.walletBalance || 0);
        if (currentBal >= 0) {
            return res.status(400).json({
                message: "No outstanding commission due to settle.",
                walletBalance: currentBal,
                isWalletBlocked: professional.isWalletBlocked
            });
        }

        const settleAmount = roundMoney(parseFloat(amount) || Math.abs(currentBal));
        const newBal = roundMoney(currentBal + settleAmount);

        const settledResult = await prisma.$transaction(async (tx) => {
            if (order_id) {
                const dup = await tx.walletTransaction.findFirst({
                    where: {
                        professionalId: professional.id,
                        description: { contains: order_id }
                    }
                });
                if (dup) {
                    const fresh = await tx.professionalProfile.findUnique({ where: { id: professional.id } });
                    return { alreadyDone: true, walletBalance: roundMoney(fresh?.walletBalance || 0), isWalletBlocked: Boolean(fresh?.isWalletBlocked) };
                }
            }

            await tx.professionalProfile.update({
                where: { id: professional.id },
                data: {
                    walletBalance: newBal,
                    isWalletBlocked: false
                }
            });
            await tx.walletTransaction.create({
                data: {
                    professionalId: professional.id,
                    amount: settleAmount,
                    type: 'CREDIT',
                    paymentMethod: 'CARD',
                    totalFee: settleAmount,
                    commissionAmount: 0,
                    balanceAfter: newBal,
                    description: `PayHere Settlement Confirmed (Order #${order_id || 'DIRECT'}, Ref: ${payment_id || order_id})`
                }
            });
            return { alreadyDone: false, walletBalance: newBal, isWalletBlocked: false };
        });

        if (settledResult.alreadyDone) {
            return res.status(200).json({
                message: "Wallet due already settled successfully!",
                walletBalance: settledResult.walletBalance,
                isWalletBlocked: settledResult.isWalletBlocked
            });
        }

        await sendNotification(
            professional.userId,
            'Commission Due Settled ✅',
            `Your commission settlement of Rs. ${settleAmount.toFixed(2)} has been confirmed and your wallet is active.`,
            'WALLET',
            professional.id
        );
        await sendNotificationToAdmins(
            'Commission Settlement Received 💰',
            `${professional.user?.fullName || 'A professional'} settled Rs. ${settleAmount.toFixed(2)} in commission dues via PayHere.`,
            'PAYMENT',
            professional.id
        );

        return res.status(200).json({
            message: "Wallet due settled and unblocked successfully!",
            walletBalance: newBal,
            isWalletBlocked: false
        });
    } catch (error) {
        console.error("Error verifying due settlement:", error);
        return res.status(500).json({ message: "Failed to settle wallet due", error: error.message });
    }
};

// 1. Doctor creates a Payout / Withdrawal Request
exports.requestPayout = async (req, res) => {
    try {
        const { amount, bankName, accountNumber, accountHolderName, branchName } = req.body;

        if (!amount || Number(amount) <= 0) {
            return res.status(400).json({ message: "Please provide a valid withdrawal amount." });
        }

        if (!bankName || !accountNumber || !accountHolderName) {
            return res.status(400).json({ message: "Please provide bank name, account number, and holder name." });
        }

        const professional = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id },
            include: { user: true }
        });

        if (!professional) {
            return res.status(404).json({ message: "Professional profile not found." });
        }

        const currentBal = Number(professional.walletBalance || 0);
        const reqAmount = parseFloat(amount);

        if (currentBal <= 0) {
            return res.status(400).json({ message: "You have no available earnings to withdraw." });
        }

        if (reqAmount > currentBal) {
            return res.status(400).json({ 
                message: `Withdrawal amount (Rs. ${reqAmount}) exceeds your available balance (Rs. ${currentBal}).` 
            });
        }

        // Check if there is already an active PENDING request
        const pendingReq = await prisma.payoutRequest.findFirst({
            where: {
                professionalId: professional.id,
                status: 'PENDING'
            }
        });

        if (pendingReq) {
            return res.status(400).json({ 
                message: "You already have a pending withdrawal request under review." 
            });
        }

        // Just create the PayoutRequest without deducting from wallet yet
        const payoutRequest = await prisma.payoutRequest.create({
            data: {
                professionalId: professional.id,
                amount: reqAmount,
                bankName,
                accountNumber,
                accountHolderName,
                branchName: branchName || '',
                status: 'PENDING'
            }
        });

        await sendNotificationToAdmins(
            'New Payout Request 🏦',
            `${professional.user?.fullName || 'A professional'} requested a withdrawal of Rs. ${reqAmount.toFixed(2)} to ${bankName} (${accountNumber}).`,
            'PAYOUT',
            payoutRequest.id
        );

        return res.status(201).json({
            message: "Withdrawal request submitted! Amount will be deducted from your wallet once Admin transfers the payment.",
            payoutRequest,
            walletBalance: currentBal
        });
    } catch (error) {
        console.error("Error creating payout request:", error);
        return res.status(500).json({ message: "Error requesting payout", error: error.message });
    }
};

// 2. Doctor fetches their payout history
exports.getMyPayoutHistory = async (req, res) => {
    try {
        const professional = await prisma.professionalProfile.findUnique({
            where: { userId: req.user.id }
        });

        if (!professional) {
            return res.status(404).json({ message: "Professional not found" });
        }

        const requests = await prisma.payoutRequest.findMany({
            where: { professionalId: professional.id },
            orderBy: { createdAt: 'desc' }
        });

        return res.status(200).json(requests);
    } catch (error) {
        console.error("Error fetching payout history:", error);
        return res.status(500).json({ message: "Error fetching payouts" });
    }
};

// 3. Admin fetches ALL Payout Requests
exports.getAllPayoutRequests = async (req, res) => {
    try {
        const { status } = req.query;
        const whereClause = {};
        if (status && status !== 'ALL') {
            whereClause.status = status;
        }

        const requests = await prisma.payoutRequest.findMany({
            where: whereClause,
            include: {
                professional: {
                    include: {
                        user: {
                            select: { fullName: true, email: true, phone: true, role: true }
                        }
                    }
                }
            },
            orderBy: { createdAt: 'desc' }
        });

        return res.status(200).json(requests);
    } catch (error) {
        console.error("Error fetching admin payout requests:", error);
        return res.status(500).json({ message: "Error fetching payout requests" });
    }
};

// 4. Admin Approves or Rejects a Payout Request
exports.processPayoutRequest = async (req, res) => {
    try {
        const { requestId } = req.params;
        const { action, referenceNumber, adminNote } = req.body; // action: 'APPROVE' or 'REJECT'

        const payoutReq = await prisma.payoutRequest.findUnique({
            where: { id: requestId },
            include: { professional: { include: { user: true } } }
        });

        if (!payoutReq) {
            return res.status(404).json({ message: "Payout request not found" });
        }

        if (payoutReq.status !== 'PENDING') {
            return res.status(400).json({ message: `Request is already ${payoutReq.status}` });
        }

        if (action === 'APPROVE') {
            const reqAmount = roundMoney(payoutReq.amount);
            let txResult;
            try {
                txResult = await prisma.$transaction(async (tx) => {
                    const freshReq = await tx.payoutRequest.findUnique({ where: { id: requestId } });
                    if (!freshReq || freshReq.status !== 'PENDING') {
                        const e = new Error(`Request is already ${freshReq?.status || 'processed'}`);
                        e.statusCode = 400;
                        throw e;
                    }
                    const freshProf = await tx.professionalProfile.findUnique({ where: { id: payoutReq.professionalId } });
                    const currentBal = roundMoney(freshProf?.walletBalance || 0);
                    if (reqAmount > currentBal) {
                        const e = new Error(`Cannot approve payout of Rs. ${reqAmount.toFixed(2)}. Professional's current available balance is Rs. ${currentBal.toFixed(2)}.`);
                        e.statusCode = 400;
                        throw e;
                    }
                    const newBal = roundMoney(currentBal - reqAmount);

                    const updatedReq = await tx.payoutRequest.update({
                        where: { id: requestId },
                        data: {
                            status: 'APPROVED',
                            referenceNumber: referenceNumber || 'BANK-TRANSFER',
                            adminNote: adminNote || 'Transferred by Admin',
                            processedAt: new Date()
                        }
                    });
                    await tx.professionalProfile.update({
                        where: { id: payoutReq.professionalId },
                        data: { walletBalance: newBal }
                    });
                    await tx.walletTransaction.create({
                        data: {
                            professionalId: payoutReq.professionalId,
                            amount: -reqAmount,
                            type: 'DEBIT',
                            paymentMethod: 'BANK_TRANSFER',
                            totalFee: reqAmount,
                            commissionAmount: 0,
                            balanceAfter: newBal,
                            description: `Bank Withdrawal Transferred & Completed (${payoutReq.bankName} - ${payoutReq.accountNumber}, Ref: ${referenceNumber || 'ADMIN'})`
                        }
                    });
                    return { updated: updatedReq, newBal };
                });
            } catch (txErr) {
                if (txErr.statusCode === 400) {
                    return res.status(400).json({ message: txErr.message });
                }
                throw txErr;
            }

            const { updated, newBal } = txResult;

            await sendNotification(
                payoutReq.professional.userId,
                'Payout Approved & Transferred 🏦✅',
                `Your withdrawal of Rs. ${reqAmount.toFixed(2)} to ${payoutReq.bankName} (${payoutReq.accountNumber}) has been approved and transferred. Ref: ${referenceNumber || 'BANK-TRANSFER'}.`,
                'PAYOUT',
                payoutReq.id
            );

            return res.status(200).json({
                message: "Payout approved, funds transferred, and doctor wallet updated successfully!",
                payoutRequest: updated,
                walletBalance: newBal
            });
        } else if (action === 'REJECT') {
            // If rejected, just mark request as REJECTED without modifying wallet
            const updated = await prisma.payoutRequest.update({
                where: { id: requestId },
                data: {
                    status: 'REJECTED',
                    adminNote: adminNote || 'Rejected by Admin',
                    processedAt: new Date()
                }
            });

            await sendNotification(
                payoutReq.professional.userId,
                'Payout Request Declined',
                `Your withdrawal request of Rs. ${Number(payoutReq.amount).toFixed(2)} was declined by Admin.${adminNote ? ' Note: ' + adminNote : ''}`,
                'PAYOUT',
                payoutReq.id
            );

            return res.status(200).json({
                message: "Payout request rejected.",
                payoutRequest: updated
            });
        } else {
            return res.status(400).json({ message: "Invalid action. Use 'APPROVE' or 'REJECT'." });
        }
    } catch (error) {
        console.error("Error processing payout request:", error);
        return res.status(500).json({ message: "Error processing payout", error: error.message });
    }
};
