export const BASE_URL = 'https://app.autotouch.ai/api';

export const LEAD_CONTACT_CHANNEL_FIELDS = new Set([
  'email',
  'business_email',
  'primary_email',
  'email_addresses',
  'emailAddresses',
  'emails',
  'email_status',
  'email_verified',
  'phone',
  'phone_number',
  'primary_phone',
  'mobile_number',
  'phone_numbers',
  'phoneNumbers',
  'phones',
]);

export const COMPANY_CREATE_FIELDS = [
  'name',
  'domain',
  'industry',
  'employee_count',
  'location',
  'city',
  'state',
  'country',
  'zip_code',
  'timezone',
  'phone',
  'linkedin_url',
  'linkedin_company_id',
  'custom_fields',
];

export const COMPANY_UPDATE_FIELDS = [
  'name',
  'phone',
  'industry',
  'employee_count',
  'company_size',
  'location',
  'city',
  'state',
  'country',
  'zip_code',
  'timezone',
  'linkedin_url',
  'linkedin_company_id',
];

export class AutotouchApiError extends Error {
  constructor(message, { status = 0, body = null } = {}) {
    super(message);
    this.name = 'AutotouchApiError';
    this.status = status;
    this.body = body;
  }
}

export function stripEmpty(obj) {
  const cleaned = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') continue;
      cleaned[key] = trimmed;
      continue;
    }
    cleaned[key] = value;
  }
  return cleaned;
}

export function normalizeDomain(value) {
  if (typeof value !== 'string') return '';
  let candidate = value.trim().toLowerCase();
  if (!candidate) return '';

  if (candidate.startsWith('mailto:')) {
    candidate = candidate.slice('mailto:'.length);
  }
  if (candidate.includes('@') && !candidate.includes('://')) {
    candidate = candidate.split('@').pop() || '';
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)
    ? candidate
    : `https://${candidate}`;

  try {
    const parsed = new URL(withScheme);
    let host = (parsed.hostname || '').toLowerCase();
    if (host.startsWith('www.')) {
      host = host.slice(4);
    }
    host = host.replace(/\.$/, '');
    if (!host || !host.includes('.') || /\s/.test(host)) {
      return '';
    }
    return host;
  } catch {
    return '';
  }
}

export function pickFields(obj, allowedFields) {
  const out = {};
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(obj, field)) {
      out[field] = obj[field];
    }
  }
  return stripEmpty(out);
}

export function omitFields(obj, excludedSet) {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (!excludedSet.has(key)) {
      out[key] = value;
    }
  }
  return stripEmpty(out);
}

function extractErrorMessage(status, data) {
  if (data && typeof data === 'object') {
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      const parts = data.detail
        .map((item) => (item && typeof item.msg === 'string' ? item.msg : null))
        .filter(Boolean);
      if (parts.length > 0) return parts.join('; ');
    }
    if (typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail.trim();
    }
    if (data.detail && typeof data.detail === 'object' && typeof data.detail.message === 'string' && data.detail.message.trim()) {
      return data.detail.message.trim();
    }
    if (typeof data.message === 'string' && data.message.trim()) {
      return data.message.trim();
    }
  }
  return `Autotouch API request failed with status ${status}`;
}

function leadHasEmail(lead, targetLower) {
  if (!lead || typeof lead !== 'object') return false;
  if (typeof lead.email === 'string' && lead.email.trim().toLowerCase() === targetLower) {
    return true;
  }
  if (Array.isArray(lead.email_addresses)) {
    for (const entry of lead.email_addresses) {
      if (typeof entry === 'string' && entry.trim().toLowerCase() === targetLower) {
        return true;
      }
      if (entry && typeof entry === 'object') {
        const candidate = entry.email || entry.address || entry.value;
        if (typeof candidate === 'string' && candidate.trim().toLowerCase() === targetLower) {
          return true;
        }
      }
    }
  }
  return false;
}

export class AutotouchClient {
  #apiKey;

