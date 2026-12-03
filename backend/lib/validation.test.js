const test = require('node:test');
const assert = require('node:assert');
const { validateWish, getClientIp, passwordMatches, placeFromTimeZone } = require('./validation');

test('rejects short, missing, and non-string messages', () => {
    assert.strictEqual(validateWish({ message: '  hi  ' }).ok, false);
    assert.strictEqual(validateWish({}).ok, false);
    assert.strictEqual(validateWish({ message: 12345 }).ok, false);
    assert.strictEqual(validateWish(null).ok, false);
});

test('rejects messages over 300 chars', () => {
    assert.strictEqual(validateWish({ message: 'a'.repeat(301) }).ok, false);
    assert.strictEqual(validateWish({ message: 'a'.repeat(300) }).ok, true);
});

test('normalises author', () => {
    assert.strictEqual(validateWish({ message: 'hello world' }).author, 'Anonymous');
    assert.strictEqual(validateWish({ message: 'hello world', author: '   ' }).author, 'Anonymous');
    assert.strictEqual(validateWish({ message: 'hello world', author: { x: 1 } }).author, 'Anonymous');
    assert.strictEqual(validateWish({ message: 'hello world', author: 'b'.repeat(100) }).author.length, 40);
});

test('trims message', () => {
    assert.strictEqual(validateWish({ message: '  hello world  ' }).message, 'hello world');
});

test('getClientIp uses first X-Forwarded-For entry', () => {
    assert.strictEqual(getClientIp({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }, '9.9.9.9'), '1.2.3.4');
    assert.strictEqual(getClientIp({}, '9.9.9.9'), '9.9.9.9');
});

test('passwordMatches', () => {
    assert.strictEqual(passwordMatches('secret', 'secret'), true);
    assert.strictEqual(passwordMatches('wrong', 'secret'), false);
    assert.strictEqual(passwordMatches('', ''), false);
    assert.strictEqual(passwordMatches('x', undefined), false);
    assert.strictEqual(passwordMatches(undefined, 'secret'), false);
});

test('style is sanitised to allowed values', () => {
    const ok = validateWish({ message: 'hello world', style: { shape: 'star', paper: 'jade', pattern: 'waves', flame: 'violet' } });
    assert.deepStrictEqual(ok.style, { shape: 'star', paper: 'jade', pattern: 'waves', flame: 'violet' });
    const bad = validateWish({ message: 'hello world', style: { shape: '<script>', paper: 42, extra: 'x' } });
    assert.deepStrictEqual(bad.style, { shape: 'classic', paper: 'amber', pattern: 'none', flame: 'warm' });
    assert.strictEqual(validateWish({ message: 'hello world' }).style.shape, 'classic');
});

test('nonce must be a short alphanumeric id', () => {
    assert.strictEqual(validateWish({ message: 'hello world', nonce: 'abc123xyz' }).nonce, 'abc123xyz');
    assert.strictEqual(validateWish({ message: 'hello world', nonce: '<x>' }).nonce, undefined);
    assert.strictEqual(validateWish({ message: 'hello world', nonce: 'a'.repeat(40) }).nonce, undefined);
});

test('place comes only from a well-formed time zone city', () => {
    assert.strictEqual(placeFromTimeZone('Asia/Kolkata'), 'Kolkata');
    assert.strictEqual(placeFromTimeZone('America/Argentina/Buenos_Aires'), 'Buenos Aires');
    assert.strictEqual(placeFromTimeZone('Etc/GMT+5'), undefined);
    assert.strictEqual(placeFromTimeZone('<script>'), undefined);
    assert.strictEqual(placeFromTimeZone(42), undefined);
    assert.strictEqual(validateWish({ message: 'hello world', tz: 'Europe/London' }).place, 'London');
});
