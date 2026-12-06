const mongoose = require('mongoose');

const wishSchema = new mongoose.Schema({
    message: {
        type: String,
        required: true,
        minLength: [5, 'Your wish is too short! Please write at least 5 characters.'], // Spam Shield
        maxLength: [300, 'Your wish is too long! Keep it under 300 characters.'], // Keeps the database light
        trim: true // Spam Shield: Removes invisible spaces (e.g., "     ") before saving
    },
    author: { 
        type: String, 
        default: 'Anonymous',
        maxLength: 40,
        trim: true 
    },
    // Lantern look chosen by the sender (validated against lib/styles.js).
    style: {
        shape: { type: String, default: 'classic' },
        paper: { type: String, default: 'amber' },
        pattern: { type: String, default: 'none' },
        flame: { type: String, default: 'warm' },
    },
    // Set by the admin to make this the "wish of the night".
    featuredAt: { type: Date, index: { sparse: true } },
    x: { type: Number, required: true },
    y: { type: Number, required: true },
    z: { type: Number, required: true },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('Wish', wishSchema);