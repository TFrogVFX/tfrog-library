// Signing the list of an update (version.json) – so an installed panel only takes updates its maker released.
// Used by tools/release.py; needs nothing but Node.
//
//   node tools/sign.js make-key <private key file>          a new key pair: the private key into that file (keep it
//                                                           OUT of the repository and make a backup), the public
//                                                           key is printed – it goes into the panel (UPDATE_KEYS)
//   node tools/sign.js public <private key file>            prints the public key that belongs to a private key
//   node tools/sign.js sign <private key file> <file>       writes <file>.sig
//   node tools/sign.js verify <file> <public key> [more …]  exit 0 when <file>.sig is the signature of one of the keys
//
// RSA 3072 with SHA-256 (PKCS#1 v1.5): the kind of signature every Node inside After Effects can check.
// A public key is written as one line of base64 (its DER / SPKI form); the signature file is base64 too.
const crypto = require('crypto'), fs = require('fs'), path = require('path');

const pubLine = key => crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
const pubPem = line => '-----BEGIN PUBLIC KEY-----\n' + String(line).replace(/\s+/g, '').replace(/(.{64})/g, '$1\n').replace(/\n$/, '') + '\n-----END PUBLIC KEY-----\n';
function die(msg) { console.error(msg); process.exit(1); }

const [cmd, a, b, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'make-key') {
    if (!a) die('usage: node tools/sign.js make-key <private key file>');
    if (fs.existsSync(a)) die('There is a key in ' + a + ' already – it is not written over. (Another one: give another file name.)');
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
    fs.mkdirSync(path.dirname(path.resolve(a)), { recursive: true });
    fs.writeFileSync(a, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    console.log(pubLine(privateKey));
  } else if (cmd === 'public') {
    console.log(pubLine(crypto.createPrivateKey(fs.readFileSync(a))));
  } else if (cmd === 'sign') {
    if (!a || !b) die('usage: node tools/sign.js sign <private key file> <file>');
    const sig = crypto.createSign('RSA-SHA256').update(fs.readFileSync(b)).sign(crypto.createPrivateKey(fs.readFileSync(a)));
    fs.writeFileSync(b + '.sig', sig.toString('base64') + '\n');
  } else if (cmd === 'verify') {
    const keys = [b].concat(rest).filter(Boolean);
    if (!a || !keys.length) die('usage: node tools/sign.js verify <file> <public key> [more …]');
    let sig;
    try { sig = Buffer.from(fs.readFileSync(a + '.sig', 'utf8').trim(), 'base64'); } catch (e) { die(path.basename(a) + '.sig is missing'); }
    const data = fs.readFileSync(a);
    const ok = keys.some(k => { try { return crypto.createVerify('RSA-SHA256').update(data).verify(pubPem(k), sig); } catch (e) { return false; } });
    if (!ok) die(path.basename(a) + '.sig is not the signature of ' + path.basename(a) + ' by ' + (keys.length > 1 ? 'one of the keys' : 'the key') + ' of the panel');
  } else die('usage: node tools/sign.js make-key | public | sign | verify  (see the top of this file)');
} catch (e) { die(String((e && e.message) || e)); }
