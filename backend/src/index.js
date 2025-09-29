const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const fortunesPath = path.join(__dirname, 'fortunes.json');
const fortunes = JSON.parse(fs.readFileSync(fortunesPath, 'utf8'));

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

// Publicly serve fortunes content by index (no signature verification).
app.get('/fortune/:index', (req, res) => {
  const idx = Number(req.params.index);
  if (!Number.isFinite(idx) || idx < 0 || idx >= fortunes.length) {
    return res.status(400).json({ error: 'Invalid index' });
  }
  return res.json({ plaintext: fortunes[idx] });
});

function startServer(preferredPort, maxIncrements = 50) {
  return new Promise((resolve, reject) => {
    let port = preferredPort;
    let attempts = 0;
    let server;

    const tryListen = () => {
      server = app.listen(port, () => {
        const actual = server.address().port;
        console.log(`Backend listening on http://localhost:${actual}`);
        resolve(server);
      });
      server.on('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && attempts < maxIncrements) {
          attempts += 1;
          port += 1;
          setTimeout(tryListen, 50);
        } else if (err && err.code === 'EACCES' && attempts < maxIncrements) {
          attempts += 1;
          port += 1;
          setTimeout(tryListen, 50);
        } else {
          reject(err);
        }
      });
    };

    tryListen();
  });
}

(async () => {
  const preferred = Number(process.env.PORT || 3001);
  try {
    await startServer(preferred, 100);
  } catch (e) {
    console.error('Failed to bind port range starting at', preferred, e);
    // last resort: ask OS for a random free port
    const server = app.listen(0, () => {
      const actual = server.address().port;
      console.log(`Backend listening on random port http://localhost:${actual}`);
    });
  }
})();


