require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const filter = require('leo-profanity');
const https = require('https');

const Wish = require('./models/Wish');
const { validateWish, getClientIp, passwordMatches } = require('./lib/validation');

// Set ADMIN_PASSWORD on Render to override this default.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "mySuperSecretPassword123";

const app = express();
const server = http.createServer(app);

app.set('trust proxy', 1); // Render sits behind one proxy
app.use(cors());
app.use(express.json({ limit: '100kb' }));

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// MONGO_DB_NAME lets local development use a separate database
// (e.g. "wishes-dev"). When unset, the database from MONGO_URI is used.
mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || undefined })
.then(() => console.log(`✅ Connected to MongoDB Atlas (db: ${mongoose.connection.name})`))
.catch((err) => console.error('❌ MongoDB connection error:', err));

// --- ANTI-SPAM MEMORY STORE ---
// Tracks when each IP last sent a wish. Stale entries are pruned periodically.
const COOLDOWN_MS = 30 * 1000;
const lastWishTimes = new Map();

setInterval(() => {
    const cutoff = Date.now() - COOLDOWN_MS;
    for (const [ip, time] of lastWishTimes) {
        if (time < cutoff) lastWishTimes.delete(ip);
    }
}, 5 * 60 * 1000).unref();

// --- THE REAL-TIME BRIDGE ---
io.on('connection', async (socket) => {
    console.log(`🔌 A user connected: ${socket.id}`);

    const clientIp = getClientIp(socket.handshake.headers, socket.handshake.address);

    try {
        const totalWishesCount = await Wish.countDocuments();
        socket.emit('total_count', totalWishesCount);

        // Random sample of 200–500 wishes to populate the sky
        const randomAmount = Math.floor(Math.random() * (500 - 200 + 1)) + 200;
        const randomWishes = await Wish.aggregate([
            { $sample: { size: randomAmount } }
        ]);

        socket.emit('initial_wishes', randomWishes);
    } catch (err) {
        console.error('Error fetching wishes from DB:', err);
    }

    socket.on('send_wish', async (wishData) => {
        try {
            // --- SPAM SHIELD 1: Type & length validation ---
            const result = validateWish(wishData);
            if (!result.ok) {
                socket.emit('wish_rejected', result.error);
                return;
            }
            let { message, author } = result;
            const { style, nonce, place } = result;

            // --- SPAM SHIELD 2: Rate Limiting ---
            const now = Date.now();
            const lastTime = lastWishTimes.get(clientIp) || 0;
            if (now - lastTime < COOLDOWN_MS) {
                socket.emit('wish_rejected', "Take a deep breath! Please wait 30 seconds before sending another wish.");
                return;
            }
            lastWishTimes.set(clientIp, now);

            // --- SPAM SHIELD 3: Profanity Filter ---
            if (filter.check(message)) {
                message = "I wish for peace, love, and happiness for everyone. 🌸";
                // Not a rejection: the (rewritten) wish is still released.
                socket.emit('wish_notice', "Let's keep the sky peaceful! We changed your words to a positive wish.");
            }
            if (filter.check(author)) {
                author = "Anonymous";
            }

            const newWish = new Wish({ message, author, style, place, x: 0, y: 0, z: 0 });
            const savedWish = await newWish.save();

            // Broadcast it to EVERYONE currently on the website (the nonce
            // lets the sender recognise its own lantern).
            io.emit('new_wish', nonce ? { ...savedWish.toObject(), nonce } : savedWish);

            console.log(`🏮 New wish saved and broadcasted: "${savedWish.message}"`);
        } catch (err) {
            console.error('Error saving new wish:', err);
            socket.emit('wish_rejected', "Something went wrong releasing your lantern. Please try again.");
        }
    });

    socket.on('disconnect', () => {
        console.log(`❌ User disconnected: ${socket.id}`);
    });
});

// --- ADMIN DASHBOARD REST ROUTES ---
// The password is sent in the `x-admin-password` header and checked against
// the ADMIN_PASSWORD environment variable.
const requireAdmin = (req, res, next) => {
    if (!ADMIN_PASSWORD) {
        return res.status(503).json({ error: "Admin access is not configured on the server." });
    }
    if (!passwordMatches(req.get('x-admin-password'), ADMIN_PASSWORD)) {
        return res.status(403).json({ error: "Unauthorized. Wrong Password." });
    }
    next();
};

// 1. Fetch the latest wishes for the admin table (optional ?q= search)
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
app.get('/api/wishes', requireAdmin, async (req, res) => {
    try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const filter = q ? { $or: [
            { message: { $regex: escapeRegex(q), $options: 'i' } },
            { author: { $regex: escapeRegex(q), $options: 'i' } },
        ] } : {};
        const wishes = await Wish.find(filter).sort({ createdAt: -1 }).limit(1000);
        res.json(wishes);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch data." });
    }
});

