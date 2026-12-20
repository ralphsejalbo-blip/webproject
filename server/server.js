

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');

require('dotenv').config();

const db = require('./db');
const JWT_SECRET = process.env.JWT_SECRET;

const app = express();
const PORT = process.env.PORT || 3000;

// CORS CONFIGURATION
app.use(cors({
    origin: 'https://webproject-production-fa4170d8.up.railway.app',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
}));

app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// VERIFY USER LOGIN
async function requireAuth(req, res, next) {
    try {
        const token = req.cookies.tpms_token;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: 'Please log in first.'
            });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        // Always get the user's current role from MySQL.
        const [users] = await db.query(
            `SELECT user_id, full_name, username, email, role
             FROM users
             WHERE user_id = ?`,
            [decoded.user_id]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'Account not found.'
            });
        }

        req.user = users[0];

        next();

    } catch (error) {
        console.error('Authentication error:', error);

        return res.status(401).json({
            success: false,
            message: 'Invalid or expired login session.'
        });
    }
}
function requireRole(...allowedRoles) {
    return function (req, res, next) {

        if (!req.user || !allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: 'You do not have permission to perform this action.'
            });
        }

        next();
    };
}
// ADMINISTRATOR PERMISSION
function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
        requireRole('admin')(req, res, next);
    });
}
// TEST ADMINISTRATOR ACCESS
app.get(
    '/api/test/admin',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
        res.json({
            success: true,
            message: 'Administrator access granted!',
            user: req.user
        });
    }
);

// TEST COORDINATOR AND ADMIN ACCESS
app.get(
    '/api/test/manager',
    requireAuth,
    requireRole('admin', 'coordinator'),
    (req, res) => {
        res.json({
            success: true,
            message: 'Manager access granted!',
            user: req.user
        });
    }
);



// LOGOUT
app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('tpms_token', {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/'
    });

    res.json({
        success: true,
        message: 'Logged out successfully.'
    });
});





// Test backend
app.get('/', (req, res) => {
    res.json({
        success: true,
        message: 'TPMS Backend Server is running!'
    });
});

