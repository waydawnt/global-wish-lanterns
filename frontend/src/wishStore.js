// Keeps the wishes received from the server so the 3D scene can be rebuilt
// (e.g. after a quality change) without asking the server again.

const MAX_KEPT = 2000;
const wishes = [];
const listeners = new Set();
let attached = false;
let lastSent = null; // { message, nonce, at } — to recognise our own lantern

function emit(event) {
    listeners.forEach(fn => fn(event));
}

export function attachSocket(socket) {
    if (attached) return;
    attached = true;

    socket.on('initial_wishes', (list) => {
        wishes.length = 0;
        wishes.push(...list.slice(-MAX_KEPT));
        emit({ type: 'reset', wishes });
    });

    socket.on('new_wish', (wish) => {
        wishes.push(wish);
        if (wishes.length > MAX_KEPT) wishes.shift();
        const own = !!lastSent && Date.now() - lastSent.at < 15000 &&
            ((lastSent.nonce && wish.nonce === lastSent.nonce) || lastSent.message === wish.message);
        if (own) lastSent = null;
        emit({ type: 'add', wish, own });
    });
}

export function markSent(message, nonce) {
    lastSent = { message: message.trim(), nonce, at: Date.now() };
}

export function getWishes() {
    return wishes;
}

export function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