// Admin: make one wish the "wish of the night" (clears the previous one).
app.post('/api/wishes/:id/feature', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: "Invalid lantern id." });
    try {
        await Wish.updateMany({ featuredAt: { $exists: true }, _id: { $ne: id } }, { $unset: { featuredAt: 1 } });
        const wish = await Wish.findByIdAndUpdate(id, { featuredAt: new Date() }, { new: true });
        if (!wish) return res.status(404).json({ error: "Lantern not found." });
        featuredCache = null;
        res.json({ message: "This is now the wish of the night." });
    } catch (error) {
        res.status(500).json({ error: "Failed to feature the wish." });
    }
});

app.delete('/api/featured', requireAdmin, async (req, res) => {
    try {
        await Wish.updateMany({ featuredAt: { $exists: true } }, { $unset: { featuredAt: 1 } });
        featuredCache = null;
        res.json({ message: "Wish of the night cleared." });
    } catch (error) {
        res.status(500).json({ error: "Failed to clear." });
    }
});

// Public: the current wish of the night (cached for a minute).
let featuredCache = null;
app.get('/api/featured', async (req, res) => {
    try {
        if (!featuredCache || Date.now() - featuredCache.at > 60 * 1000) {
            const wish = await Wish.findOne({ featuredAt: { $exists: true } })
                .sort({ featuredAt: -1 }).select('message author style createdAt').lean();
            featuredCache = { at: Date.now(), wish };
        }
        res.json(featuredCache.wish || null);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch." });
    }
});

// Public: how many lanterns rose recently, and from which places
// ("your wish is not alone"). Cached for a minute.
let statsCache = null;
app.get('/api/stats/recent', async (req, res) => {
    try {
        if (!statsCache || Date.now() - statsCache.at > 60 * 1000) {
            const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
            const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const [lastHour, lastDay, places] = await Promise.all([
                Wish.countDocuments({ createdAt: { $gte: hourAgo } }),
                Wish.countDocuments({ createdAt: { $gte: dayAgo } }),
                Wish.aggregate([
                    { $match: { createdAt: { $gte: dayAgo }, place: { $type: 'string' } } },
                    { $group: { _id: '$place', n: { $sum: 1 }, last: { $max: '$createdAt' } } },
                    { $sort: { last: -1 } },
                    { $limit: 6 },
                ]),
            ]);
            statsCache = { at: Date.now(), data: { lastHour, lastDay, places: places.map(p => p._id) } };
        }
        res.json(statsCache.data);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch." });
    }
});

// Public: one wish by id (share links, "find my lantern"). Every wish is
// already visible to everyone in the sky, so this exposes nothing new.
app.get('/api/wishes/:id', async (req, res) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
        return res.status(400).json({ error: "Invalid lantern id." });
    }
    try {
        const wish = await Wish.findById(id).select('message author style createdAt').lean();
        if (!wish) return res.status(404).json({ error: "Lantern not found." });
        res.json(wish);
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch the lantern." });
    }
});

// 2. Bulk Delete Route
app.delete('/api/wishes/bulk', requireAdmin, async (req, res) => {
    const { ids } = req.body || {};

    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "No messages selected." });
    }
    const validIds = ids.filter(id => typeof id === 'string' && mongoose.isValidObjectId(id));
    if (validIds.length === 0) {
        return res.status(400).json({ error: "No valid message IDs." });
    }

    try {
        const result = await Wish.deleteMany({ _id: { $in: validIds } });
        res.json({ message: `Success! Cleaned up ${result.deletedCount} spam messages.` });
    } catch (error) {
        res.status(500).json({ error: "Failed to delete messages." });
    }
});

app.get('/', (req, res) => {
    res.send('Global Wish Lanterns Server is running! 🏮');
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
    console.log(`🚀 Server listening on port ${PORT}`);
});

// Keeps the Render free-tier server awake. RENDER_EXTERNAL_URL is set by Render
// automatically; locally this is skipped.
const SELF_URL = process.env.RENDER_EXTERNAL_URL;
if (SELF_URL) {
    setInterval(() => {
        https.get(SELF_URL, (resp) => {
            resp.resume();
            if (resp.statusCode === 200) {
                console.log('✅ Self-ping successful: Server kept alive');
            }
        }).on('error', (err) => {
            console.error('❌ Self-ping failed:', err.message);
        });
    }, 14 * 60 * 1000);
}
