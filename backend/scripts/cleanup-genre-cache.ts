import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';

const { Pool } = pkg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main(): Promise<void> {
    const deleted = await prisma.$executeRaw`
        DELETE FROM "ArtistGenreCache"
        WHERE source = 'none' AND cardinality(genres) = 0
    `;
    console.log(`Deleted ${deleted} empty "none" cache row(s).`);
}

main()
    .catch((error) => {
        console.error('Genre cache cleanup failed:', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
        await pool.end();
    });
