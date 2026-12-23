import { Pool, types } from 'pg';
import { env } from '../config/env';

// Keep DATE columns as plain 'YYYY-MM-DD' text. By default pg turns them into
// JS Date objects at local midnight, which loses the year when the text is
// cut short and can shift the day between time zones.
types.setTypeParser(types.builtins.DATE, (value) => value);

export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('Unexpected PostgreSQL error on idle client', err);
});
