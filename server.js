const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'agri_track_secret_2026';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'frontend')));

// Database Setup
const db = new sqlite3.Database('./farm_assets.db', (err) => {
  if (err) console.error('❌ DB Connection Failed:', err);
  else console.log('✅ Connected to SQLite');
});

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT, email TEXT UNIQUE, phone TEXT, role TEXT, password TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER, name TEXT, type TEXT, purchase_date TEXT,
    usage_hours REAL, last_maintenance TEXT, condition TEXT,
    risk_level TEXT DEFAULT 'Low', created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS maintenance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER, type TEXT, cost REAL, date TEXT,
    technician TEXT, notes TEXT, status TEXT DEFAULT 'Completed',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(asset_id) REFERENCES assets(id)
  )`);
});

// Auth Middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access denied' });
  jwt.verify(token, SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid token' });
    req.user = user;
    next();
  });
};

// 🔐 AUTH
app.post('/api/auth/register', async (req, res) => {
  const { name, email, phone, role, password, confirmPassword } = req.body;
  if (!name || !email || !password || password !== confirmPassword) {
    return res.status(400).json({ error: 'Invalid input or passwords mismatch' });
  }
  try {
    const hashed = await bcrypt.hash(password, 10);
    db.run(`INSERT INTO users (name, email, phone, role, password) VALUES (?, ?, ?, ?, ?)`,
      [name, email, phone, role || 'Farmer', hashed], function(err) {
        if (err?.message?.includes('UNIQUE')) return res.status(400).json({ error: 'Email already registered' });
        res.json({ message: 'Registration successful' });
      });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
    if (!user || err) return res.status(400).json({ error: 'Invalid credentials' });
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ error: 'Invalid credentials' });
    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, SECRET, { expiresIn: '24h' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  });
});

// 🚜 ASSETS
app.get('/api/assets', authenticateToken, (req, res) => {
  db.all(`SELECT * FROM assets WHERE user_id = ? ORDER BY created_at DESC`, [req.user.id], (err, rows) => {
    res.json(rows || []);
  });
});
app.post('/api/assets', authenticateToken, (req, res) => {
  const { name, type, purchase_date, usage_hours, last_maintenance, condition } = req.body;
  db.run(`INSERT INTO assets (user_id, name, type, purchase_date, usage_hours, last_maintenance, condition) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, name, type, purchase_date, usage_hours, last_maintenance, condition], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ id: this.lastID, message: 'Asset added' });
    });
});
app.delete('/api/assets/:id', authenticateToken, (req, res) => {
  db.run(`DELETE FROM assets WHERE id = ? AND user_id = ?`, [req.params.id, req.user.id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Asset deleted' });
  });
});

// 🛠️ MAINTENANCE
app.get('/api/maintenance', authenticateToken, (req, res) => {
  db.all(`SELECT m.*, a.name as asset_name FROM maintenance m JOIN assets a ON m.asset_id = a.id WHERE a.user_id = ? ORDER BY m.date DESC`,
    [req.user.id], (err, rows) => res.json(rows || []));
});
app.post('/api/maintenance', authenticateToken, (req, res) => {
  const { asset_id, type, cost, date, technician, notes } = req.body;
  db.run(`INSERT INTO maintenance (asset_id, type, cost, date, technician, notes) VALUES (?, ?, ?, ?, ?, ?)`,
    [asset_id, type, cost, date, technician, notes], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ id: this.lastID, message: 'Maintenance logged' });
    });
});

// 🤖 AI PREDICTION
app.post('/api/predict', authenticateToken, (req, res) => {
  const { usage_hours, temperature, maintenance_freq, condition } = req.body;
  let risk = 'Low', action = 'Routine monitoring', color = 'success', confidence = 0.92;
  if (usage_hours > 500 || temperature > 85 || condition === 'Poor') {
    risk = 'High'; action = 'Immediate inspection required'; color = 'danger'; confidence = 0.85;
  } else if (usage_hours > 300 || temperature > 70 || condition === 'Fair') {
    risk = 'Medium'; action = 'Schedule maintenance within 7 days'; color = 'warning'; confidence = 0.88;
  }
  res.json({ risk, action, color, confidence });
});

// 📈 ANALYTICS
app.get('/api/analytics', authenticateToken, (req, res) => {
  db.all(`
    SELECT 
      COUNT(*) as total_assets,
      SUM(CASE WHEN condition IN ('Good','Excellent') THEN 1 ELSE 0 END) as healthy_assets,
      SUM(CASE WHEN risk_level = 'High' THEN 1 ELSE 0 END) as high_risk,
      COALESCE(SUM(m.cost), 0) as total_maintenance_cost
    FROM assets a LEFT JOIN maintenance m ON a.id = m.asset_id WHERE a.user_id = ?
  `, [req.user.id], (err, row) => {
    res.json(row[0] || { total_assets: 0, healthy_assets: 0, high_risk: 0, total_maintenance_cost: 0 });
  });
});

app.listen(PORT, () => console.log(`🚀 Server running: http://localhost:${PORT}`));