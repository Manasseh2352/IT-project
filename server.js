const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { initializeDatabase, createTables } = require('./db');
const { authenticateToken, authorizeRole } = require('./auth');

const app = express();
const PORT = process.env.PORT || 8000;

// Global pool variable
let pool;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serve static files from the "public" directory
app.use(express.static('public'));

// Initialize database and tables
(async () => {
  try {
    pool = await initializeDatabase();
    await createTables(pool);
    console.log('Database initialization completed successfully');
  } catch (error) {
    console.error('Database initialization failed:', error);
    process.exit(1);
  }
})();

app.get('/', (req, res) => {
    res.sendFile(__dirname + '/public/index.html');
});

// Admin panel route - requires admin or superadmin role
app.get('/admin', authenticateToken, authorizeRole(['admin', 'superadmin']), (req, res) => {
    res.sendFile(__dirname + '/public/admin.html');
});

// Temporary debug endpoint to list all users (for verification only)
app.get('/debug/users', async (req, res) => {
  try {
    const [users] = await pool.promise().execute('SELECT id, username, email FROM users ORDER BY id');
    res.json({ users });
  } catch (error) {
    console.error('Error fetching users for debug:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Superadmin panel route - requires superadmin role only (exclude admin)
app.get('/superadmin', authenticateToken, authorizeRole(['superadmin']), (req, res) => {
    res.sendFile(__dirname + '/public/superadmin.html');
});

app.get('/message', (req, res) => {
  res.json({ message: "Hello from the server!" });
});

// Registration endpoint
app.post('/api/register', async (req, res) => {
  console.log('Registration request received:', req.body);

  if (!req.body) {
    console.log('No request body');
    return res.status(400).json({ message: 'Invalid request body' });
  }

  const username = req.body.username;
  const email = req.body.email;
  const password = req.body.password;

  console.log('Extracted data:', { username, email, password: password ? '[HIDDEN]' : null });

  if (!username || !email || !password) {
    console.log('Missing required fields');
    return res.status(400).json({ message: 'All fields are required' });
  }

  try {
    console.log('Checking if user exists...');
    // Check if user already exists
    const result = await pool.promise().execute(
      'SELECT id FROM users WHERE email = ?',
      [email]
    );
    console.log('User check result:', result);

    const existingUser = result && Array.isArray(result) ? result[0] : [];
    console.log('existingUser array:', existingUser);

    if (existingUser.length > 0) {
      console.log('User already exists');
      return res.status(409).json({ message: 'User already exists' });
    }

    console.log('Hashing password...');
    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    console.log('Password hashed successfully');

    console.log('Inserting new user...');
    console.log('Pool object:', typeof pool, pool ? 'pool exists' : 'pool is null/undefined');

    // Check if this is the first user (make them superadmin)
    const [userCount] = await pool.promise().execute('SELECT COUNT(*) as count FROM users');
    const userRole = userCount[0].count === 0 ? 'superadmin' : 'user';

    // Insert new user
    const insertResult = await pool.promise().execute(
      'INSERT INTO users (username, email, password, role) VALUES (?, ?, ?, ?)',
      [username, email, hashedPassword, userRole]
    );
    console.log('Insert result:', insertResult);
    console.log('Insert result type:', typeof insertResult);
    console.log('Insert result is array:', Array.isArray(insertResult));

    if (!insertResult || !Array.isArray(insertResult)) {
      throw new Error('pool.execute returned invalid result: ' + JSON.stringify(insertResult));
    }

    const [rows, fields] = insertResult;
    console.log('Rows:', rows);
    console.log('Insert successful, userId:', rows.insertId);

    const roleMessage = userRole === 'superadmin' ? ' (SuperAdmin)' : '';
    res.status(201).json({ message: `User registered successfully${roleMessage}`, userId: rows.insertId, role: userRole });
  } catch (error) {
    console.error('Registration error details:', {
      message: error.message,
      code: error.code,
      errno: error.errno,
      sqlState: error.sqlState,
      sqlMessage: error.sqlMessage,
      sql: error.sql,
      stack: error.stack
    });
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Login endpoint
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  try {
    // Find user by email
    const [users] = await pool.promise().execute(
      'SELECT id, username, email, password, role FROM users WHERE email = ?',
      [email]
    );

    if (users.length === 0) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const user = users[0];

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, username: user.username, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Set token in cookie
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    });

    res.json({ message: 'Login successful', token, user: { id: user.id, username: user.username, role: user.role } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get user data endpoint
app.get('/api/user', authenticateToken, async (req, res) => {
  try {
    const [users] = await pool.promise().execute(
      'SELECT id, username, email, role, phone, profile_image, created_at, updated_at FROM users WHERE id = ?',
      [req.user.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({ user: users[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Logout endpoint
app.post('/api/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ message: 'Logout successful' });
});

// Get payment history endpoint
app.get('/api/payments', authenticateToken, async (req, res) => {
  try {
    const [payments] = await pool.promise().execute(
      'SELECT id, amount, status, paystack_ref, created_at FROM payments WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );

    res.json({ payments });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Admin endpoints
app.get('/api/admin/users', authenticateToken, authorizeRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const [users] = await pool.promise().execute(
      'SELECT id, username, email, role, created_at FROM users ORDER BY created_at DESC'
    );

    res.json({ users });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Admin delete user endpoint
app.delete('/api/admin/users/:id', authenticateToken, authorizeRole(['admin', 'superadmin']), async (req, res) => {
  const userId = req.params.id;

  try {
    // Prevent deleting the last superadmin
    const [userToDelete] = await pool.promise().execute('SELECT role FROM users WHERE id = ?', [userId]);
    if (userToDelete.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (userToDelete[0].role === 'superadmin') {
      const [superadmins] = await pool.promise().execute('SELECT COUNT(*) as count FROM users WHERE role = "superadmin"');
      if (superadmins[0].count <= 1) {
        return res.status(400).json({ message: 'Cannot delete the last SuperAdmin user' });
      }
    }

    // Prevent admin from deleting other admins or superadmins
    if (req.user.role === 'admin' && (userToDelete[0].role === 'admin' || userToDelete[0].role === 'superadmin')) {
      return res.status(403).json({ message: 'Admins cannot delete other admins or superadmins' });
    }

    // Prevent superadmin from deleting fellow superadmins
    if (req.user.role === 'superadmin' && userToDelete[0].role === 'superadmin') {
      return res.status(403).json({ message: 'Superadmins cannot delete other superadmins' });
    }

    // Delete user
    await pool.promise().execute('DELETE FROM users WHERE id = ?', [userId]);
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ message: 'Failed to delete user' });
  }
});

app.get('/api/admin/payments', authenticateToken, authorizeRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const [payments] = await pool.promise().execute(
      'SELECT COUNT(*) as totalPayments, SUM(CASE WHEN status = "completed" THEN 1 ELSE 0 END) as completedPayments, SUM(CASE WHEN status = "pending" THEN 1 ELSE 0 END) as pendingPayments, SUM(amount) as totalAmount FROM payments'
    );

    const [users] = await pool.promise().execute('SELECT COUNT(*) as totalUsers FROM users');

    const stats = {
      ...payments[0],
      totalUsers: users[0].totalUsers
    };

    res.json({ stats });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Superadmin endpoints
app.get('/api/superadmin/roles', authenticateToken, authorizeRole(['superadmin']), async (req, res) => {
  try {
    const [roles] = await pool.promise().execute('SELECT * FROM roles ORDER BY name');

    res.json({ roles });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

app.post('/api/superadmin/add-role', authenticateToken, authorizeRole(['superadmin']), async (req, res) => {
  const { name } = req.body;

  if (!name) {
    return res.status(400).json({ message: 'Role name is required' });
  }

  try {
    const [result] = await pool.promise().execute(
      'INSERT INTO roles (name) VALUES (?)',
      [name]
    );

    res.status(201).json({ message: 'Role added successfully', roleId: result.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ message: 'Role already exists' });
    } else {
      console.error(error);
      res.status(500).json({ message: 'Server error' });
    }
  }
});

// Payment endpoints
app.post('/api/pay/initiate', authenticateToken, async (req, res) => {
  const { amount } = req.body;

  if (!amount || amount < 100) {
    return res.status(400).json({ message: 'Amount must be at least 100 NGN' });
  }

  try {
    // Get user details
    const [users] = await pool.promise().execute(
      'SELECT email FROM users WHERE id = ?',
      [req.user.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    const user = users[0];

    // Generate unique reference
    const reference = `PAY-${req.user.id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    // Create payment record in database
    const [result] = await pool.promise().execute(
      'INSERT INTO payments (user_id, amount, status, paystack_ref) VALUES (?, ?, ?, ?)',
      [req.user.id, amount, 'pending', reference]
    );

    // Initialize Paystack transaction
    const paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: user.email,
        amount: amount * 100, // Paystack expects amount in kobo
        reference: reference,
        callback_url: `${req.protocol}://${req.get('host')}/payment/callback`
      })
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok) {
      // Update payment status to failed
      await pool.promise().execute(
        'UPDATE payments SET status = ? WHERE id = ?',
        ['failed', result.insertId]
      );
      return res.status(500).json({ message: 'Payment initialization failed' });
    }

    res.json({
      message: 'Payment initialized successfully',
      paymentUrl: paystackData.data.authorization_url,
      reference: reference
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

app.post('/api/pay/verify/:reference', authenticateToken, async (req, res) => {
  const { reference } = req.params;

  try {
    // Verify with Paystack
    const paystackResponse = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`
      }
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok) {
      return res.status(500).json({ message: 'Payment verification failed' });
    }

    // Update payment status in database
    const status = paystackData.data.status === 'success' ? 'completed' : 'failed';

    await pool.promise().execute(
      'UPDATE payments SET status = ? WHERE paystack_ref = ?',
      [status, reference]
    );

    res.json({
      message: 'Payment verified',
      status: status,
      data: paystackData.data
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Paystack webhook endpoint
app.post('/api/pay/webhook', (req, res) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const hash = crypto.createHmac('sha512', secret).update(JSON.stringify(req.body)).digest('hex');

  if (hash !== req.headers['x-paystack-signature']) {
    return res.status(400).send('Invalid signature');
  }

  const event = req.body;

  if (event.event === 'charge.success') {
    const reference = event.data.reference;

    // Update payment status
    pool.promise().execute(
      'UPDATE payments SET status = ? WHERE paystack_ref = ?',
      ['completed', reference]
    ).catch(console.error);
  }

  res.sendStatus(200);
});

app.post('/api/superadmin/change-role', authenticateToken, authorizeRole(['superadmin']), async (req, res) => {
  const { userId, newRole } = req.body;

  if (!userId || !newRole) {
    return res.status(400).json({ message: 'User ID and new role are required' });
  }

  try {
    // Check if role exists
    const [roles] = await pool.promise().execute('SELECT id FROM roles WHERE name = ?', [newRole]);
    if (roles.length === 0) {
      return res.status(400).json({ message: 'Invalid role' });
    }

    // Prevent demoting the last superadmin
    if (newRole !== 'superadmin') {
      const [superadmins] = await pool.promise().execute('SELECT COUNT(*) as count FROM users WHERE role = "superadmin"');
      if (superadmins[0].count <= 1) {
        // Check if the user being demoted is a superadmin
        const [user] = await pool.promise().execute('SELECT role FROM users WHERE id = ?', [userId]);
        if (user.length > 0 && user[0].role === 'superadmin') {
          return res.status(400).json({ message: 'Cannot demote the last SuperAdmin user' });
        }
      }
    }

    // Update user role
    await pool.promise().execute(
      'UPDATE users SET role = ? WHERE id = ?',
      [newRole, userId]
    );

    res.json({ message: 'User role updated successfully' });
  } catch (error) {
    console.error('Change role error:', error);
    res.status(500).json({ message: 'Failed to update role', error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
