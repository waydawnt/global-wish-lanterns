const test = require('node:test');
const assert = require('node:assert');
const { validateWish, getClientIp, passwordMatches } = require('./validation');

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
