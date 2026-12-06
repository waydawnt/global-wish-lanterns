// One-off privacy cleanup: erase the `place` field that an earlier version
// saved from the sender's time zone. Dry run by default.
//
//   node scripts/clear-places.js          # shows how many wishes have it
//   node scripts/clear-places.js --apply  # erases it
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
    await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || undefined });
    const wishes = mongoose.connection.collection('wishes');
    const withPlace = await wishes.countDocuments({ place: { $exists: true } });
    console.log(`Wishes with a saved place: ${withPlace}`);
    if (process.argv.includes('--apply') && withPlace > 0) {
        const r = await wishes.updateMany({ place: { $exists: true } }, { $unset: { place: '' } });
        console.log(`Erased the place from ${r.modifiedCount} wishes.`);
    } else if (withPlace > 0) {
        console.log('Dry run. Re-run with --apply to erase it.');
    }
    await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
