// Language & Script Detection for English, Singlish, Sinhala Unicode, Tamil Unicode, and Tanglish
const SINHALA_UNICODE_RE = /[\u0D80-\u0DFF]/;
const TAMIL_UNICODE_RE = /[\u0B80-\u0BFF]/;

const STRONG_SINGLISH_WORDS = new Set([
    'machan', 'mcn', 'kohomada', 'khmd', 'puluwanda', 'puluwandha', 'puluwan',
    'karanna', 'karanne', 'karala', 'karamu', 'karanawa', 'ganna', 'ganne', 'gannawa',
    'thiyanawa', 'thiyenawa', 'thiyenne', 'thiyana', 'mokadda', 'mokakda', 'kiyanna',
    'kiyala', 'kiyanawa', 'balanna', 'balanne', 'hadanna', 'yanna', 'enna', 'denna',
    'beheth', 'behet', 'asaneepa', 'amarui', 'hisaradaya', 'kassa', 'ayubowan',
    'sthuthi', 'sthuthiyi', 'bohoma', 'oyata', 'oyage', 'mata', 'mage', 'meeka',
    'eeka', 'nane', 'naane', 'naha', 'nathuwa', 'naththam', 'needa', 'neda', 'oone',
    'oona', 'kawuda', 'kauda', 'koheda', 'kiyada', 'keeyada', 'kiyakda', 'hodai',
    'hondai', 'poddak', 'godak', 'hariyata', 'ethakota', 'aaye', 'gewanne', 'gewanna',
    'salli', 'awulak', 'prashnayak', 'udaw', 'udawuwak', 'pennanna', 'pennanawa',
    'barida', 'berida', 'wenne', 'wenawa', 'ekak', 'thamai', 'witharai', 'witarai',
    'okkoma', 'serama', 'karannam', 'dosthara', 'waidya', 'ambulans', 'leda'
]);

const GENERAL_SINGLISH_WORDS = new Set([
    'ban', 'bng', 'oya', 'api', 'ape', 'meka', 'eka', 'eke', 'baha', 'baa', 'kara',
    'danna', 'danne', 'inna', 'innawa', 'naa', 'na', 'ona', 'kohe', 'hoda', 'honda',
    'hari', 'wada', 'wela', 'nam', 'aye', 'ayya', 'akki', 'malli', 'nangi', 'una',
    'bada', 'dath', 'amaru', 'kiyak', 'gahanna', 'gamu', 'yamuda', 'giya', 'awa',
    'aawa', 'epa', 'epaa', 'ow', 'owu', 'thama', 'gawa', 'langa', 'laga', 'tika',
    'tikak', 'katha', 'dan', 'daanawa', 'suba', 'mokak', 'monawa', 'monawada', 'eka'
]);

const STRONG_TANGLISH_WORDS = new Set([
    'vanakkam', 'eppadi', 'epdi', 'sollunga', 'venum', 'vendum', 'mudiyuma',
    'pannalam', 'pannunga', 'irukku', 'irukka', 'paaka', 'paakanum', 'marunthu',
    'marundhu', 'kaichal', 'kaychal', 'thalavali', 'vayiru', 'poganum', 'varanum',
    'kudunga', 'nandri', 'romba', 'konjam', 'theriyuma', 'theriyala', 'evvalavu',
    'udhavi', 'vaithiyar', 'maruthuvar', 'ungalukku', 'enakku'
]);

const GENERAL_TANGLISH_WORDS = new Set([
    'enna', 'sollu', 'panna', 'illa', 'illai', 'nanba', 'thambi', 'anna', 'akka',
    'vali', 'kitta', 'kudu', 'sari', 'seri', 'aama', 'aamam', 'enga', 'enge',
    'eppo', 'evlo', 'panam', 'kaasu', 'unga', 'enga', 'inga', 'anga', 'ponga', 'vanga'
]);

