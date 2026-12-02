const jwt = require('jsonwebtoken'); // Force nodemon restart
const bcrypt = require('bcrypt'); // Added comment to restart nodemon
const crypto = require('crypto');
const prisma = require('../../db');
const { saveBase64Image } = require('../utils/fileUpload');
const { sendNotification } = require('../services/notificationService');

const ALLOWED_GOOGLE_CLIENT_IDS = [
    process.env.GOOGLE_WEB_CLIENT_ID || '77946810704-vat86rbkekt8e99i3dvouvab9cj7tobt.apps.googleusercontent.com',
    process.env.GOOGLE_ANDROID_CLIENT_ID || '77946810704-a55dgct129a08con9cc61oukan3b2eh3.apps.googleusercontent.com',
    process.env.GOOGLE_IOS_CLIENT_ID || '77946810704-8opk5vhanr1qrj4gp6apiinc1r8cui28.apps.googleusercontent.com',
].filter(Boolean);


const JWT_SECRET = process.env.JWT_SECRET_KEY;

exports.register = async(req, res) => {
    console.log("Register request received!");
    try {
        let { email, password, fullName, phone, role, specialization, qualifications, address, idCardNumber, nicNumber, workingHospital, isCurrentlyWorking, ambulanceVehicleNumber, attachedHospital, licenseIssuedYear, licenseNumber, businessName, licenseFrontImageBase64, licenseBackImageBase64, idFrontImageBase64, idBackImageBase64, locationLat, locationLng } = req.body;
        
        email = email.trim().toLowerCase();

        const existingUser = await prisma.user.findUnique({where: {email}});
        if(existingUser) { 
            if (existingUser.verificationStatus === 'REJECTED')
             { return res.status(400).json({message: 'Your previous application was rejected. Please contact the admin via admin@medicalcare.com for support.'}); }
              return res.status(400).json({message : 'User already exists'}); 
        } const OR_conditions = [{ email }];    

        if (phone) OR_conditions.push({ phone }); 
        if (idCardNumber || nicNumber) OR_conditions.push({ idCardNumber: idCardNumber || nicNumber }); 

        const rejectedRecord = await prisma.rejectedRecord.findFirst({ where: { OR: OR_conditions } }); 
        if (rejectedRecord) { 
            return res.status(400).json({message: 'Your previous application was rejected. Please contact the admin via admin@medicalcare.com for support.'}); }

        const passwordHash = await bcrypt.hash(password, 10);
        let verificationStatus = 'PENDING';

        if(role === 'PATIENT' || role === 'OVERSEAS_GUARDIAN') {
            verificationStatus = 'APPROVED';
        }

        const newUser = await prisma.user.create({      
            data : {
                email,
                passwordHash,
                fullName,
                phone,
                role,
                verificationStatus
            }
        });

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        let frontImageUrl = null;
        let backImageUrl = null;
        
        if (licenseFrontImageBase64 && licenseFrontImageBase64.startsWith('data:image')) {
            const savedPath = saveBase64Image(licenseFrontImageBase64, 'licenses');
            if (savedPath) frontImageUrl = baseUrl + savedPath;
        }
        
        if (licenseBackImageBase64 && licenseBackImageBase64.startsWith('data:image')) {
            const savedPath = saveBase64Image(licenseBackImageBase64, 'licenses');
            if (savedPath) backImageUrl = baseUrl + savedPath;
        }

        let idFrontUrl = null;
        let idBackUrl = null;

        if (idFrontImageBase64 && idFrontImageBase64.startsWith('data:image')) {
            const savedPath = saveBase64Image(idFrontImageBase64, 'ids');
            if (savedPath) idFrontUrl = baseUrl + savedPath;
        }

        if (idBackImageBase64 && idBackImageBase64.startsWith('data:image')) {
            const savedPath = saveBase64Image(idBackImageBase64, 'ids');
            if (savedPath) idBackUrl = baseUrl + savedPath;
        }

        if(role === 'PATIENT' || role === 'OVERSEAS_GUARDIAN') {
            await prisma.patientProfile.create({
                data : {
                    userId : newUser.id,
                    fullName,
                    address: address || null,
                    nicNumber: nicNumber || idCardNumber || null
                }
            });
        }else if(role === 'DOCTOR' || role === 'NURSE' || role === 'CAREGIVER' || role === 'LAB_TECH' || role === 'PARAMEDIC' || role === 'ELDER_HOME') {
            await prisma.professionalProfile.create({
                data : {
                    userId : newUser.id,
                    fullName,
                    specialization,
                    qualifications,
                    licenseFrontImage: frontImageUrl,
                    licenseBackImage: backImageUrl,
                    address: address || null,
                    idCardNumber: idCardNumber || nicNumber || null,
                    workingHospital: workingHospital || null,
                    isCurrentlyWorking: isCurrentlyWorking !== undefined ? isCurrentlyWorking : true,
                    ambulanceVehicleNumber: ambulanceVehicleNumber || null,
                    attachedHospital: attachedHospital || null,
                    licenseIssuedYear: licenseIssuedYear ? parseInt(licenseIssuedYear) : null,
                    licenseNumber: licenseNumber || null,
                    idFrontImage: idFrontUrl || null,
                    idBackImage: idBackUrl || null,
                    locationLat: locationLat ? parseFloat(locationLat) : null,
                    locationLng: locationLng ? parseFloat(locationLng) : null
                }
            });
        }else if(role === 'PHARMACIST') {
            await prisma.pharmacistProfile.create({
                data : {
                    userId : newUser.id,
                    businessName: businessName || fullName,
                    licenseNumber: licenseNumber || null,
                    licenseIssuedYear: licenseIssuedYear ? parseInt(licenseIssuedYear) : null,
                    address: address || null,
                    licenseFrontImage: frontImageUrl,
                    licenseBackImage: backImageUrl,
                    idFrontImage: idFrontUrl || null,
                    idBackImage: idBackUrl || null,
                    idCardNumber: idCardNumber || nicNumber || null,
                    locationLat: locationLat ? parseFloat(locationLat) : null,
                    locationLng: locationLng ? parseFloat(locationLng) : null
                }
            });
        }else if(role === 'ADMIN') {
            await prisma.adminProfile.create({
                data : {
                    userId : newUser.id,
                    fullName,
                    idFrontImage: idFrontUrl || null,
                    idBackImage: idBackUrl || null,
                    idCardNumber: idCardNumber || nicNumber || null
                }
            });
        }

        const token = jwt.sign({id: newUser.id, role: newUser.role, verificationStatus: newUser.verificationStatus},
           JWT_SECRET, {expiresIn : '1h'});

        // Notify all Admins if the user is a professional needing approval
        if (['DOCTOR', 'NURSE', 'CAREGIVER', 'LAB_TECH', 'PARAMEDIC', 'PHARMACIST', 'ELDER_HOME'].includes(role)) {
            try {
                const admins = await prisma.user.findMany({ where: { role: 'ADMIN' } });
                const notifPromises = admins.map(admin => 
                    sendNotification(admin.id, 'New Registration Approval', `A new ${role.toLowerCase()} (${fullName}) has registered and is waiting for approval.`, 'SYSTEM_ALERT', newUser.id)
                );
                await Promise.all(notifPromises);
            } catch (err) {
                console.log('Failed to send admin notifications:', err);
            }
        }

        res.status(201).json({message : "User registered Successfully" , user: newUser, token});

    } catch (error) {
        console.log(error)
        require('fs').appendFileSync('error.log', new Date().toISOString() + ' ' + (error.stack || error.message || String(error)) + '\n');
        return res.status(500).json({message : error.message || "Internal Server Error"});
    }
};

