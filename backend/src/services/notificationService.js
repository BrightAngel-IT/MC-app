const { Expo } = require('expo-server-sdk');
const prisma = require('../../db');
const expo = new Expo();

/**
 * Send a notification to a specific user.
 * It saves the notification to the DB and sends a high-priority Push Notification
 * if the user has a valid Expo Push Token (delivers pop-ups even when the app is closed).
 */
const sendNotification = async (userId, title, message, type, relatedId = null, isEmergency = false) => {
    try {
        if (!userId) return null;

        // 1. Save to Database (In-App Notification)
        const notification = await prisma.notification.create({
            data: {
                userId,
                title,
                message,
                type,
                relatedId
            }
        });

        // 2. Fetch User to get expoPushToken
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { expoPushToken: true }
        });

        if (user && user.expoPushToken && Expo.isExpoPushToken(user.expoPushToken)) {
            // 3. Send Push Notification with High Priority & Sound for heads-up background delivery
            const messages = [{
                to: user.expoPushToken,
                sound: 'default',
                title: title,
                body: message,
                priority: 'high',
                channelId: isEmergency ? 'emergency-sos' : 'default',
                badge: 1,
                data: { notificationId: notification.id, type, relatedId, isEmergency },
            }];

            const chunks = expo.chunkPushNotifications(messages);
            for (let chunk of chunks) {
                try {
                    const tickets = await expo.sendPushNotificationsAsync(chunk);
                    for (const ticket of tickets) {
                        if (ticket.status === 'error') {
                            console.error(`[Push Error] userId=${userId}:`, ticket.message, ticket.details || '');
                            // Clean up dead/unregistered tokens automatically
                            if (ticket.details && ticket.details.error === 'DeviceNotRegistered') {
                                await prisma.user.update({
                                    where: { id: userId },
                                    data: { expoPushToken: null }
                                }).catch(() => {});
                            }
                        }
                    }
                } catch (error) {
                    console.error('Error sending push notification chunk:', error);
                }
            }
        }

        return notification;
    } catch (error) {
        console.error('Failed to send notification:', error);
        return null;
    }
};

/**
 * Send a notification to all Admin users.
 */
const sendNotificationToAdmins = async (title, message, type = 'SYSTEM_ALERT', relatedId = null, isEmergency = false) => {
    try {
        const admins = await prisma.user.findMany({
            where: { role: 'ADMIN' },
            select: { id: true }
        });
        await Promise.all(
            admins.map(admin => sendNotification(admin.id, title, message, type, relatedId, isEmergency))
        );
    } catch (error) {
        console.error('Failed to send notification to admins:', error);
    }
};

module.exports = {
    sendNotification,
    sendNotificationToAdmins
};
