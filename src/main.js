import { Actor, log } from 'apify';
import { AutotouchClient } from './client.js';
import { processRecords, VALID_MODES, VALID_RECORD_TYPES } from './processor.js';

const DATASET_PAGE_SIZE = 500;

async function loadItemsFromDataset(datasetId, maxItems) {
  const dataset = await Actor.openDataset(datasetId);
  const items = [];
  let offset = 0;

  while (true) {
    const remaining = Number.isInteger(maxItems) && maxItems > 0 ? maxItems - items.length : DATASET_PAGE_SIZE;
    if (remaining <= 0) break;

    const limit = Math.min(DATASET_PAGE_SIZE, remaining);
    const page = await dataset.getData({ offset, limit });
    const batch = Array.isArray(page && page.items) ? page.items : [];
    items.push(...batch);

    if (batch.length < limit) break;
    offset += batch.length;
  }

  return items;
}

await Actor.main(async () => {
  const input = (await Actor.getInput()) ?? {};

  const {
    apiKey,
    recordType = 'leads',
    mode = 'upsert',
    datasetId,
    records,
    fieldMapping = {},
    maxItems,
    dryRun = false,
  } = input;

  if (!VALID_RECORD_TYPES.has(recordType)) {
    await Actor.fail(`Invalid recordType "${recordType}". Expected "leads" or "companies".`);
    return;
  }
  if (!VALID_MODES.has(mode)) {
    await Actor.fail(`Invalid mode "${mode}". Expected "upsert" or "create_only".`);
    return;
  }
  if (maxItems !== undefined && maxItems !== null && (!Number.isInteger(maxItems) || maxItems < 1)) {
    await Actor.fail('maxItems must be a positive integer when provided.');
    return;
  }

  const trimmedApiKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!dryRun && !trimmedApiKey) {
    await Actor.fail(
      'Missing apiKey. Provide an Autotouch Developer API Key (https://www.autotouch.ai/docs/api/quickstart) or enable dryRun: true to validate mapping without writing.',
    );
    return;
  }

  let sourceItems = [];
  if (typeof datasetId === 'string' && datasetId.trim()) {
    log.info('Reading records from Apify Dataset', { datasetId: datasetId.trim(), maxItems: maxItems ?? null });
    sourceItems = await loadItemsFromDataset(datasetId.trim(), maxItems);
  } else if (Array.isArray(records)) {
    log.info('Reading records from inline input array', { count: records.length, maxItems: maxItems ?? null });
    sourceItems = records;
  } else {
    log.warning('Neither datasetId nor records array was provided; nothing to process.');
  }

  let client = null;
  if (!dryRun) {
    client = new AutotouchClient({ apiKey: trimmedApiKey });
    try {
      await client.checkAuth();
      log.info('Authenticated with Autotouch API.');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await Actor.fail(`Autotouch API authentication failed: ${message}`);
      return;
    }
  } else {
    log.info('Running in dryRun mode — records will be mapped and validated without calling Autotouch.');
  }

  const { summary } = await processRecords({
    records: sourceItems,
    recordType,
    mode,
    dryRun: Boolean(dryRun),
    fieldMapping,
    maxItems,
    client,
    onResult: async (result) => {
      await Actor.pushData(result);
    },
  });

  await Actor.setValue('SUMMARY', summary);
  log.info('Autotouch sync complete', summary);
});