exports.updatePushToken = async (req, res) => {
    try {
        const { expoPushToken } = req.body;
        const userId = req.user.id; // from verifyToken middleware
        
        if (expoPushToken === null || expoPushToken === '') {
            await prisma.user.update({
                where: { id: userId },
                data: { expoPushToken: null }
            });
            return res.status(200).json({ message: "Push token cleared successfully" });
        }

        if (expoPushToken) {
            // Detach this device token from any other user previously logged in on this same device
            await prisma.user.updateMany({
                where: {
                    expoPushToken,
                    id: { not: userId }
                },
                data: { expoPushToken: null }
            });

            await prisma.user.update({
                where: { id: userId },
                data: { expoPushToken }
            });
        }
        
        res.status(200).json({ message: "Push token updated successfully" });
    } catch (error) {
        console.error("Failed to update push token:", error);
        res.status(500).json({ message: "Failed to update push token" });
    }
};

exports.login = async(req, res) => {
    try {
        let {email, password} = req.body;
        email = email.trim().toLowerCase();

        const user = await prisma.user.findUnique({where: {email}});

        if(!user) {
            return res.status(400).json({message : "Invalid Credentials"})
        }

        const isPassword = await bcrypt.compare(password, user.passwordHash);
        
        if(!isPassword){
            return res.status(400).json({message: "Invalid password!"});
        }

        const token = await jwt.sign({id: user.id, role: user.role, verificationStatus: user.verificationStatus},
           JWT_SECRET, {expiresIn : '1h'});

           res.status(201).json({
            message: "Login Successfull",
            token,
            user
           })
     } catch (error) {
        console.log("Login Error:", error);
        require('fs').appendFileSync('error.log', new Date().toISOString() + ' [LOGIN] ' + (error.stack || error.message || String(error)) + '\n');
        return res.status(500).json({message: "Internal Server Error"})
    }
};

