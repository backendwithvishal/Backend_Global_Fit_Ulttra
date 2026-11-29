#!/usr/bin/env node
import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32ToBuffer(base32Str) {
    if (!base32Str || typeof base32Str !== 'string') return Buffer.alloc(0);
    const cleaned = base32Str.toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = '';
    for (let i = 0; i < cleaned.length; i++) {
        const val = BASE32_ALPHABET.indexOf(cleaned[i]);
        if (val === -1) continue;
        bits += val.toString(2).padStart(5, '0');
    }
    const bytes = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
        bytes.push(parseInt(bits.slice(i, i + 8), 2));
    }
    return Buffer.from(bytes);
}

const secret = process.argv[2];

if (!secret) {
    console.error('Usage: node backend/scripts/get-totp.js <BASE32_SECRET>');
    console.error('Example: node backend/scripts/get-totp.js JBSWY3DPEHPK3PXP');
    process.exit(1);
}

function getTOTP(sec) {
    const keyBuffer = base32ToBuffer(sec);
    const key = keyBuffer.length > 0 ? keyBuffer : Buffer.from(sec, 'utf-8');
    const epoch = Math.floor(Date.now() / 1000);
    const timeStep = Math.floor(epoch / 30);
    const secondsRemaining = 30 - (epoch % 30);

    const msg = Buffer.alloc(8);
    msg.writeBigInt64BE(BigInt(timeStep));

    const hmac = crypto.createHmac('sha1', key);
    hmac.update(msg);
    const digest = hmac.digest();

    const offset = digest[digest.length - 1] & 0x0f;
    const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
    const code = binary.toString().padStart(6, '0');

    return { code, secondsRemaining };
}

const { code, secondsRemaining } = getTOTP(secret);
console.log('\n=======================================');
console.log(`  Current TOTP Code : \x1b[32m\x1b[1m${code}\x1b[0m`);
console.log(`  Valid for next    : ${secondsRemaining}s`);
console.log('=======================================\n');
