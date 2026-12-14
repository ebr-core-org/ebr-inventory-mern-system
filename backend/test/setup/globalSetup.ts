import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

// Starts one throwaway MongoDB for the integration tests. A replica set, because the app saves
// with transactions (mongoose.connection.transaction), which a single standalone server can't do.
// Tests read its address with inject('mongoUri').
export default async function setup(project: TestProject) {
  const replSet = await MongoMemoryReplSet.create({
    // Bound to this machine only (127.0.0.1 is also the library's default for a replica set).
    replSet: { count: 1, storageEngine: 'wiredTiger', ip: '127.0.0.1' },
  });
  project.provide('mongoUri', replSet.getUri());

  return async () => {
    await replSet.stop();
  };
}