// Test MySQL
app.get('/api/test-db', async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT
                DATABASE() AS database_name,
                @@hostname AS mysql_server
        `);

        const [tables] = await db.query(`
            SHOW TABLES LIKE 'users'
        `);

        res.json({
            success: true,
            database: rows[0].database_name,
            mysql_server: rows[0].mysql_server,
            users_table_exists: tables.length > 0
        });

    } catch (error) {
        console.error('MYSQL ERROR:', error);

        res.status(500).json({
            success: false,
            errorCode: error.code,
            errorMessage: error.message
        });
    }
});
// CHECK CURRENT LOGIN SESSION
app.get('/api/auth/me', async (req, res) => {
    try {
        const token = req.cookies.tpms_token;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: 'Not logged in.'
            });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        const [users] = await db.query(
            `SELECT user_id, full_name, username, email, role, created_at
             FROM users
             WHERE user_id = ?`,
            [decoded.user_id]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'User not found.'
            });
        }

        res.json({
            success: true,
            user: users[0]
        });

    } catch (error) {
        console.error(error);

        res.status(401).json({
            success: false,
            message: 'Invalid or expired session.'
        });
    }
});
// REGISTER
app.post('/api/auth/register', async (req, res) => {
    try {
        const { full_name, username, email, password } = req.body;

        if (!full_name || !username || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please complete all required fields.'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'Password must be at least 8 characters.'
            });
        }

        // Check if username or email already exists
        const [existing] = await db.query(
            'SELECT user_id FROM users WHERE username = ? OR email = ?',
            [username, email]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'Username or email is already registered.'
            });
        }

        // Hash password
        const passwordHash = await bcrypt.hash(password, 12);

        // New public registrations are volunteers
        const [result] = await db.query(
            `INSERT INTO users
            (full_name, username, email, password_hash, role)
            VALUES (?, ?, ?, ?, ?)`,
            [full_name, username, email, passwordHash, 'volunteer']
        );

        res.status(201).json({
            success: true,
            message: 'Account registered successfully!',
            user: {
                user_id: result.insertId,
                full_name,
                username,
                email,
                role: 'volunteer'
            }
        });

    } catch (error) {
        console.error('Registration error:', error);

        res.status(500).json({
            success: false,
            message: 'Registration failed.'
        });
    }
});

// LOGIN
app.post('/api/auth/login', async (req, res) => {
    try {
        const { identifier, password } = req.body;
        const usernameOrEmail = identifier;

        if (!usernameOrEmail || !password) {
            return res.status(400).json({
                success: false,
                message: 'Enter your username/email and password.'
            });
        }

        // Find account
        const [rows] = await db.query(
            `SELECT user_id, full_name, username, email,
                    password_hash, role
             FROM users
             WHERE username = ? OR email = ?
             LIMIT 1`,
            [usernameOrEmail, usernameOrEmail]
        );

        if (rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username/email or password.'
            });
        }

        const user = rows[0];

        // Verify password
        const passwordMatch = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username/email or password.'
            });
        }

        // Create login token
        const token = jwt.sign(
            {
                user_id: user.user_id,
                role: user.role
            },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        // Return user details, never the password hash
       // Set secure login cookie
res.cookie('tpms_token', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 24 * 60 * 60 * 1000,
    path: '/'
});

// Return user details
res.json({
    success: true,
    message: 'Login successful!',
    user: {
        user_id: user.user_id,
        full_name: user.full_name,
        username: user.username,
        email: user.email,
        role: user.role
    }
});

    } catch (error) {
        console.error('Login error:', error);

        res.status(500).json({
            success: false,
            message: 'Login failed.'
        });
    }
});
// LOGOUT
app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('tpms_token', {
        httpOnly: true,
        secure: false,
        sameSite: 'none',
        path: '/'
    });

    res.json({
        success: true,
        message: 'Logged out successfully.'
    });
});

// TEST ADMIN ACCESS
app.get('/api/test/admin',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
        res.json({
            success: true,
            message: 'Administrator access granted!',
            user: req.user
        });
    }
);

// TEST MANAGER ACCESS
app.get('/api/test/manager',
    requireAuth,
    requireRole('admin', 'coordinator'),
    (req, res) => {
        res.json({
            success: true,
            message: 'Manager access granted!',
            user: req.user
        });
    }
);


// GET SHARED TPMS DATA
// All logged-in users can view shared records.

app.get('/api/data', requireAuth, async (req, res) => {
    try {
        const [
            users,
            species,
            sites,
            speciesSites,
            batches,
            plantings,
            monitoring,
            activity
        ] = await Promise.all([
            db.query(`
                SELECT
                    user_id,
                    full_name,
                    username,
                    email,
                    role,
                    created_at
                FROM users
                ORDER BY created_at DESC
            `),

            db.query('SELECT * FROM species'),
            db.query('SELECT * FROM sites'),
            db.query('SELECT * FROM species_sites'),
            db.query('SELECT * FROM batches'),

            // Read planting records from plantings_db.
            db.query(`
                SELECT
                    ID AS planting_id,
                    batch_id,
                    site_id,
                    Date AS planting_date,
                    Species AS species_name,
                    Site AS site_name,
                    Planted AS quantity,
                    Alive AS trees_alive,
                    plantedBy,
                    planted_by_user_id AS planted_by,
                    notes
                FROM plantings_db
                ORDER BY Date DESC, ID DESC
            `),

            db.query('SELECT * FROM monitoring'),
            Promise.resolve([[]])
        ]);

        // Rebuild site_ids for each species.
        const speciesData = species[0].map(item => ({
            ...item,
            site_ids: speciesSites[0]
                .filter(link => link.species_id === item.species_id)
                .map(link => link.site_id)
        }));

        res.json({
            success: true,
            data: {
                users: users[0],
                species: speciesData,
                sites: sites[0],
                species_sites: speciesSites[0],
                batches: batches[0],
                plantings: plantings[0],
                monitoring: monitoring[0],
                activity: activity[0]
            }
        });

    } catch (error) {
        console.error('Shared data error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load shared TPMS data.'
        });
    }
});


// GET USERS API
app.get('/api/users', requireAdmin, async (req, res) => {
    try {
        const [users] = await db.query(`
            SELECT
                user_id,
                full_name,
                username,
                email,
                role,
                created_at
            FROM users
            ORDER BY created_at DESC
        `);

        res.json({
            success: true,
            users: users
        });

    } catch (error) {
        console.error('Fetch users error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to retrieve users.'
        });
    }
});

// CREATE USER API

app.post('/api/users', requireAdmin, async (req, res) => {
    try {
        const {
            full_name,
            username,
            email,
            password,
            role
        } = req.body;

        if (!full_name || !username || !email || !password || !role) {
            return res.status(400).json({
                success: false,
                message: 'Please complete all fields.'
            });
        }

        if (!['admin', 'coordinator', 'volunteer'].includes(role)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid account role.'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'Password must be at least 8 characters.'
            });
        }

        const [existing] = await db.query(
            `SELECT user_id FROM users
             WHERE username = ? OR email = ?`,
            [username.trim(), email.trim()]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'Username or email already exists.'
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const [result] = await db.query(
            `INSERT INTO users
             (full_name, username, email, password_hash, role)
             VALUES (?, ?, ?, ?, ?)`,
            [
                full_name.trim(),
                username.trim(),
                email.trim(),
                passwordHash,
                role
            ]
        );

        res.status(201).json({
            success: true,
            message: 'Account created successfully.',
            user: {
                user_id: result.insertId,
                full_name,
                username,
                email,
                role
            }
        });

    } catch (error) {
        console.error('Create user error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to create account.'
        });
    }
});

// GET SHARED TPMS DATA

app.get('/api/data', requireAuth, async (req, res) => {
    try {
        const [
    users,
    species,
    sites,
    speciesSites,
    batches,
    plantings,
    monitoring,
    activity
] = await Promise.all([
    db.query(`
        SELECT
            user_id,
            full_name,
            username,
            email,
            role,
            created_at
        FROM users
        ORDER BY created_at DESC
    `),
            db.query(`
                SELECT
                    user_id,
                    full_name,
                    username,
                    email,
                    role,
                    created_at
                FROM users
                ORDER BY created_at DESC
            `),
            db.query('SELECT * FROM species'),
            db.query('SELECT * FROM sites'),
            db.query('SELECT * FROM species_sites'),
            db.query('SELECT * FROM batches'),
            db.query('SELECT * FROM plantings'),
            db.query('SELECT * FROM monitoring'),
            Promise.resolve([[]])
        ]);

        const speciesData = species[0].map(item => ({
            ...item,
            site_ids: speciesSites[0]
                .filter(link => link.species_id === item.species_id)
                .map(link => link.site_id)
        }));

        res.json({
            success: true,
            data: {
                users: users[0],
                species: speciesData,
                sites: sites[0],
                species_sites: speciesSites[0],
                batches: batches[0],
                plantings: plantings[0],
                monitoring: monitoring[0],
                activity: activity[0]
            }
        });

    } catch (error) {
        console.error('Load shared data error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load shared data.'
        });
    }
});



// CREATE NEW SPECIES
app.post('/api/species', requireAuth, requireRole('admin', 'coordinator'), async (req, res) => {
    const {
        species_id,
        common_name,
        scientific_name,
        category,
        growth_rate,
        maturity_years,
        description,
        site_ids
    } = req.body;

    // Validate required fields
    if (!species_id || !common_name || !scientific_name) {
        return res.status(400).json({
            success: false,
            message: 'Species ID, common name, and scientific name are required.'
        });
    }

    if (site_ids !== undefined && !Array.isArray(site_ids)) {
        return res.status(400).json({
            success: false,
            message: 'Site IDs must be an array.'
        });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // Insert species information
        await connection.query(
            `INSERT INTO species
            (species_id, common_name, scientific_name, category,
             growth_rate, maturity_years, description)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                species_id,
                common_name,
                scientific_name,
                category || null,
                growth_rate || null,
                maturity_years === '' || maturity_years == null
                    ? null : Number(maturity_years),
                description || null
            ]
        );

        // Connect species to selected planting sites
        const uniqueSiteIds = [...new Set(site_ids || [])];

        for (const siteId of uniqueSiteIds) {
            await connection.query(
                `INSERT INTO species_sites (species_id, site_id)
                 VALUES (?, ?)`,
                [species_id, siteId]
            );
        }

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Species successfully saved to the shared database.',
            species: {
                species_id,
                common_name,
                scientific_name,
                category,
                growth_rate,
                maturity_years,
                description,
                site_ids: uniqueSiteIds
            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        console.error('Create species error:', error);

        res.status(500).json({
            success: false,
            message: error.code === 'ER_DUP_ENTRY'
                ? 'Species ID or scientific name already exists.'
                : 'Failed to save species.'
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});


// UPDATE EXISTING SPECIES
app.put('/api/species/:id', requireAuth, requireRole('admin', 'coordinator'), async (req, res) => {
    const {
        common_name,
        scientific_name,
        category,
        growth_rate,
        maturity_years,
        description,
        site_ids
    } = req.body;

    const speciesId = req.params.id;

    if (!common_name || !common_name.trim() ||
        !scientific_name || !scientific_name.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Common name and scientific name are required.'
        });
    }

    if (site_ids !== undefined && !Array.isArray(site_ids)) {
        return res.status(400).json({
            success: false,
            message: 'Site IDs must be an array.'
        });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [existing] = await connection.query(
            'SELECT species_id FROM species WHERE species_id = ?',
            [speciesId]
        );

        if (existing.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: 'Species not found.'
            });
        }

        await connection.query(
            `UPDATE species
             SET common_name = ?, scientific_name = ?, category = ?,
                 growth_rate = ?, maturity_years = ?, description = ?
             WHERE species_id = ?`,
            [
                common_name.trim(),
                scientific_name.trim(),
                category || null,
                growth_rate || null,
                maturity_years === '' || maturity_years == null
                    ? null : Number(maturity_years),
                description || null,
                speciesId
            ]
        );

        const uniqueSiteIds = [...new Set(site_ids || [])];

        await connection.query(
            'DELETE FROM species_sites WHERE species_id = ?',
            [speciesId]
        );

        for (const siteId of uniqueSiteIds) {
            await connection.query(
                'INSERT INTO species_sites (species_id, site_id) VALUES (?, ?)',
                [speciesId, siteId]
            );
        }

        await connection.commit();

        res.json({
            success: true,
            message: 'Species successfully updated in the shared database.'
        });

    } catch (error) {
        if (connection) await connection.rollback();

        console.error('Update species error:', error);

        res.status(500).json({
            success: false,
            message: error.code === 'ER_DUP_ENTRY'
                ? 'That scientific name already exists.'
                : 'Failed to update species.'
        });

    } finally {
        if (connection) connection.release();
    }
});