  constructor({ apiKey, baseUrl = BASE_URL, fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('Autotouch API key is required.');
    }
    if (typeof fetchImpl !== 'function') {
      throw new Error('A Fetch API implementation is required.');
    }
    this.#apiKey = apiKey.trim();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  toJSON() {
    return { baseUrl: this.baseUrl };
  }

  async request(path, { method = 'GET', body } = {}) {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const headers = {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: 'application/json',
    };

    const options = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' && this.timeoutMs > 0) {
      options.signal = AbortSignal.timeout(this.timeoutMs);
    }

    const response = await this.fetchImpl(url, options);
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }

    if (!response.ok) {
      throw new AutotouchApiError(extractErrorMessage(response.status, data), {
        status: response.status,
        body: data,
      });
    }

    return data;
  }

  async checkAuth() {
    return this.request('/auth/check', { method: 'GET' });
  }

  async queryLeads({ search, limit = 25 } = {}) {
    const body = { pagination: { limit } };
    if (search) {
      body.search = search;
    }
    const data = await this.request('/leads/query', { method: 'POST', body });
    return (data && Array.isArray(data.leads) ? data.leads : []);
  }

  async findLeadByEmail(email) {
    if (typeof email !== 'string' || !email.trim()) return null;
    const normalized = email.trim().toLowerCase();
    const leads = await this.queryLeads({ search: normalized, limit: 25 });
    return leads.find((lead) => leadHasEmail(lead, normalized)) || null;
  }

  async createLead(payload) {
    return this.request('/leads/', {
      method: 'POST',
      body: stripEmpty(payload),
    });
  }

  async updateLead(leadId, payload) {
    const body = omitFields(payload, LEAD_CONTACT_CHANNEL_FIELDS);
    return this.request(`/leads/${encodeURIComponent(leadId)}`, {
      method: 'PUT',
      body,
    });
  }

  async upsertLeadContactChannels(leadId, { emails, phones } = {}) {
    const body = {};
    if (Array.isArray(emails) && emails.length > 0) {
      body.emails = emails;
    }
    if (Array.isArray(phones) && phones.length > 0) {
      body.phones = phones;
    }
    return this.request(`/leads/${encodeURIComponent(leadId)}/contact-channels`, {
      method: 'POST',
      body,
    });
  }

  async deleteLeads(ids) {
    return this.request('/leads/delete', {
      method: 'POST',
      body: {
        selection: {
          mode: 'ids',
          ids,
        },
      },
    });
  }

  async queryCompanies({ search, limit = 25, qualifiedOnly = false } = {}) {
    const body = {
      qualified_only: Boolean(qualifiedOnly),
      limit,
    };
    if (search) {
      body.search = search;
    }
    const data = await this.request('/companies/query', { method: 'POST', body });
    return (data && Array.isArray(data.companies) ? data.companies : []);
  }

  async findCompanyByDomain(domain) {
    const normalized = normalizeDomain(domain);
    if (!normalized) return null;
    const companies = await this.queryCompanies({ search: normalized, limit: 25 });
    return (
      companies.find((company) => normalizeDomain(company && company.domain) === normalized) || null
    );
  }

  async createCompany(payload) {
    const body = pickFields(payload, COMPANY_CREATE_FIELDS);
    if (body.employee_count !== undefined && typeof body.employee_count !== 'string') {
      body.employee_count = String(body.employee_count);
    }
    return this.request('/companies/', {
      method: 'POST',
      body,
    });
  }

  async updateCompany(companyId, payload) {
    const body = pickFields(payload, COMPANY_UPDATE_FIELDS);
    return this.request(`/companies/${encodeURIComponent(companyId)}`, {
      method: 'PATCH',
      body,
    });
  }

  async deleteCompanies(ids) {
    return this.request('/companies/delete', {
      method: 'POST',
      body: {
        selection: {
          mode: 'ids',
          ids,
        },
      },
    });
  }
}
