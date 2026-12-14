import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { processRecords } from '../src/processor.js';

describe('processRecords', () => {
  it('validates and maps without API calls in dryRun mode', async () => {
    const pushed = [];
    const { results, summary } = await processRecords({
      recordType: 'leads',
      mode: 'upsert',
      dryRun: true,
      records: [
        { firstName: 'Alex', lastName: 'Rivera', workEmail: 'alex@acme.com' },
        { notes: 'missing identity' },
      ],
      onResult: async (row) => pushed.push(row),
    });

    assert.equal(pushed.length, 2);
    assert.equal(results[0].status, 'skipped');
    assert.equal(results[0].reason, 'dry_run');
    assert.equal(results[0].mapped.email, 'alex@acme.com');
    assert.equal(results[1].status, 'error');
    assert.match(results[1].error, /requires at least one/i);
    assert.deepEqual(summary, {
      recordType: 'leads',
      mode: 'upsert',
      dryRun: true,
      processed: 2,
      created: 0,
      updated: 0,
      skipped: 1,
      errors: 1,
    });
  });

  it('upserts leads: updates profile + phone separately, skips email-only match, creates new leads', async () => {
    const actions = [];
    const mockClient = {
      async findLeadByEmail(email) {
        actions.push(['findLeadByEmail', email]);
        if (email === 'existing@acme.com') return { id: 'lead-existing', email };
        if (email === 'emailonly@acme.com') return { id: 'lead-emailonly', email };
        return null;
      },
      async updateLead(id, payload) {
        assert.equal(payload.email, undefined);
        assert.equal(payload.phone_number, undefined);
        actions.push(['updateLead', id, payload]);
        return { id, ...payload };
      },
      async upsertLeadContactChannels(id, payload) {
        actions.push(['upsertLeadContactChannels', id, payload]);
        return { lead: { id } };
      },
      async createLead(payload) {
        actions.push(['createLead', payload]);
        return { id: 'lead-created', ...payload };
      },
    };

    const { results, summary } = await processRecords({
      recordType: 'leads',
      mode: 'upsert',
      client: mockClient,
      records: [
        { workEmail: 'existing@acme.com', jobTitle: 'CRO', mobileNumber: '+1-555-0100' },
        { workEmail: 'emailonly@acme.com' },
        { workEmail: 'new@acme.com', firstName: 'Dana' },
      ],
    });

    assert.equal(results[0].status, 'updated');
    assert.equal(results[0].id, 'lead-existing');
    assert.equal(results[1].status, 'skipped');
    assert.equal(results[1].reason, 'no_updatable_fields');
    assert.equal(results[2].status, 'created');
    assert.equal(results[2].id, 'lead-created');
    assert.deepEqual(summary, {
      recordType: 'leads',
      mode: 'upsert',
      dryRun: false,
      processed: 3,
      created: 1,
      updated: 1,
      skipped: 1,
      errors: 0,
    });
    assert.deepEqual(actions[2], ['upsertLeadContactChannels', 'lead-existing', { phones: ['+1-555-0100'] }]);
  });

  it('supports create_only mode without lookup calls', async () => {
    let lookupCalled = false;
    const mockClient = {
      async findLeadByEmail() {
        lookupCalled = true;
        return null;
      },
      async createLead(payload) {
        return { id: 'lead-1', ...payload };
      },
    };

    const { results, summary } = await processRecords({
      recordType: 'leads',
      mode: 'create_only',
      client: mockClient,
      records: [{ email: 'test@example.com' }],
    });

    assert.equal(lookupCalled, false);
    assert.equal(results[0].status, 'created');
    assert.equal(summary.created, 1);
  });

  it('upserts companies by domain, skips when no updatable fields, and isolates API errors', async () => {
    const mockClient = {
      async findCompanyByDomain(domain) {
        if (domain === 'existing.com') return { id: 'co-existing', domain };
        if (domain === 'domain-only.com') return { id: 'co-domain-only', domain };
        return null;
      },
      async updateCompany(id, payload) {
        assert.equal(payload.domain, undefined);
        return { id, ...payload };
      },
      async createCompany(payload) {
        if (payload.domain === 'boom.com') {
          throw new Error('Upstream 500 error');
        }
        return { id: 'co-new', created: true };
      },
    };

    const { results, summary } = await processRecords({
      recordType: 'companies',
      mode: 'upsert',
      client: mockClient,
      records: [
        { name: 'Existing Inc', website: 'https://www.existing.com', industry: 'Software' },
        { website: 'https://domain-only.com' },
        { name: 'Fresh Co', website: 'https://fresh.io' },
        { name: 'Boom Co', website: 'https://boom.com' },
      ],
    });

    assert.equal(results[0].status, 'updated');
    assert.equal(results[0].id, 'co-existing');
    assert.equal(results[1].status, 'skipped');
    assert.equal(results[1].reason, 'no_updatable_fields');
    assert.equal(results[1].id, 'co-domain-only');
    assert.equal(results[2].status, 'created');
    assert.equal(results[2].id, 'co-new');
    assert.equal(results[3].status, 'error');
    assert.equal(results[3].error, 'Upstream 500 error');
    assert.deepEqual(summary, {
      recordType: 'companies',
      mode: 'upsert',
      dryRun: false,
      processed: 4,
      created: 1,
      updated: 1,
      skipped: 1,
      errors: 1,
    });
  });

  it('respects maxItems limit', async () => {
    const { results, summary } = await processRecords({
      recordType: 'leads',
      dryRun: true,
      maxItems: 2,
      records: [
        { email: 'a@example.com' },
        { email: 'b@example.com' },
        { email: 'c@example.com' },
      ],
    });

    assert.equal(results.length, 2);
    assert.equal(summary.processed, 2);
    assert.equal(summary.skipped, 2);
  });
});
