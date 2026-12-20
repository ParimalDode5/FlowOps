import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import Organization from '../models/Organization.js';
import { migrateOrganizationWorkflows } from '../services/workflow.service.js';

function parseCliArgs(argv = []) {
  const dryRun = argv.includes('--dry-run');
  const orgArg = argv.find((arg) => arg.startsWith('--org='));
  const orgFilter = orgArg ? orgArg.slice('--org='.length).trim() : '';
  return { dryRun, orgFilter };
}

async function runMigration() {
  const { dryRun, orgFilter } = parseCliArgs(process.argv.slice(2));
  await connectDatabase();

  let orgQuery = {};
  if (orgFilter) {
    if (mongoose.Types.ObjectId.isValid(orgFilter)) {
      orgQuery = { _id: orgFilter };
    } else {
      orgQuery = {
        name: {
          $regex: `^${orgFilter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
          $options: 'i'
        }
      };
    }
  }

  const orgs = await Organization.find(orgQuery).select('_id name ownerId').lean();
  if (orgFilter && orgs.length === 0) {
    throw new Error(`No organization matched --org=${orgFilter}`);
  }

  let totalMigrated = 0;
  let totalProposed = 0;

  for (const org of orgs) {
    const result = await migrateOrganizationWorkflows(org._id, org.ownerId, { dryRun });
    totalMigrated += result.migratedCount;
    totalProposed += result.wouldMigrateCount;

    if (dryRun) {
      console.log(
        `[migrate:dry-run] ${org.name} (${org._id}): ${result.wouldMigrateCount} workflow(s) would be updated`
      );
      for (const ch of result.changes) {
        console.log(
          `  - ${ch.workflowType} ("${ch.name}", v${ch.version}, _id=${ch.workflowId}): fields=[${ch.fieldsToUpdate.join(', ')}]`
        );
      }
    } else {
      console.log(`[migrate] ${org.name} (${org._id}): updated ${result.migratedCount} legacy workflow(s)`);
    }
  }

  if (dryRun) {
    console.log(
      `[migrate:dry-run] Completed across ${orgs.length} organization(s); workflows requiring update: ${totalProposed}. NO DATABASE WRITES PERFORMED.`
    );
  } else {
    console.log(
      `[migrate] Completed across ${orgs.length} organization(s); total workflows updated: ${totalMigrated}`
    );
  }

  await disconnectDatabase();
}

runMigration()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] Failed:', err.message || err);
    process.exit(1);
  });