app.delete(
    '/api/species/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        try {
            const [result] = await db.query(
                'DELETE FROM species WHERE species_id = ?',
                [req.params.id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Species not found.'
                });
            }

            res.json({
                success: true,
                message: 'Species and all associated records successfully deleted.'
            });

        } catch (error) {
            console.error('Delete species error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to delete species.'
            });
        }
    }
);


// ==========================================
// PLANTING SITES API
// ==========================================

// GET ALL PLANTING SITES
// All logged-in users can view sites.
app.get('/api/sites', requireAuth, async (req, res) => {
    try {
        const [sites] = await db.query(
            'SELECT * FROM sites ORDER BY site_id ASC'
        );

        res.json({
            success: true,
            sites
        });

    } catch (error) {
        console.error('Get sites error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to retrieve planting sites.'
        });
    }
});


// CREATE NEW PLANTING SITE
// Only Admin and Coordinator can add sites.
app.post(
    '/api/sites',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const {
            site_name,
            municipality,
            site_type,
            area_hectares,
            latitude,
            longitude,
            status
        } = req.body;

        // Validate required fields
        if (
            typeof site_name !== 'string' ||
            !site_name.trim() ||
            area_hectares === '' ||
            area_hectares == null ||
            status == null ||
            typeof status !== 'string' ||
            !status.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: 'Site name, area, and status are required.'
            });
        }

        const area = Number(area_hectares);

        if (!Number.isFinite(area) || area < 0) {
            return res.status(400).json({
                success: false,
                message: 'Area must be a valid non-negative number.'
            });
        }

        if (
            latitude !== undefined &&
            latitude !== null &&
            latitude !== '' &&
            (!Number.isFinite(Number(latitude)) ||
             Number(latitude) < -90 ||
             Number(latitude) > 90)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid latitude.'
            });
        }

        if (
            longitude !== undefined &&
            longitude !== null &&
            longitude !== '' &&
            (!Number.isFinite(Number(longitude)) ||
             Number(longitude) < -180 ||
             Number(longitude) > 180)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid longitude.'
            });
        }

        let connection;
        let lockAcquired = false;

        try {
            connection = await db.getConnection();

            // Prevent simultaneous requests generating the same ID.
            const [lockRows] = await connection.query(
                "SELECT GET_LOCK('tpms_sites_id_generation', 10) AS acquired"
            );

            if (Number(lockRows[0].acquired) !== 1) {
                return res.status(503).json({
                    success: false,
                    message: 'Site ID generation is busy. Please try again.'
                });
            }

            lockAcquired = true;

            // Find the highest existing automatically generated ID.
            const [existingSites] = await connection.query(
                `SELECT site_id FROM sites
                 WHERE site_id REGEXP '^SITE-[0-9]+$'`
            );

            let highestNumber = 0;

            for (const row of existingSites) {
                const match = row.site_id.match(/^SITE-(\d+)$/);

                if (match) {
                    highestNumber = Math.max(
                        highestNumber,
                        Number(match[1])
                    );
                }
            }

            const nextNumber = highestNumber + 1;
            const siteId = `SITE-${String(nextNumber).padStart(3, '0')}`;

            // Save new site to MySQL.
            const coordinatorId =
                req.user.role === 'coordinator'
                    ? req.user.user_id
                    : null;

            await connection.query(
                `INSERT INTO sites
                (
                    site_id,
                    site_name,
                    municipality,
                    site_type,
                    area_hectares,
                    latitude,
                    longitude,
                    status,
                    coordinator_id
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    siteId,
                    site_name.trim(),
                    municipality || null,
                    site_type || null,
                    area,
                    latitude === '' || latitude == null
                        ? null : Number(latitude),
                    longitude === '' || longitude == null
                        ? null : Number(longitude),
                    status.trim(),
                    coordinatorId
                ]
            );

            res.status(201).json({
                success: true,
                message: 'Planting site successfully saved!',
                site: {
                    site_id: siteId,
                    site_name: site_name.trim(),
                    municipality: municipality || null,
                    site_type: site_type || null,
                    area_hectares: area,
                    latitude: latitude || null,
                    longitude: longitude || null,
                    status: status.trim(),
                    coordinator_id: coordinatorId
                }
            });

        } catch (error) {
            console.error('Create site error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to save planting site.'
            });

        } finally {
            if (connection) {
                if (lockAcquired) {
                    try {
                        await connection.query(
                            "SELECT RELEASE_LOCK('tpms_sites_id_generation')"
                        );
                    } catch (lockError) {
                        console.error('Site ID lock release error:', lockError);
                    }
                }

                connection.release();
            }
        }
    }
);


// UPDATE EXISTING PLANTING SITE
// Only Admin and Coordinator can edit sites.
app.put(
    '/api/sites/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const {
            site_name,
            municipality,
            site_type,
            area_hectares,
            latitude,
            longitude,
            status
        } = req.body;

        const siteId = req.params.id;

        if (
            typeof site_name !== 'string' ||
            !site_name.trim() ||
            area_hectares === '' ||
            area_hectares == null ||
            typeof status !== 'string' ||
            !status.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: 'Site name, area, and status are required.'
            });
        }

        const area = Number(area_hectares);

        if (!Number.isFinite(area) || area < 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid area.'
            });
        }

        if (
            latitude != null && latitude !== '' &&
            (!Number.isFinite(Number(latitude)) ||
             Number(latitude) < -90 || Number(latitude) > 90)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid latitude.'
            });
        }

        if (
            longitude != null && longitude !== '' &&
            (!Number.isFinite(Number(longitude)) ||
             Number(longitude) < -180 || Number(longitude) > 180)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid longitude.'
            });
        }

        try {
            const [result] = await db.query(
                `UPDATE sites
                 SET site_name = ?,
                     municipality = ?,
                     site_type = ?,
                     area_hectares = ?,
                     latitude = ?,
                     longitude = ?,
                     status = ?
                 WHERE site_id = ?`,
                [
                    site_name.trim(),
                    municipality || null,
                    site_type || null,
                    area,
                    latitude === '' || latitude == null
                        ? null : Number(latitude),
                    longitude === '' || longitude == null
                        ? null : Number(longitude),
                    status.trim(),
                    siteId
                ]
            );

            if (result.affectedRows === 0) {
                const [existing] = await db.query(
                    'SELECT site_id FROM sites WHERE site_id = ?',
                    [siteId]
                );

                if (existing.length === 0) {
                    return res.status(404).json({
                        success: false,
                        message: 'Planting site not found.'
                    });
                }
            }

            res.json({
                success: true,
                message: 'Planting site successfully updated.'
            });

        } catch (error) {
            console.error('Update site error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to update planting site.'
            });
        }
    }
);


// DELETE PLANTING SITE
// Only Admin and Coordinator can delete sites.

app.delete(
    '/api/sites/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {
        try {
            const [result] = await db.query(
                'DELETE FROM sites WHERE site_id = ?',
                [req.params.id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Planting site not found.'
                });
            }

            res.json({
                success: true,
                message: 'Planting site and all associated records successfully deleted.'
            });

        } catch (error) {
            console.error('Delete site error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to delete planting site.',
                error: error.message
            });
        }
    }
);



// ==========================================
// SEEDLING BATCHES API
// ==========================================

// CREATE NEW SEEDLING BATCH
// Only Admin and Coordinator can add batches.
app.post(
    '/api/batches',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const {
            species_id,
            source_nursery,
            date_received,
            quantity_total
        } = req.body;

        // Validate required fields.
        const quantity = Number(quantity_total);

        if (
            !species_id ||
            typeof source_nursery !== 'string' ||
            !source_nursery.trim() ||
            !Number.isInteger(quantity) ||
            quantity <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a species, nursery, and valid quantity.'
            });
        }

        let connection;
        let lockAcquired = false;

        try {
            connection = await db.getConnection();

            // Prevent two users from generating the same batch ID.
            const [lockRows] = await connection.query(
                "SELECT GET_LOCK('tpms_batches_id_generation', 10) AS acquired"
            );

            if (Number(lockRows[0].acquired) !== 1) {
                return res.status(503).json({
                    success: false,
                    message: 'Batch ID generation is busy. Please try again.'
                });
            }

            lockAcquired = true;

            // Check that the selected species exists.
            const [species] = await connection.query(
                'SELECT species_id FROM species WHERE species_id = ?',
                [species_id]
            );

            if (species.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Selected species does not exist.'
                });
            }

            // Find the highest existing batch number.
            const [existingBatches] = await connection.query(
                `SELECT batch_id FROM batches
                 WHERE batch_id REGEXP '^BAT-[0-9]+$'`
            );

            let highestNumber = 0;

            for (const row of existingBatches) {
                const match = row.batch_id.match(/^BAT-(\d+)$/);

                if (match) {
                    highestNumber = Math.max(
                        highestNumber,
                        Number(match[1])
                    );
                }
            }

            const batchId =
                `BAT-${String(highestNumber + 1).padStart(3, '0')}`;

            // Save the new batch to MySQL.
            await connection.query(
                `INSERT INTO batches
                (
                    batch_id,
                    species_id,
                    source_nursery,
                    date_received,
                    quantity_total,
                    quantity_available,
                    received_by
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    batchId,
                    species_id,
                    source_nursery.trim(),
                    date_received || null,
                    quantity,
                    quantity,
                    req.user.user_id
                ]
            );

            res.status(201).json({
                success: true,
                message: 'Seedling batch successfully saved!',
                batch: {
                    batch_id: batchId,
                    species_id,
                    source_nursery: source_nursery.trim(),
                    date_received: date_received || null,
                    quantity_total: quantity,
                    quantity_available: quantity,
                    received_by: req.user.user_id
                }
            });

        } catch (error) {
            console.error('Create batch error:', error);

            res.status(500).json({
                success: false,
                message: error.code === 'ER_DUP_ENTRY'
                    ? 'Batch ID already exists. Please try again.'
                    : 'Failed to save seedling batch.'
            });

        } finally {
            if (connection) {
                if (lockAcquired) {
                    try {
                        await connection.query(
                            "SELECT RELEASE_LOCK('tpms_batches_id_generation')"
                        );
                    } catch (lockError) {
                        console.error('Batch ID lock release error:', lockError);
                    }
                }

                connection.release();
            }
        }
    }
);