exports.logOut = async(req, res)=>{
    try {
        res.cookie('token', '',{maxAge: 0});

        return res.status(201).json({message : "Logout Successfull"})
    } catch (error) {
        console.log(error)
        return res.status(500).json({message: "Internal Server Error"})
    }
}




exports.getMe = async (req, res) => {
    try {
        const user = req.user;
        const { passwordHash, ...safeUser } = user;
        return res.status(200).json({ user: safeUser });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

exports.googleLogin = async (req, res) => {
    try {
        const { idToken, accessToken } = req.body;

        if (!idToken && !accessToken) {
            return res.status(400).json({ message: 'Google token is required' });
        }

        let googleEmail = null;
        let googleName = null;
        let emailVerified = false;

        if (idToken) {
            const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
            const tokenData = await verifyRes.json();

            if (!verifyRes.ok || tokenData.error || !tokenData.email) {
                return res.status(401).json({ message: 'Invalid or expired Google ID token' });
            }

            if (!ALLOWED_GOOGLE_CLIENT_IDS.includes(tokenData.aud)) {
                return res.status(401).json({ message: 'Google token was not issued for this app' });
            }

            googleEmail = tokenData.email;
            googleName = tokenData.name || tokenData.given_name || '';
            emailVerified = tokenData.email_verified === true || tokenData.email_verified === 'true';
        } else if (accessToken) {
            const tokenInfoRes = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
            const tokenInfo = await tokenInfoRes.json();

            if (!tokenInfoRes.ok || tokenInfo.error) {
                return res.status(401).json({ message: 'Invalid or expired Google access token' });
            }

            const tokenAudience = tokenInfo.aud || tokenInfo.azp;
            if (!ALLOWED_GOOGLE_CLIENT_IDS.includes(tokenAudience)) {
                return res.status(401).json({ message: 'Google token was not issued for this app' });
            }

            const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${accessToken}` }
            });
            const userInfo = await userInfoRes.json();

            if (!userInfoRes.ok || !userInfo.email) {
                return res.status(401).json({ message: 'Could not retrieve verified Google profile' });
            }

            googleEmail = userInfo.email;
            googleName = userInfo.name || userInfo.given_name || '';
            emailVerified = userInfo.email_verified === true || userInfo.email_verified === 'true';
        }

        if (!googleEmail || !emailVerified) {
            return res.status(401).json({ message: 'Your Google email address must be verified to sign in.' });
        }

        const email = googleEmail.trim().toLowerCase();

        // Check blacklist
        const rejectedRecord = await prisma.rejectedRecord.findFirst({ where: { email } });
        if (rejectedRecord) {
            return res.status(403).json({
                message: 'Your previous application was rejected. Please contact the admin via admin@medicalcare.com for support.'
            });
        }

        let user = await prisma.user.findUnique({ where: { email } });
        let isNewUser = false;

        if (user) {
            // Strictly allow ONLY Patients (or Overseas Guardians) to use Google Sign-In
            if (user.role !== 'PATIENT' && user.role !== 'OVERSEAS_GUARDIAN') {
                return res.status(403).json({
                    message: 'Google Sign-In is only available for Patients. Healthcare professionals, pharmacists, and admins please sign in with your email and password.'
                });
            }

            if (user.verificationStatus === 'REJECTED') {
                return res.status(403).json({
                    message: 'Your account was rejected. Please contact admin@medicalcare.com for support.'
                });
            }

            // Ensure patientProfile exists
            const existingProfile = await prisma.patientProfile.findUnique({ where: { userId: user.id } });
            if (!existingProfile) {
                await prisma.patientProfile.create({
                    data: {
                        userId: user.id,
                        fullName: user.fullName || googleName || email.split('@')[0]
                    }
                });
            }
        } else {
            // Auto-create a verified PATIENT account
            isNewUser = true;
            const randomSecret = crypto.randomBytes(32).toString('hex');
            const passwordHash = await bcrypt.hash(randomSecret, 10);
            const displayName = (googleName || '').trim() || email.split('@')[0];

            user = await prisma.user.create({
                data: {
                    email,
                    passwordHash,
                    fullName: displayName,
                    role: 'PATIENT',
                    verificationStatus: 'APPROVED'
                }
            });

            await prisma.patientProfile.create({
                data: {
                    userId: user.id,
                    fullName: displayName
                }
            });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role, verificationStatus: user.verificationStatus },
            JWT_SECRET,
            { expiresIn: '1h' }
        );

        const { passwordHash: _ignored, ...safeUser } = user;
        return res.status(isNewUser ? 201 : 200).json({
            message: isNewUser ? 'Patient account created with Google' : 'Google Login Successful',
            token,
            user: safeUser,
            isNewUser
        });
    } catch (error) {
        console.error('Google Login Error:', error);
        return res.status(500).json({ message: 'Google Sign-In failed. Please try again.' });
    }
};

