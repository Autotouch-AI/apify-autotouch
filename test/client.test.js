import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { AutotouchApiError, AutotouchClient } from '../src/client.js';

function createMockFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({
      url,
      method: options.method,
      headers: options.headers,
      body: options.body ? JSON.parse(options.body) : undefined,
    });
    const res = await handler(url, options, calls.length - 1);
    const status = res.status ?? 200;
    const text = res.body === undefined ? '' : JSON.stringify(res.body);
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => text,
    };
  };
  return { fetchImpl, calls };
}

describe('AutotouchClient', () => {
  it('sends Bearer authorization and parses checkAuth response', async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: { email: 'user@example.com' },
    }));

    const client = new AutotouchClient({ apiKey: 'test-key-123', fetchImpl });
    const result = await client.checkAuth();

    assert.deepEqual(result, { email: 'user@example.com' });
    assert.equal(calls[0].url, 'https://app.autotouch.ai/api/auth/check');
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].headers.Authorization, 'Bearer test-key-123');
    assert.equal(JSON.stringify(client).includes('test-key-123'), false);
  });

  it('finds exact case-insensitive lead match by email or email_addresses', async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: {
        leads: [
          { id: 'lead-1', email: 'other@acme.com' },
          { id: 'lead-2', email_addresses: [{ address: 'Alex@Acme.com', primary: true }] },
        ],
      },
    }));

    const client = new AutotouchClient({ apiKey: 'test-key', fetchImpl });
    const match = await client.findLeadByEmail('alex@acme.com');

    assert.equal(match.id, 'lead-2');
    assert.equal(calls[0].url, 'https://app.autotouch.ai/api/leads/query');
    assert.deepEqual(calls[0].body, {
      pagination: { limit: 25 },
      search: 'alex@acme.com',
    });
  });

  it('strips contact-channel fields on updateLead and routes them via upsertLeadContactChannels', async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: { id: 'lead-9' },
    }));

    const client = new AutotouchClient({ apiKey: 'test-key', fetchImpl });
    await client.updateLead('lead-9', {
      email: 'alex@acme.com',
      phone_number: '+1-555-0100',
      title: 'VP of Sales',
    });
    await client.upsertLeadContactChannels('lead-9', { phones: ['+1-555-0100'] });

    assert.equal(calls[0].url, 'https://app.autotouch.ai/api/leads/lead-9');
    assert.equal(calls[0].method, 'PUT');
    assert.deepEqual(calls[0].body, { title: 'VP of Sales' });

    assert.equal(calls[1].url, 'https://app.autotouch.ai/api/leads/lead-9/contact-channels');
    assert.equal(calls[1].method, 'POST');
    assert.deepEqual(calls[1].body, { phones: ['+1-555-0100'] });
  });

  it('finds exact normalized company match by domain', async () => {
    const { fetchImpl, calls } = createMockFetch(() => ({
      status: 200,
      body: {
        companies: [
          { id: 'co-1', domain: 'sub.acme.com' },
          { id: 'co-2', domain: 'https://www.ACME.com/' },
        ],
      },
    }));

    const client = new AutotouchClient({ apiKey: 'test-key', fetchImpl });
    const match = await client.findCompanyByDomain('www.acme.com');

    assert.equal(match.id, 'co-2');
    assert.equal(calls[0].url, 'https://app.autotouch.ai/api/companies/query');
    assert.deepEqual(calls[0].body, {
      qualified_only: false,
      limit: 25,
      search: 'acme.com',
    });
  });

  it('uses exact Autotouch endpoints and payload filters for companies', async () => {
    const { fetchImpl, calls } = createMockFetch((url, options) => {
      if (options.method === 'POST' && url.endsWith('/companies/')) {
        return { status: 200, body: { id: 'co-new', created: true } };
      }
      if (options.method === 'PATCH') {
        return { status: 200, body: { id: 'co-new', industry: 'SaaS' } };
      }
      if (options.method === 'POST' && url.endsWith('/companies/delete')) {
        return { status: 200, body: { deleted_count: 1 } };
      }
      return { status: 404, body: { detail: 'Not found' } };
    });

    const client = new AutotouchClient({ apiKey: 'test-key', fetchImpl });
    await client.createCompany({ name: 'Acme', domain: 'acme.com', employee_count: 50, unknownField: 'drop' });
    await client.updateCompany('co-new', { domain: 'acme.com', industry: 'SaaS' });
    await client.deleteCompanies(['co-new']);

    assert.deepEqual(calls[0].body, { name: 'Acme', domain: 'acme.com', employee_count: '50' });
    assert.equal(calls[1].url, 'https://app.autotouch.ai/api/companies/co-new');
    assert.equal(calls[1].method, 'PATCH');
    assert.deepEqual(calls[1].body, { industry: 'SaaS' });
    assert.deepEqual(calls[2].body, { selection: { mode: 'ids', ids: ['co-new'] } });
  });

  it('raises AutotouchApiError with parsed FastAPI validation detail arrays and objects', async () => {
    const { fetchImpl } = createMockFetch((_url, _opts, idx) => {
      if (idx === 0) {
        return {
          status: 422,
          body: { detail: [{ msg: 'Invalid email format' }, { msg: 'Missing required field' }] },
        };
      }
      return {
        status: 400,
        body: { detail: { error: 'bad_request', message: 'Use contact-channels endpoint' } },
      };
    });

    const client = new AutotouchClient({ apiKey: 'test-key', fetchImpl });
    await assert.rejects(
      () => client.createLead({ email: 'bad' }),
      (err) => {
        assert.ok(err instanceof AutotouchApiError);
        assert.equal(err.status, 422);
        assert.equal(err.message, 'Invalid email format; Missing required field');
        return true;
      },
    );
    await assert.rejects(
      () => client.updateLead('lead-1', { title: 'Test' }),
      (err) => {
        assert.ok(err instanceof AutotouchApiError);
        assert.equal(err.status, 400);
        assert.equal(err.message, 'Use contact-channels endpoint');
        return true;
      },
    );
  });
});