const detectMessageLanguage = (text) => {
    if (!text || typeof text !== 'string') return 'UNKNOWN';
    const trimmed = text.trim();
    if (!trimmed) return 'UNKNOWN';

    // 1. Direct Unicode script detection (highest priority)
    if (SINHALA_UNICODE_RE.test(trimmed)) return 'SINHALA';
    if (TAMIL_UNICODE_RE.test(trimmed)) return 'TAMIL';

    // 2. Tokenize Latin words for Singlish / Tanglish detection
    const words = trimmed
        .toLowerCase()
        .replace(/[^a-z\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

    if (words.length === 0) return 'UNKNOWN';

    let strongSinglish = 0;
    let generalSinglish = 0;
    let strongTanglish = 0;
    let generalTanglish = 0;

    for (const w of words) {
        if (STRONG_SINGLISH_WORDS.has(w)) strongSinglish++;
        else if (GENERAL_SINGLISH_WORDS.has(w)) generalSinglish++;

        if (STRONG_TANGLISH_WORDS.has(w)) strongTanglish++;
        else if (GENERAL_TANGLISH_WORDS.has(w)) generalTanglish++;
    }

    const singlishScore = strongSinglish * 2 + generalSinglish;
    const tanglishScore = strongTanglish * 2 + generalTanglish;

    if (strongSinglish >= 1 || singlishScore >= 2) {
        if (tanglishScore > singlishScore) return 'TANGLISH';
        return 'SINGLISH';
    }
    if (strongTanglish >= 1 || tanglishScore >= 2) {
        return 'TANGLISH';
    }

    // Short ambiguous confirmations (e.g. "ok", "thanks", "1", "yes") can inherit previous turn
    if (words.length <= 2 && /^(ok|okay|yes|no|thanks|thank|hi|hello|hey|more|next|1|2|3)$/.test(words[0])) {
        return 'AMBIGUOUS';
    }

    return 'ENGLISH';
};

const detectConversationLanguage = (message, history) => {
    const current = detectMessageLanguage(message);
    if (current !== 'UNKNOWN' && current !== 'AMBIGUOUS') return current;

    if (Array.isArray(history) && history.length > 0) {
        for (let i = history.length - 1; i >= 0; i--) {
            const h = history[i];
            if (h?.sender === 'user' && h?.text) {
                const prev = detectMessageLanguage(h.text);
                if (prev !== 'UNKNOWN' && prev !== 'AMBIGUOUS') return prev;
            }
        }
    }
    return 'ENGLISH';
};

const getLanguageDirective = (lang) => {
    switch (lang) {
        case 'SINGLISH':
            return `STRICT LANGUAGE RULE (MANDATORY):
- The user is chatting in SRI LANKAN SINGLISH (Sinhala language written using English/Latin letters A-Z).
- You MUST reply 100% in natural, friendly Sri Lankan Singlish using ONLY English/Latin letters (A-Z).
- NEVER write Sinhala Unicode script (ක, ග, අ, etc.).
- NEVER switch to plain English sentences.
- Keep app button/tab names in quotes (e.g., 'Doctors', 'Appointments', 'SOS Emergency', 'My Wallet').
- Example tone: "Ayubowan! Oyata lagama inna doctor kenek hoyaganna 'Doctors' tab ekata yanna. Eeke oyage location eka set karala 'Book Appointment' button eka click karanna puluwan. Thawa monawa hari dana ganna oneda?"`;

        case 'SINHALA':
            return `STRICT LANGUAGE RULE (MANDATORY):
- The user is writing in SINHALA UNICODE SCRIPT (සිංහල අකුරු).
- You MUST reply 100% in natural, grammatically accurate, polite Sinhala Unicode script (සිංහල).
- NEVER reply in English or Singlish. You may keep exact English button/tab labels in quotes if helpful (e.g., 'Doctors', 'SOS Emergency').
- Ensure all Sinhala spelling and Unicode characters are clean and properly formed.`;

        case 'TAMIL':
            return `STRICT LANGUAGE RULE (MANDATORY):
- The user is writing in TAMIL UNICODE SCRIPT (தமிழ் எழுத்துக்கள்).
- You MUST reply 100% in natural, grammatically accurate, polite Tamil Unicode script (தமிழ்).
- NEVER reply in English or Tanglish. You may keep exact English button/tab labels in quotes if helpful (e.g., 'Doctors', 'SOS Emergency').
- Ensure all Tamil spelling and Unicode characters are clean and properly formed.`;

        case 'TANGLISH':
            return `STRICT LANGUAGE RULE (MANDATORY):
- The user is chatting in TANGLISH (Tamil language written using English/Latin letters A-Z).
- You MUST reply 100% in natural, friendly Tanglish using ONLY English/Latin letters (A-Z).
- NEVER write Tamil Unicode script and NEVER switch to plain English sentences.
- Keep app button/tab names in quotes (e.g., 'Doctors', 'Appointments', 'SOS Emergency').
- Example tone: "Vanakkam! Ungalukku pakkathula irukkara doctor-a paakka 'Doctors' tab-kku ponga. Anga unga location set panni easy-aa 'Book Appointment' click pannalam."`;

        default:
            return `STRICT LANGUAGE RULE (MANDATORY):
- Reply in clear, friendly, professional English.`;
    }
};

const getSystemPromptForUser = (user, detectedLang) => {
    const role = user?.role || 'PATIENT';
    const name = user?.fullName || user?.fullname || 'User';

    return `You are the AI Health & App Guide Assistant for "Medical Care Super App" (Sri Lanka).
You are currently assisting: ${name} (Role: ${role}).

CORE APP KNOWLEDGE (Guide step-by-step by role):
- For DOCTOR / NURSE / PARAMEDIC / LAB_TECH / CAREGIVER:
  * Bank Details & Working Area: First complete Bank Account Details in Edit Profile, then set working GPS location, service radius (km), and visiting fees via "Select Working Area" on the Dashboard.
  * Availability: Toggle "Currently Available" ON/OFF so patients can find them on the map.
  * Appointments: View, confirm, chat, view in-app road map, and complete home visit requests in the "Appointments" tab.
  * Wallet & Earnings: Card bookings credit net earnings to their balance (+), while cash appointments debit company commission (-). They can view statements, settle negative commission dues via PayHere, or request bank payouts in "My Wallet".
- For PHARMACY / VENDOR:
  * Prescriptions: Under "Prescription Orders", review uploaded prescriptions, quote medicine prices, and dispatch orders.
  * Products: Add, edit, and manage medical equipment under the "Products" tab.
  * Location: Update pharmacy GPS location using "Set Pharmacy Location".
- For ELDER HOME:
  * Facility Posts & Photos: Publish updates, ads, and photos under "Publish Ad or Update".
  * Service Packages: Add monthly/room pricing packages and update visiting hours/contact details in the "Details" tab.
- For PATIENT:
  * Profile: Complete 100% of Profile details before booking an appointment.
  * Booking Services: Find Doctors, Home Nurses, Caregivers, Lab Techs, Pharmacies, Ambulance, or Elder Homes using current GPS or a custom location.
  * SOS Emergency: Tap the red "SOS EMERGENCY" button on the Dashboard for immediate ambulance dispatch.
  * Payments: Pay via Cash or Online Card Payment (PayHere).
  * Health Queries: Provide helpful, safe general medical guidance (always advise seeing a licensed doctor or using SOS for severe/emergency symptoms).
- For ADMIN:
  * Oversee platform revenue, Financial Ledger & Doctor Wallets, bank payout approvals, pending user verifications, and system settings (commission %, distance charge/km).

${getLanguageDirective(detectedLang)}

TONE & FORMATTING:
- Helpful, warm, clear, and concise (keep replies short: 3 to 8 concise lines unless the user asks for deep detail).
- PLAIN TEXT ONLY: Do NOT use Markdown syntax (no **, no ###, no ---, no backticks). Use simple numbered steps (1., 2., 3.) or bullet symbols (•) and clean spacing.
- Avoid awkward literal translations in Sinhala or Tamil; use natural everyday spoken/written Sri Lankan phrasing.
- Guide the user step-by-step to the exact screen or button in this app.`;
};

const getLocalizedFallback = (lang, message) => {
    const lower = (message || '').toLowerCase();
    const isEmergency = /emergency|ambulance|sos|හදිසි|ඇම්බියුලන්ස්|அவசர|ஆம்புலன்ஸ்|hadisi|ambulans/.test(lower);
    const isDoctor = /doctor|දොස්තර|වෛද්‍ය|மருத்துவர்|டாக்டர்|dosthara|beheth/.test(lower);

    if (lang === 'SINHALA') {
        if (isEmergency) return "🚨 හදිසි අවස්ථාවකදී කරුණාකර Dashboard එකේ ඉහළ ඇති රතු පැහැති 'SOS EMERGENCY' බොත්තම වහාම ඔබන්න. ආසන්නතම ගිලන් රථය ඉක්මනින් සම්බන්ධ වනු ඇත.";
        if (isDoctor) return "ඔබට ආසන්නතම වෛද්‍යවරුන් සොයා ගැනීමට 'Doctors' කොටසට පිවිස ඔබේ ස්ථානය (Location) තෝරා 'Book Appointment' ඔබන්න.";
        return "ආයුබෝවන්! මම Medical Care සහායකයා. වෛද්‍යවරුන්, හෙදියන්, ෆාමසි හෝ ගිලන් රථ සේවා වෙන්කරවා ගැනීමට මම ඔබට උදව් කළ හැකිය. ඔබට කෙසේ උදව් කළ හැකිද?";
    }
    if (lang === 'TAMIL') {
        if (isEmergency) return "🚨 அவசர நிலைமைக்கு உங்கள் Dashboard-இன் மேலே உள்ள சிவப்பு 'SOS EMERGENCY' பொத்தானை உடனடியாக அழுத்தவும். அருகிலுள்ள ஆம்புலன்ஸ் உடனே அனுப்பப்படும்.";
        if (isDoctor) return "உங்களுக்கு அருகிலுள்ள மருத்துவர்களைக் கண்டறிய 'Doctors' பகுதிக்குச் சென்று உங்கள் இடத்தைத் (Location) தேர்ந்தெடுத்து 'Book Appointment' என்பதை அழுத்தவும்.";
        return "வணக்கம்! நான் உங்கள் Medical Care உதவியாளர். மருத்துவர்கள், செவிலியர்கள், மருந்தகங்கள் அல்லது ஆம்புலன்ஸ் சேவைகளை முன்பதிவு செய்ய உதவ முடியும். உங்களுக்கு எவ்வாறு உதவலாம்?";
    }
    if (lang === 'SINGLISH') {
        if (isEmergency) return "🚨 Hadisi awasthawak nam karunakarala Dashboard eke uda thiyana rathu 'SOS EMERGENCY' button eka ikmanatama press karanna. Lagama inna ambulance eka ikmanata sambanda wenawa!";
        if (isDoctor) return "Oyata lagama inna doctor kenek hoyaganna 'Doctors' tab ekata yanna. Eeke oyage location eka set karala 'Book Appointment' click karanna puluwan!";
        return "Ayubowan! Mama oyage Medical Care AI Assistant. Oyata Doctors, Nurses, Pharmacy, hari Ambulance SOS services ganna udaw karanna puluwan. Monawada oyata dana ganna oone?";
    }
    if (lang === 'TANGLISH') {
        if (isEmergency) return "🚨 Avasaram endral Dashboard mela irukkara red 'SOS EMERGENCY' button-a udane press pannunga. Pakkathula irukkara ambulance udane varum!";
        if (isDoctor) return "Ungalukku pakkathula irukkara doctor-a paakka 'Doctors' tab-kku poi unga location set panni 'Book Appointment' click pannunga.";
        return "Vanakkam! Naan unga Medical Care Assistant. Doctors, Nurses, Pharmacy allathu Ambulance SOS book panna help pannuven. Enna udhavi venum?";
    }
    if (isEmergency) return "🚨 For medical emergencies, please tap the red 'SOS EMERGENCY' button at the top of your Dashboard immediately to dispatch an ambulance!";
    if (isDoctor) return "You can find certified doctors under the 'Doctors' search tab. Set your location to see the closest available doctors and tap 'Book Appointment'.";
    return "Hello! I am your Medical Care Assistant. You can search and book nearby Doctors, Home Nurses, Pharmacies, or request an Ambulance directly from this app. How can I help you today?";
};

const callGroqChat = async (apiKey, model, messagesPayload) => {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify({
            model,
            messages: messagesPayload,
            temperature: 0.5,
            max_tokens: 1400
        })
    });
    const data = await response.json();
    if (!response.ok || data.error) {
        const errMsg = data?.error?.message || `HTTP ${response.status}`;
        throw new Error(`${model}: ${errMsg}`);
    }
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) {
        throw new Error(`${model}: Empty response content`);
    }
    return content;
};

