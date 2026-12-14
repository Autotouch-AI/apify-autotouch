import {
  mapRecord,
  pickCompanyUpdatePayload,
  summarizeInput,
  validateMappedRecord,
} from './mapper.js';
import { LEAD_CONTACT_CHANNEL_FIELDS, omitFields } from './client.js';

export const VALID_RECORD_TYPES = new Set(['leads', 'companies']);
export const VALID_MODES = new Set(['upsert', 'create_only']);

function extractRecordId(response) {
  if (!response || typeof response !== 'object') return null;
  return response.id || response._id || null;
}

export async function processRecords({
  records = [],
  recordType = 'leads',
  mode = 'upsert',
  dryRun = false,
  fieldMapping = {},
  maxItems,
  client = null,
  onResult = null,
} = {}) {
  if (!VALID_RECORD_TYPES.has(recordType)) {
    throw new Error(`Invalid recordType "${recordType}". Expected "leads" or "companies".`);
  }
  if (!VALID_MODES.has(mode)) {
    throw new Error(`Invalid mode "${mode}". Expected "upsert" or "create_only".`);
  }
  if (!dryRun && !client) {
    throw new Error('AutotouchClient is required when dryRun is false.');
  }

  const limit = Number.isInteger(maxItems) && maxItems > 0 ? maxItems : records.length;
  const slice = records.slice(0, limit);

  const summary = {
    recordType,
    mode,
    dryRun: Boolean(dryRun),
    processed: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    errors: 0,
  };

  const results = [];

  for (let index = 0; index < slice.length; index += 1) {
    const raw = slice[index];
    summary.processed += 1;

    const mapped = mapRecord(recordType, raw, fieldMapping);
    const inputSummary = summarizeInput(recordType, mapped);
    const validationError = validateMappedRecord(recordType, mapped);

    let result;
    if (validationError) {
      summary.errors += 1;
      result = {
        index,
        status: 'error',
        id: null,
        input_summary: inputSummary,
        error: validationError,
      };
    } else if (dryRun) {
      summary.skipped += 1;
      result = {
        index,
        status: 'skipped',
        id: null,
        input_summary: inputSummary,
        error: null,
        reason: 'dry_run',
        mapped,
      };
    } else {
      try {
        if (recordType === 'leads') {
          result = await syncLeadRecord({ index, mapped, inputSummary, mode, client });
        } else {
          result = await syncCompanyRecord({ index, mapped, inputSummary, mode, client });
        }

        if (result.status === 'created') summary.created += 1;
        else if (result.status === 'updated') summary.updated += 1;
        else if (result.status === 'skipped') summary.skipped += 1;
        else summary.errors += 1;
      } catch (err) {
        summary.errors += 1;
        result = {
          index,
          status: 'error',
          id: null,
          input_summary: inputSummary,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    results.push(result);
    if (typeof onResult === 'function') {
      await onResult(result);
    }
  }

  return { results, summary };
}

async function syncLeadRecord({ index, mapped, inputSummary, mode, client }) {
  if (mode === 'upsert' && mapped.email) {
    const existing = await client.findLeadByEmail(mapped.email);
    const existingId = extractRecordId(existing);
    if (existingId) {
      const profileUpdate = omitFields(mapped, LEAD_CONTACT_CHANNEL_FIELDS);
      const hasProfileUpdate = Object.keys(profileUpdate).length > 0;
      const hasPhoneUpdate = Boolean(mapped.phone_number);

      if (!hasProfileUpdate && !hasPhoneUpdate) {
        return {
          index,
          status: 'skipped',
          id: existingId,
          input_summary: inputSummary,
          error: null,
          reason: 'no_updatable_fields',
        };
      }

      let updatedId = existingId;
      if (hasProfileUpdate) {
        const updated = await client.updateLead(existingId, profileUpdate);
        updatedId = extractRecordId(updated) || existingId;
      }
      if (hasPhoneUpdate && typeof client.upsertLeadContactChannels === 'function') {
        await client.upsertLeadContactChannels(existingId, { phones: [mapped.phone_number] });
      }

      return {
        index,
        status: 'updated',
        id: updatedId,
        input_summary: inputSummary,
        error: null,
      };
    }
  }

  const created = await client.createLead(mapped);
  return {
    index,
    status: 'created',
    id: extractRecordId(created),
    input_summary: inputSummary,
    error: null,
  };
}

async function syncCompanyRecord({ index, mapped, inputSummary, mode, client }) {
  if (mode === 'upsert' && mapped.domain) {
    const existing = await client.findCompanyByDomain(mapped.domain);
    const existingId = extractRecordId(existing);
    if (existingId) {
      const updatePayload = pickCompanyUpdatePayload(mapped);
      if (Object.keys(updatePayload).length === 0) {
        return {
          index,
          status: 'skipped',
          id: existingId,
          input_summary: inputSummary,
          error: null,
          reason: 'no_updatable_fields',
        };
      }
      const updated = await client.updateCompany(existingId, updatePayload);
      return {
        index,
        status: 'updated',
        id: extractRecordId(updated) || existingId,
        input_summary: inputSummary,
        error: null,
      };
    }
  }

  const created = await client.createCompany(mapped);
  return {
    index,
    status: 'created',
    id: extractRecordId(created),
    input_summary: inputSummary,
    error: null,
  };
}
