import 'dotenv/config';

import mysql from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';

export const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    connectionLimit: 10,
});

export const db = drizzle({ client: pool });

export default db;
