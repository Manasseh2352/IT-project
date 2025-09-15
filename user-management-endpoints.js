// Add these endpoints to server.js after the existing admin endpoints

// Delete user endpoint (Admin and SuperAdmin only)
app.delete('/api/admin/users/:userId', authenticateToken, authorizeRole(['admin', 'superadmin']), async (req, res) => {
  const { userId } = req.params;
  const currentUserId = req.user.id;

  try {
    // Prevent users from deleting themselves
    if (parseInt(userId) === currentUserId) {
      return res.status(400).json({ message: 'You cannot delete your own account' });
    }

    // Check if user exists
    const [users] = await pool.promise().execute('SELECT role FROM users WHERE id = ?', [userId]);
    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    const targetUser = users[0];

    // Prevent admin from deleting superadmin
    if (req.user.role === 'admin' && targetUser.role === 'superadmin') {
      return res.status(403).json({ message: 'Admin cannot delete SuperAdmin accounts' });
    }

    // Delete the user
    await pool.promise().execute('DELETE FROM users WHERE id = ?', [userId]);

    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ message: 'Failed to delete user', error: error.message });
  }
});

// Update user endpoint (Admin and SuperAdmin only)
app.put('/api/admin/users/:userId', authenticateToken, authorizeRole(['admin', 'superadmin']), async (req, res) => {
  const { userId } = req.params;
  const { username, email, role } = req.body;
  const currentUserId = req.user.id;

  try {
    // Prevent users from editing themselves
    if (parseInt(userId) === currentUserId) {
      return res.status(400).json({ message: 'Use the profile page to edit your own account' });
    }

    // Check if user exists
    const [users] = await pool.promise().execute('SELECT role FROM users WHERE id = ?', [userId]);
    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    const targetUser = users[0];

    // Prevent admin from editing superadmin
    if (req.user.role === 'admin' && targetUser.role === 'superadmin') {
      return res.status(403).json({ message: 'Admin cannot edit SuperAdmin accounts' });
    }

    // Validate input
    if (!username || !email) {
      return res.status(400).json({ message: 'Username and email are required' });
    }

    // Check if email is already taken by another user
    const [existingUsers] = await pool.promise().execute('SELECT id FROM users WHERE email = ? AND id != ?', [email, userId]);
    if (existingUsers.length > 0) {
      return res.status(409).json({ message: 'Email is already taken by another user' });
    }

    // Update the user
    await pool.promise().execute(
      'UPDATE users SET username = ?, email = ?, role = ? WHERE id = ?',
      [username, email, role, userId]
    );

    res.json({ message: 'User updated successfully' });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ message: 'Failed to update user', error: error.message });
  }
});

// Profile update endpoints

// Endpoint to update user profile data (username, phone)
app.put('/api/user/profile', authenticateToken, async (req, res) => {
  try {
    const { username, phone } = req.body;
    const userId = req.user.id;

    if (!username) {
      return res.status(400).json({ message: 'Username is required' });
    }

    const [result] = await pool.promise().execute(
      'UPDATE users SET username = ?, phone = ? WHERE id = ?',
      [username, phone || null, userId]
    );

    res.json({ message: 'Profile updated successfully' });
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Endpoint to upload profile image
const multer = require('multer');
const { Storage } = require('@google-cloud/storage');
const path = require('path');
const crypto = require('crypto');

// Configure multer for memory storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPG and PNG are allowed.'));
    }
  }
});

// Initialize Google Cloud Storage
const gc = new Storage({
  keyFilename: path.join(__dirname, 'gcloud-key.json'),
  projectId: process.env.GCLOUD_PROJECT_ID
});
const bucket = gc.bucket(process.env.GCLOUD_STORAGE_BUCKET);

// Upload profile image endpoint
app.post('/api/user/profile/image', authenticateToken, upload.single('profileImage'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const userId = req.user.id;
    const blob = bucket.file(`profile-images/${userId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(req.file.originalname)}`);
    const blobStream = blob.createWriteStream({
      resumable: false,
      contentType: req.file.mimetype,
      predefinedAcl: 'publicRead'
    });

    blobStream.on('error', (err) => {
      console.error('Upload error:', err);
      res.status(500).json({ message: 'Upload error' });
    });

    blobStream.on('finish', async () => {
      const publicUrl = `https://storage.googleapis.com/${bucket.name}/${blob.name}`;

      // Update user profile_image URL in database
      await pool.promise().execute(
        'UPDATE users SET profile_image = ? WHERE id = ?',
        [publicUrl, userId]
      );

      res.json({ message: 'Profile image uploaded successfully', imageUrl: publicUrl });
    });

    blobStream.end(req.file.buffer);
  } catch (error) {
    console.error('Error uploading profile image:', error);
    res.status(500).json({ message: 'Server error' });
  }
});
