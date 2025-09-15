const mysql = require('mysql2');
require('dotenv').config();

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'node_app'
};

// Create database first, then pool
async function initializeDatabase() {
  const connection = mysql.createConnection({
    host: dbConfig.host,
    user: dbConfig.user,
    password: dbConfig.password
  });

  try {
    await connection.promise().execute(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\``);
    console.log(`Database '${dbConfig.database}' ensured to exist`);
  } catch (error) {
    console.error('Error creating database:', error);
  } finally {
    connection.end();
  }

  // Now create the pool with the database that exists
  const pool = mysql.createPool({
    ...dbConfig,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  });

  // Test the pool connection
  try {
    const testConnection = await pool.promise().execute('SELECT 1 as test');
    console.log('Pool connection test successful:', testConnection);
  } catch (error) {
    console.error('Pool connection test failed:', error);
  }

  return pool;
}

async function createTables(pool) {
  try {
    // Create users table
    await pool.promise().execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(50) NOT NULL,
        email VARCHAR(100) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(20) DEFAULT 'user',
        phone VARCHAR(20),
        profile_image VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Add missing columns if they don't exist (for existing tables)
    try {
      await pool.promise().execute(`ALTER TABLE users ADD COLUMN phone VARCHAR(20)`);
    } catch (error) {
      if (!error.message.includes('Duplicate column name')) {
        console.log('Error adding phone column:', error.message);
      }
    }

    try {
      await pool.promise().execute(`ALTER TABLE users ADD COLUMN profile_image VARCHAR(255)`);
    } catch (error) {
      if (!error.message.includes('Duplicate column name')) {
        console.log('Error adding profile_image column:', error.message);
      }
    }

    try {
      await pool.promise().execute(`ALTER TABLE users ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`);
    } catch (error) {
      if (!error.message.includes('Duplicate column name')) {
        console.log('Error adding updated_at column:', error.message);
      }
    }

    // Create roles table
    await pool.promise().execute(`
      CREATE TABLE IF NOT EXISTS roles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(20) UNIQUE NOT NULL
      )
    `);

    // Insert default roles
    await pool.promise().execute(`
      INSERT IGNORE INTO roles (name) VALUES ('user'), ('admin'), ('superadmin')
    `);

    // Create payments table
    await pool.promise().execute(`
      CREATE TABLE IF NOT EXISTS payments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        status VARCHAR(20) DEFAULT 'pending',
        paystack_ref VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    console.log('Tables created successfully');
  } catch (error) {
    console.error('Error creating tables:', error);
  }
}

module.exports = { initializeDatabase, createTables };
