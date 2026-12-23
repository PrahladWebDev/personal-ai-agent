// config/env.ts insists on these; unit tests never connect to anything.
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://unused';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unused';