app.put(
    '/api/batches/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const batchId = req.params.id;

        const {
            species_id,
            source_nursery,
            date_received,
            quantity_total
        } = req.body;

        const quantity = Number(quantity_total);

        if (
            !species_id ||
            typeof source_nursery !== 'string' ||
            !source_nursery.trim() ||
            !Number.isInteger(quantity) ||
            quantity <= 0 ||
            (date_received != null &&
                (typeof date_received !== 'string' ||
                 !/^\d{4}-\d{2}-\d{2}$/.test(date_received)))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid batch information.'
            });
        }

        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Find and lock the existing batch.
            const [batches] = await connection.query(
                `SELECT batch_id, quantity_total, quantity_available
                 FROM batches
                 WHERE batch_id = ?
                 FOR UPDATE`,
                [batchId]
            );

            if (batches.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: 'Batch not found.'
                });
            }

            const batch = batches[0];

            // Calculate how many seedlings have already been planted.
            const plantedQuantity =
                Number(batch.quantity_total) -
                Number(batch.quantity_available);

            // Do not allow total stock below the planted quantity.
            if (quantity < plantedQuantity) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message:
                        `Total quantity cannot be lower than ${plantedQuantity}. Seedlings have already been planted.`
                });
            }

            // Verify the selected species exists.
            const [species] = await connection.query(
                'SELECT species_id FROM species WHERE species_id = ?',
                [species_id]
            );

            if (species.length === 0) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message: 'Selected species does not exist.'
                });
            }

            // Update the existing batch.
            const newAvailable = quantity - plantedQuantity;

            await connection.query(
                `UPDATE batches
                 SET species_id = ?,
                     source_nursery = ?,
                     date_received = ?,
                     quantity_total = ?,
                     quantity_available = ?
                 WHERE batch_id = ?`,
                [
                    species_id,
                    source_nursery.trim(),
                    date_received || null,
                    quantity,
                    newAvailable,
                    batchId
                ]
            );

            await connection.commit();

            res.json({
                success: true,
                message: 'Seedling batch successfully updated!',
                batch: {
                    batch_id: batchId,
                    species_id,
                    source_nursery: source_nursery.trim(),
                    date_received: date_received || null,
                    quantity_total: quantity,
                    quantity_available: newAvailable
                }
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error('Update batch error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to update seedling batch.'
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);



app.delete(
    '/api/batches/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const batchId = req.params.id;
        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            const [result] = await connection.query(
                'DELETE FROM batches WHERE batch_id = ?',
                [batchId]
            );

            if (result.affectedRows === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: 'Seedling batch not found.'
                });
            }

            await connection.commit();

            return res.json({
                success: true,
                message: 'Seedling batch and associated planting records successfully deleted.'
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error('Delete batch error:', error);

            return res.status(500).json({
                success: false,
                message: 'Failed to delete seedling batch.'
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

app.delete(
    '/api/plantings/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        try {
            const [result] = await db.query(
                'DELETE FROM plantings_db WHERE ID = ?',
                [req.params.id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Planting record not found.'
                });
            }

            res.json({
                success: true,
                message: 'Planting record and associated monitoring records successfully deleted.'
            });

        } catch (error) {
            console.error('Delete planting error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to delete planting record.'
            });
        }
    }
);



// ==========================================
// PLANTINGS API
// ==========================================

// CREATE NEW PLANTING

app.post(
    '/api/plantings',
    requireAuth,
    requireRole('admin', 'volunteer', 'coordinator'),
    async (req, res) => {
        const {
            batch_id,
            site_id,
            quantity,
            planting_date,
            notes,
            request_id
        } = req.body;

        const plantedQuantity = Number(quantity);
        const requestId = request_id == null || request_id === ''
            ? null
            : Number(request_id);

        if (
            typeof site_id !== 'string' ||
            !site_id.trim() ||
            !Number.isInteger(plantedQuantity) ||
            plantedQuantity <= 0 ||
            typeof planting_date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(planting_date) ||
            isNaN(Date.parse(planting_date + 'T00:00:00Z'))
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid site, quantity, and planting date.'
            });
        }

        if (
            requestId !== null &&
            (!Number.isInteger(requestId) || requestId <= 0)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid planting request ID.'
            });
        }

        if (
            requestId === null &&
            (typeof batch_id !== 'string' || !batch_id.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please select a seedling batch.'
            });
        }

        if (
            notes != null &&
            (typeof notes !== 'string' || notes.length > 255)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Notes must not exceed 255 characters.'
            });
        }

        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            let batch;
            let requestAllocations = [];

            // APPROVED REQUEST PLANTING
            if (requestId !== null) {
                const [requests] = await connection.query(
                    `SELECT *
                     FROM planting_requests
                     WHERE request_id = ?
                     FOR UPDATE`,
                    [requestId]
                );

                if (requests.length === 0) {
                    await connection.rollback();

                    return res.status(404).json({
                        success: false,
                        message: 'Planting request not found.'
                    });
                }

                const request = requests[0];

                if (
                    Number(request.user_id) !== Number(req.user.user_id) &&
                    req.user.role !== 'admin'
                ) {
                    await connection.rollback();

                    return res.status(403).json({
                        success: false,
                        message: 'You cannot complete another user’s planting request.'
                    });
                }

                if (request.status !== 'planting_ongoing') {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'This request is not currently ready for planting.'
                    });
                }

                if (
                    plantedQuantity !== Number(request.seedling_quantity)
                ) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'The planting quantity must match the approved request quantity.'
                    });
                }

                const [existing] = await connection.query(
                    `SELECT ID
                     FROM plantings_db
                     WHERE request_id = ?`,
                    [requestId]
                );

                if (existing.length > 0) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'A planting record already exists for this request.'
                    });
                }

                const [allocations] = await connection.query(
                    `SELECT
                        prb.batch_id,
                        prb.quantity_deducted,
                        b.species_id
                     FROM planting_request_batches prb
                     INNER JOIN batches b
                        ON b.batch_id = prb.batch_id
                     WHERE prb.request_id = ?
                     ORDER BY prb.batch_id`,
                    [requestId]
                );

                if (allocations.length === 0) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'No seedling batch allocations were found for this request.'
                    });
                }

                const allocatedQuantity = allocations.reduce(
                    (total, item) =>
                        total + Number(item.quantity_deducted),
                    0
                );

                if (allocatedQuantity !== plantedQuantity) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'The recorded batch allocations do not match the approved quantity.'
                    });
                }

                for (const item of allocations) {
                    if (item.species_id !== request.species_id) {
                        await connection.rollback();

                        return res.status(400).json({
                            success: false,
                            message: 'A batch does not match the requested seedling species.'
                        });
                    }
                }

                requestAllocations = allocations;
                batch = requestAllocations[0];

                // Verify the planting site matches the request.
                if (request.site_id !== site_id.trim()) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'The selected site does not match the approved request.'
                    });
                }

            } else {
                // DIRECT PLANTING
                const [batches] = await connection.query(
                    `SELECT
                        b.batch_id,
                        b.species_id,
                        b.quantity_available,
                        s.common_name
                     FROM batches b
                     INNER JOIN species s
                        ON s.species_id = b.species_id
                     WHERE b.batch_id = ?
                     FOR UPDATE`,
                    [batch_id.trim()]
                );

                if (batches.length === 0) {
                    await connection.rollback();

                    return res.status(404).json({
                        success: false,
                        message: 'Selected seedling batch was not found.'
                    });
                }

                batch = batches[0];

                if (Number(batch.quantity_available) < plantedQuantity) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: `Not enough seedlings. Available stock: ${batch.quantity_available}.`
                    });
                }
            }

            // Verify planting site.
            const [sites] = await connection.query(
                `SELECT site_id, site_name
                 FROM sites
                 WHERE site_id = ?`,
                [site_id.trim()]
            );

            if (sites.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: 'Selected planting site was not found.'
                });
            }

            const site = sites[0];

            // Get the species name.
            let speciesName;

            if (requestId !== null) {
                const [species] = await connection.query(
                    `SELECT common_name
                     FROM species
                     WHERE species_id = ?`,
                    [requestAllocations[0].species_id]
                );

                if (species.length === 0) {
                    await connection.rollback();

                    return res.status(404).json({
                        success: false,
                        message: 'Requested seedling species was not found.'
                    });
                }

                speciesName = species[0].common_name;
            } else {
                speciesName = batch.common_name;
            }

            // Save planting record.
            const [result] = await connection.query(
                `INSERT INTO plantings_db
                (
                    batch_id,
                    site_id,
                    Date,
                    Species,
                    Site,
                    Planted,
                    Alive,
                    plantedBy,
                    planted_by_user_id,
                    notes,
                    request_id
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    requestId !== null ? null : batch.batch_id,
                    site.site_id,
                    planting_date,
                    speciesName,
                    site.site_name,
                    plantedQuantity,
                    plantedQuantity,
                    req.user.full_name,
                    req.user.user_id,
                    notes ? notes.trim() : null,
                    requestId
                ]
            );

            // Deduct stock only for direct plantings.
            // Approved requests already deducted stock during approval.
            if (requestId === null) {
                const [stockUpdate] = await connection.query(
                    `UPDATE batches
                     SET quantity_available = quantity_available - ?
                     WHERE batch_id = ?
                       AND quantity_available >= ?`,
                    [
                        plantedQuantity,
                        batch.batch_id,
                        plantedQuantity
                    ]
                );

                if (stockUpdate.affectedRows !== 1) {
                    throw new Error('Unable to update seedling stock.');
                }
            }

            // Move approved request to awaiting verification.
          if (requestId !== null) {
    await connection.query(
        `UPDATE planting_requests
         SET status = 'awaiting_verification',
             finished_at = NOW()
         WHERE request_id = ?
           AND status = 'planting_ongoing'`,
        [requestId]
    );
}

            await connection.commit();

            res.status(201).json({
                success: true,
                message: requestId !== null
                    ? 'Planting completed and sent for admin verification.'
                    : 'Planting record successfully saved!',
                planting: {
                    planting_id: result.insertId,
                    batch_id: requestId !== null ? null : batch.batch_id,
                    site_id: site.site_id,
                    planting_date,
                    species_name: speciesName,
                    site_name: site.site_name,
                    quantity: plantedQuantity,
                    trees_alive: plantedQuantity,
                    plantedBy: req.user.full_name,
                    planted_by: req.user.user_id,
                    request_id: requestId,
                    notes: notes ? notes.trim() : null
                }
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error('Create planting error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to save planting record.'
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

// UPDATE AN EXISTING PLANTING RECORD
app.put(
    '/api/plantings/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const plantingId = Number(req.params.id);
        const { site_id, quantity, planting_date, notes } = req.body;
        const newQuantity = Number(quantity);

        if (
            !Number.isInteger(plantingId) ||
            plantingId <= 0 ||
            !site_id ||
            !Number.isInteger(newQuantity) ||
            newQuantity <= 0 ||
            typeof planting_date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(planting_date)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid planting information.'
            });
        }

        if (notes != null && (typeof notes !== 'string' || notes.length > 255)) {
            return res.status(400).json({
                success: false,
                message: 'Notes must not exceed 255 characters.'
            });
        }

        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Find and lock the existing planting.
            const [rows] = await connection.query(
                'SELECT * FROM plantings_db WHERE ID = ? FOR UPDATE',
                [plantingId]
            );

            if (rows.length === 0) {
                await connection.rollback();
                return res.status(404).json({
                    success: false,
                    message: 'Planting record not found.'
                });
            }

            const planting = rows[0];
            const oldQuantity = Number(planting.Planted);
            const difference = newQuantity - oldQuantity;

            // Check the new site.
            const [sites] = await connection.query(
                'SELECT site_id, site_name FROM sites WHERE site_id = ?',
                [site_id]
            );

            if (sites.length === 0) {
                await connection.rollback();
                return res.status(404).json({
                    success: false,
                    message: 'Selected site was not found.'
                });
            }

            // Do not allow planted quantity below the latest alive count.
            const [logs] = await connection.query(
                `SELECT trees_alive
                 FROM monitoring
                 WHERE planting_id = ?
                 ORDER BY monitor_date DESC, created_at DESC
                 LIMIT 1`,
                [plantingId]
            );

            if (logs.length > 0 && newQuantity < Number(logs[0].trees_alive)) {
                await connection.rollback();
                return res.status(400).json({
                    success: false,
                    message: 'Planted quantity cannot be lower than the latest trees alive count.'
                });
            }

            // Lock the batch and adjust its available stock.
            if (difference !== 0) {
                const [stock] = await connection.query(
                    `UPDATE batches
                     SET quantity_available = quantity_available - ?
                     WHERE batch_id = ?
                       AND quantity_available >= ?`,
                    [
                        difference,
                        planting.batch_id,
                        Math.max(difference, 0)
                    ]
                );

                if (difference > 0 && stock.affectedRows !== 1) {
                    throw new Error('Not enough seedlings available in this batch.');
                }
            }

            // Update the planting record.
            await connection.query(
                `UPDATE plantings_db
                 SET site_id = ?,
                     Site = ?,
                     Date = ?,
                     Planted = ?,
                     notes = ?
                 WHERE ID = ?`,
                [
                    site_id,
                    sites[0].site_name,
                    planting_date,
                    newQuantity,
                    notes ? notes.trim() : null,
                    plantingId
                ]
            );

            await connection.commit();

            res.json({
                success: true,
                message: 'Planting record successfully updated!'
            });

        } catch (error) {
            if (connection) await connection.rollback();

            console.error('Update planting error:', error);

            res.status(500).json({
                success: false,
                message: error.message || 'Failed to update planting record.'
            });

        } finally {
            if (connection) connection.release();
        }
    }
);


// ==========================================
// MONITORING API
// ==========================================

// CREATE NEW MONITORING RECORD
app.post(
    '/api/monitoring',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        const {
            planting_id,
            monitor_date,
            trees_alive,
            avg_height_cm,
            health_status,
            remarks
        } = req.body;

        const alive = Number(trees_alive);
        const height = Number(avg_height_cm);

        // Validate required fields.
        if (
            typeof planting_id !== 'string' ||
            !planting_id.trim() ||
            typeof monitor_date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(monitor_date) ||
            isNaN(Date.parse(monitor_date + 'T00:00:00Z')) ||
            !Number.isInteger(alive) ||
            alive < 0 ||
            !Number.isFinite(height) ||
            height < 0 ||
            !['Excellent', 'Good', 'Fair', 'Poor'].includes(health_status)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid monitoring information.'
            });
        }

        if (
            remarks != null &&
            (typeof remarks !== 'string' || remarks.length > 5000)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Remarks are too long.'
            });
        }

        let connection;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Find and lock the planting record.
            const [plantings] = await connection.query(
                `SELECT ID, Date, Planted
                 FROM plantings_db
                 WHERE ID = ?
                 FOR UPDATE`,
                [planting_id.trim()]
            );

            if (plantings.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: 'Planting record not found.'
                });
            }

            const planting = plantings[0];

            // Trees alive cannot exceed trees planted.
            if (alive > Number(planting.Planted)) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message: `Trees alive cannot exceed the ${planting.Planted} trees planted.`
                });
            }

            // Monitoring date cannot be before planting date.
            const plantingDate = new Date(planting.Date)
                .toISOString()
                .slice(0, 10);

            if (monitor_date < plantingDate) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message: 'Monitoring date cannot be before the planting date.'
                });
            }

            // Generate a unique monitoring ID.
            const [lastRecords] = await connection.query(
                `SELECT monitoring_id
                 FROM monitoring
                 WHERE monitoring_id REGEXP '^MON-[0-9]+$'
                 ORDER BY CAST(SUBSTRING(monitoring_id, 5) AS UNSIGNED) DESC
                 LIMIT 1
                 FOR UPDATE`
            );

            const lastNumber = lastRecords.length
                ? parseInt(lastRecords[0].monitoring_id.substring(4), 10)
                : 0;

            const monitoringId = 'MON-' +
                String(lastNumber + 1).padStart(3, '0');

            // Save monitoring record.
            await connection.query(
                `INSERT INTO monitoring
                (
                    monitoring_id,
                    planting_id,
                    monitored_by,
                    monitor_date,
                    trees_alive,
                    avg_height_cm,
                    health_status,
                    remarks
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    monitoringId,
                    planting_id.trim(),
                    req.user.user_id,
                    monitor_date,
                    alive,
                    height,
                    health_status,
                    remarks ? remarks.trim() : null
                ]
            );

            await connection.commit();

            res.status(201).json({
                success: true,
                message: 'Monitoring record successfully saved!',
                monitoring: {
                    monitoring_id: monitoringId,
                    planting_id: planting_id.trim(),
                    monitored_by: req.user.user_id,
                    monitor_date,
                    trees_alive: alive,
                    avg_height_cm: height,
                    health_status,
                    remarks: remarks ? remarks.trim() : null
                }
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error('Create monitoring error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to save monitoring record.'
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);


app.delete(
    '/api/monitoring/:id',
    requireAuth,
    requireRole('admin', 'coordinator'),
    async (req, res) => {

        try {
            const [result] = await db.query(
                'DELETE FROM monitoring WHERE monitoring_id = ?',
                [req.params.id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: 'Monitoring record not found.'
                });
            }

            res.json({
                success: true,
                message: 'Monitoring record successfully deleted.'
            });

        } catch (error) {
            console.error('Delete monitoring error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to delete monitoring record.'
            });
        }
    }
);


