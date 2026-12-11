import 'dotenv/config';

import path from 'node:path';
import { migrate } from 'drizzle-orm/mysql2/migrator';

import { db, pool } from './connection';

/**
 * Applies the pending SQL migrations from the drizzle/ folder.
 * Safe to run repeatedly: applied migrations are tracked in the database.
 */
async function main() {
    const migrationsFolder = path.resolve(process.cwd(), 'drizzle');

    console.log(`Applying migrations from ${migrationsFolder}...`);

    await migrate(db, { migrationsFolder });

    console.log('Migrations applied');
}

main()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((error) => {
        console.error('Could not apply migrations:', error);
        process.exit(1);
    });
