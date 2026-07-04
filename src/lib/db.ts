import mongoose, { type Mongoose } from 'mongoose';
import dns from 'dns';

// Some local/corporate networks and container runtimes (WSL2, certain VPNs)
// ship a DNS resolver that fails on SRV record lookups even though normal
// A-record lookups work fine. mongodb+srv:// URIs depend on an SRV lookup
// to discover the replica set members, so this single line fixes the
// "querySrv ECONNREFUSED" error at its root for most local dev environments
// without needing to switch away from the srv:// connection string.
// Remove this if your production platform (Vercel, AWS, etc.) already has
// a reliable resolver — it's here specifically for flaky local dev DNS.
dns.setServers(['8.8.8.8', '1.1.1.1']);

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  throw new Error(
    'MONGODB_URI is not defined. Set it in your environment (.env.local in dev, ' +
      'platform secrets in production).',
  );
}

/**
 * In serverless environments (Vercel, AWS Lambda) each invocation can spin up
 * a fresh module context, but warm invocations reuse the Node.js process.
 * We cache the connection promise on the global object so concurrent requests
 * during a cold start don't open multiple connections, and warm invocations
 * reuse the existing one.
 */
interface MongooseCache {
  conn: Mongoose | null;
  promise: Promise<Mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var __mongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = global.__mongooseCache ?? { conn: null, promise: null };
global.__mongooseCache = cache;

export async function connectToDatabase(): Promise<Mongoose> {
  if (cache.conn) {
    return cache.conn;
  }

  if (!cache.promise) {
    const options = {
      bufferCommands: false,
      maxPoolSize: 10,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
      family: 4 as const,
    };

    cache.promise = mongoose.connect(MONGODB_URI as string, options);
  }

  try {
    cache.conn = await cache.promise;
  } catch (err) {
    cache.promise = null;
    throw err;
  }

  return cache.conn;
}