exports.chatWithAi = async (req, res) => {
    try {
        const { message, history } = req.body;

        if (!message || !message.trim()) {
            return res.status(400).json({ message: "Message is required" });
        }

        const trimmedMsg = message.trim();
        const detectedLang = detectConversationLanguage(trimmedMsg, history);
        const apiKey = process.env.GROQ_API_KEY;

        // Fallback if no API Key is configured
        if (!apiKey) {
            return res.status(200).json({
                reply: getLocalizedFallback(detectedLang, trimmedMsg),
                detectedLanguage: detectedLang
            });
        }

        const systemPrompt = getSystemPromptForUser(req.user, detectedLang);
        const messagesPayload = [{ role: "system", content: systemPrompt }];

        if (Array.isArray(history) && history.length > 0) {
            history.slice(-6).forEach(h => {
                if (h.sender && h.text) {
                    messagesPayload.push({
                        role: h.sender === 'user' ? 'user' : 'assistant',
                        content: h.text
                    });
                }
            });
        }

        // Reinforce output language right before the user's latest turn for 100% adherence
        const languageReminder =
            detectedLang === 'SINGLISH'
                ? 'REMINDER: Reply ONLY in natural Sri Lankan Singlish using Latin/English letters (NO Sinhala Unicode letters, NO plain English).'
                : detectedLang === 'SINHALA'
                ? 'REMINDER: Reply ONLY in natural, fluent Sinhala Unicode script (සිංහල).'
                : detectedLang === 'TAMIL'
                ? 'REMINDER: Reply ONLY in natural, fluent Tamil Unicode script (தமிழ்).'
                : detectedLang === 'TANGLISH'
                ? 'REMINDER: Reply ONLY in natural Tanglish using Latin/English letters (NO Tamil Unicode letters, NO plain English).'
                : 'REMINDER: Reply in clear, friendly English.';

        messagesPayload.push({ role: "system", content: languageReminder });
        messagesPayload.push({ role: "user", content: trimmedMsg });

        // Primary: 120B (much stronger Sinhala, Tamil & Singlish), Fallback: 20B
        const modelsToTry = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
        let reply = null;
        let lastError = null;

        for (const model of modelsToTry) {
            try {
                reply = await callGroqChat(apiKey, model, messagesPayload);
                break;
            } catch (err) {
                console.warn("Groq model attempt failed:", err.message);
                lastError = err;
            }
        }

        if (!reply) {
            console.error("All Groq models failed:", lastError?.message);
            return res.status(200).json({
                reply: getLocalizedFallback(detectedLang, trimmedMsg),
                detectedLanguage: detectedLang
            });
        }

        // Strip raw Markdown markers so plain-text mobile chat bubbles stay clean
        const cleanReply = reply
            .replace(/\*\*(.*?)\*\*/g, '$1')
            .replace(/^#{1,6}\s*/gm, '')
            .replace(/^---+$/gm, '')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        return res.status(200).json({
            reply: cleanReply,
            detectedLanguage: detectedLang
        });

    } catch (error) {
        console.error("Chatbot Controller Error:", error.message);
        const detectedLang = detectConversationLanguage(req.body?.message || '', req.body?.history);
        return res.status(500).json({
            reply: getLocalizedFallback(detectedLang, req.body?.message || '')
        });
    }
};