// ==========================================
// PLANTING APPOINTMENT REQUEST API
// ==========================================

// Allowed request statuses
const plantingRequestStatuses = [
    'pending',
    'approved',
    'rejected',
    'in_warehouse',
    'shipping',
    'arrived_at_site',
    'planting_ongoing',
    'awaiting_verification',
    'completed'
];


// 1. SUBMIT A PLANTING REQUEST
// All logged-in users can submit requests.


app.post('/api/planting-requests', requireAuth, async (req, res) => {
    let connection;

    try {
        const {
            site_id,
            species_id,
            requested_date,
            requested_time,
            seedling_quantity,
            message
        } = req.body;

        const quantity = Number(seedling_quantity);

        if (
            typeof site_id !== 'string' ||
            !site_id.trim() ||
            typeof species_id !== 'string' ||
            !species_id.trim() ||
            typeof requested_date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(requested_date) ||
            isNaN(Date.parse(requested_date + 'T00:00:00Z')) ||
            typeof requested_time !== 'string' ||
            !requested_time.trim() ||
            !Number.isInteger(quantity) ||
            quantity <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid planting request information.'
            });
        }

        if (
            message != null &&
            (typeof message !== 'string' || message.length > 5000)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Message must not exceed 5000 characters.'
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        // Check that the selected site exists.
        const [sites] = await connection.query(
            'SELECT site_id FROM sites WHERE site_id = ?',
            [site_id.trim()]
        );

        if (sites.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: 'Selected planting site was not found.'
            });
        }

        // Get the actual seedling name from the database.
        const [species] = await connection.query(
            'SELECT species_id, common_name FROM species WHERE species_id = ?',
            [species_id.trim()]
        );

        if (species.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: 'Selected seedling species was not found.'
            });
        }

        // Lock all batches belonging to this species.
        const [batches] = await connection.query(
            `SELECT batch_id, quantity_available
             FROM batches
             WHERE species_id = ?
             FOR UPDATE`,
            [species_id.trim()]
        );

        // Combine stock from all batches.
        const availableStock = batches.reduce(
            (total, batch) =>
                total + Number(batch.quantity_available || 0),
            0
        );

        if (quantity > availableStock) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: 'Not enough seedlings available. Only ' +
                    availableStock + ' are currently available.'
            });
        }

        // Save the request without deducting inventory.
        const [result] = await connection.query(
            `INSERT INTO planting_requests
            (
                user_id,
                site_id,
                species_id,
                seedling_name,
                requested_date,
                requested_time,
                seedling_quantity,
                message,
                status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
            [
                req.user.user_id,
                site_id.trim(),
                species[0].species_id,
                species[0].common_name,
                requested_date,
                requested_time.trim(),
                quantity,
                message ? message.trim() : null
            ]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Planting appointment request submitted successfully.',
            request_id: result.insertId,
            seedling_name: species[0].common_name,
            available_stock: availableStock
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        console.error('Submit planting request error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to submit planting request.'
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});



// 2. VIEW MY PLANTING REQUESTS
// Users can only view their own requests.

app.get('/api/planting-requests/my', requireAuth, async (req, res) => {
    try {
        const [requests] = await db.query(
            `SELECT
                pr.*,
                s.site_name
             FROM planting_requests pr
             LEFT JOIN sites s
                ON s.site_id = pr.site_id
             WHERE pr.user_id = ?
             ORDER BY pr.created_at DESC`,
            [req.user.user_id]
        );

        res.json({
            success: true,
            requests
        });

    } catch (error) {
        console.error('Get my planting requests error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to retrieve your planting requests.'
        });
    }
});

// Get the logged-in user's planting history.
app.get('/api/planting-requests/history', requireAuth, async (req, res) => {
    try {
        const [history] = await db.query(
            `SELECT
                pr.request_id,
                COALESCE(sp.common_name, pr.seedling_name, pr.species_id) AS species_name,
                s.site_name,
                pr.seedling_quantity,
                pr.started_at,
                pr.finished_at,
                pr.status
             FROM planting_requests pr
             LEFT JOIN sites s
                ON s.site_id = pr.site_id
             LEFT JOIN species sp
                ON sp.species_id = pr.species_id
             WHERE pr.user_id = ?
               AND pr.started_at IS NOT NULL
             ORDER BY pr.started_at DESC`,
            [req.user.user_id]
        );

        res.json({
            success: true,
            history
        });

    } catch (error) {
        console.error('Planting history error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to load your planting history.'
        });
    }
});

// 3. ADMIN VIEW ALL PLANTING REQUESTS
// Only administrators can view all requests.

app.get(
    '/api/admin/planting-requests',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
        try {
            const [requests] = await db.query(
                `SELECT
                    pr.*,
                    s.site_name,
                    u.full_name,
                    u.username,
                    u.email
                 FROM planting_requests pr
                 LEFT JOIN sites s
                    ON s.site_id = pr.site_id
                 LEFT JOIN users u
                    ON u.user_id = pr.user_id
                 ORDER BY pr.created_at DESC`
            );

            res.json({
                success: true,
                requests
            });

        } catch (error) {
            console.error('Admin get planting requests error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to retrieve planting requests.'
            });
        }
    }
);


// 4. ADMIN APPROVE, REJECT, OR UPDATE REQUEST STATUS
// Only administrators can change request statuses.


// Start planting an approved request.
app.patch(
    '/api/planting-requests/:id/start',
    requireAuth,
    async (req, res) => {
        const connection = await db.getConnection();

        try {
            const requestId = Number(req.params.id);

            const [rows] = await connection.query(
                `SELECT *
                 FROM planting_requests
                 WHERE request_id = ? AND user_id = ?
                 FOR UPDATE`,
                [requestId, req.user.user_id]
            );
app.patch
            if (!rows.length) {
                return res.status(404).json({
                    success: false,
                    message: 'Planting request not found.'
                });
            }

            const request = rows[0];

            if (request.status !== 'arrived_at_site') {
                return res.status(400).json({
                    success: false,
                    message: 'Your seedlings must arrive at the site before planting.'
                });
            }

            await connection.query(
                `UPDATE planting_requests
                 SET status = 'planting_ongoing',
                     started_at = NOW()
                 WHERE request_id = ?`,
                [requestId]
            );

            res.json({
                success: true,
                message: 'Planting started successfully!'
            });

        } catch (error) {
            console.error('Start planting error:', error);

            res.status(500).json({
                success: false,
                message: 'Unable to start planting.'
            });

        } finally {
            connection.release();
        }
    }
);
app.patch(
    '/api/admin/planting-requests/:id/status',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
        let connection;

        try {
            const requestId = Number(req.params.id);
            const { status, admin_notes } = req.body;

            if (
                !Number.isInteger(requestId) ||
                requestId <= 0 ||
                !plantingRequestStatuses.includes(status)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid request ID or status.'
                });
            }

            if (
                admin_notes != null &&
                (typeof admin_notes !== 'string' ||
                 admin_notes.length > 5000)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Admin notes must not exceed 5000 characters.'
                });
            }

            connection = await db.getConnection();
            await connection.beginTransaction();

            // Lock the request.
            const [requests] = await connection.query(
                `SELECT *
                 FROM planting_requests
                 WHERE request_id = ?
                 FOR UPDATE`,
                [requestId]
            );

            if (requests.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: 'Planting request not found.'
                });
            }

            const request = requests[0];

            // Approval and rejection are only allowed once.
            if (
                status === 'approved' ||
                status === 'rejected'
            ) {
                if (request.status !== 'pending') {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'This request has already been reviewed.'
                    });
                }
            }

            if (
                request.status === 'rejected' ||
                request.status === 'completed'
            ) {
                await connection.rollback();

                return res.status(400).json({
                    success: false,
                    message: 'This request can no longer be updated.'
                });
            }

            // Deduct stock only when approving.
            if (status === 'approved') {
                if (!request.species_id) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'This request has no selected seedling species.'
                    });
                }

                const quantity = Number(request.seedling_quantity);

                if (!Number.isInteger(quantity) || quantity <= 0) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message: 'Invalid seedling quantity.'
                    });
                }

                // Lock batches belonging to the requested species.
                const [batches] = await connection.query(
                    `SELECT batch_id, quantity_available
                     FROM batches
                     WHERE species_id = ?
                     ORDER BY batch_id
                     FOR UPDATE`,
                    [request.species_id]
                );

                const availableStock = batches.reduce(
                    (total, batch) =>
                        total + Number(batch.quantity_available || 0),
                    0
                );

                if (availableStock < quantity) {
                    await connection.rollback();

                    return res.status(400).json({
                        success: false,
                        message:
                            'Not enough seedlings available. Only ' +
                            availableStock +
                            ' are currently available.'
                    });
                }

                let remaining = quantity;

                for (const batch of batches) {
                    if (remaining <= 0) break;

                    const batchStock = Number(
                        batch.quantity_available || 0
                    );

                    if (batchStock <= 0) continue;

                    const deduction = Math.min(
                        batchStock,
                        remaining
                    );

                    // Deduct stock.
                    const [stockUpdate] = await connection.query(
                        `UPDATE batches
                         SET quantity_available = quantity_available - ?
                         WHERE batch_id = ?
                           AND quantity_available >= ?`,
                        [
                            deduction,
                            batch.batch_id,
                            deduction
                        ]
                    );

                    if (stockUpdate.affectedRows !== 1) {
                        throw new Error(
                            'Failed to deduct seedling stock.'
                        );
                    }

                    // Remember which batch supplied the seedlings.
                    await connection.query(
                        `INSERT INTO planting_request_batches
                        (
                            request_id,
                            batch_id,
                            quantity_deducted
                        )
                        VALUES (?, ?, ?)`,
                        [
                            requestId,
                            batch.batch_id,
                            deduction
                        ]
                    );

                    remaining -= deduction;
                }

                if (remaining > 0) {
                    throw new Error(
                        'Could not deduct the complete requested quantity.'
                    );
                }
            }

            // Update request status.
            await connection.query(
                `UPDATE planting_requests
                 SET
                    status = ?,
                    admin_notes = COALESCE(?, admin_notes),
                    reviewed_by = CASE
                        WHEN ? IN ('approved', 'rejected')
                        THEN ?
                        ELSE reviewed_by
                    END
                 WHERE request_id = ?`,
                [
                    status,
                    admin_notes != null ? admin_notes.trim() : null,
                    status,
                    req.user.user_id,
                    requestId
                ]
            );

            await connection.commit();

            res.json({
                success: true,
                message:
                    status === 'approved'
                        ? 'Request approved and seedlings deducted from stock.'
                        : `Planting request status updated to ${status}.`
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error(
                'Update planting request status error:',
                error
            );

            res.status(500).json({
                success: false,
                message: 'Failed to update planting request.'
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);



// 5. USER MARKS PLANTING AS FINISHED
// Users can only finish their own ongoing planting request.
// The administrator must verify it before it becomes completed.

app.patch(
    '/api/planting-requests/:id/finish',
    requireAuth,
    async (req, res) => {
        try {
            const requestId = Number(req.params.id);

            if (!Number.isInteger(requestId) || requestId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid planting request ID.'
                });
            }

                const [result] = await db.query(
        `UPDATE planting_requests
        SET status = 'awaiting_verification',
            finished_at = NOW()
        WHERE request_id = ?
        AND user_id = ?
        AND status = 'planting_ongoing'`,
        [
            requestId,
            req.user.user_id
    ]
);

            if (result.affectedRows === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Request not found or planting is not currently ongoing.'
                });
            }

            res.json({
                success: true,
                message: 'Planting marked as finished. Waiting for administrator verification.'
            });

        } catch (error) {
            console.error('Finish planting request error:', error);

            res.status(500).json({
                success: false,
                message: 'Failed to finish planting request.'
            });
        }
    }
);

// Start server
app.listen(PORT, () => {
    console.log(`TPMS server running at http://localhost:${PORT}`);
});
