import { normalizeDomain, stripEmpty, COMPANY_UPDATE_FIELDS, pickFields } from './client.js';

export const LEAD_STATUS_VALUES = new Set([
  'new',
  'qualified',
  'contacting',
  'converted',
  'customer',
  'unqualified',
  'bad_data',
  'nurture',
  'do_not_contact',
]);

export const LEAD_TARGET_FIELDS = new Set([
  'email',
  'first_name',
  'last_name',
  'title',
  'company_name',
  'company_domain',
  'linkedin_url',
  'phone_number',
  'city',
  'state',
  'country',
  'lead_status',
  'notes',
]);

export const COMPANY_TARGET_FIELDS = new Set([
  'name',
  'domain',
  'industry',
  'employee_count',
  'phone',
  'linkedin_url',
  'location',
  'city',
  'state',
  'country',
  'zip_code',
  'timezone',
]);

const LEAD_FIELD_ALIASES = {
  email: [
    'email',
    'workEmail',
    'work_email',
    'emailAddress',
    'email_address',
    'businessEmail',
    'business_email',
    'contactEmail',
    'contact_email',
    'personalEmail',
    'personal_email',
    'emails',
  ],
  first_name: ['first_name', 'firstName', 'first', 'givenName', 'given_name'],
  last_name: ['last_name', 'lastName', 'last', 'familyName', 'family_name', 'surname'],
  title: ['title', 'jobTitle', 'job_title', 'headline', 'position', 'role', 'occupation'],
  company_name: [
    'company_name',
    'companyName',
    'organization_name',
    'organizationName',
    'company.name',
    'organization.name',
    'company',
    'organization',
    'employer',
    'currentCompany',
    'accountName',
  ],
  company_domain: [
    'company_domain',
    'companyDomain',
    'company.domain',
    'company.website',
    'organization.domain',
    'organization.website',
    'companyWebsite',
    'company_website',
    'organizationWebsite',
    'organization_website',
    'website',
    'websiteUrl',
    'website_url',
    'domain',
    'companyUrl',
  ],
  linkedin_url: [
    'linkedin_url',
    'linkedinUrl',
    'linkedInUrl',
    'linkedin',
    'linkedinProfile',
    'linkedinProfileUrl',
    'linkedin_profile_url',
    'profileUrl',
    'profile_url',
  ],
  phone_number: [
    'phone_number',
    'phoneNumber',
    'primary_phone',
    'phone',
    'mobile',
    'mobileNumber',
    'mobile_number',
    'directPhone',
    'workPhone',
    'telephone',
    'phones',
  ],
  city: ['city', 'locality', 'locationCity', 'personCity', 'location.city'],
  state: ['state', 'region', 'province', 'stateCode', 'locationState', 'location.state'],
  country: ['country', 'countryName', 'countryCode', 'locationCountry', 'location.country'],
  lead_status: ['lead_status', 'leadStatus'],
  notes: ['notes', 'note', 'summary', 'about', 'bio'],
};

const FULL_NAME_ALIASES = ['full_name', 'fullName', 'name', 'personName', 'contactName'];

const COMPANY_FIELD_ALIASES = {
  name: [
    'name',
    'company_name',
    'companyName',
    'organization_name',
    'organizationName',
    'businessName',
    'business_name',
    'accountName',
    'title',
  ],
  domain: [
    'domain',
    'company_domain',
    'companyDomain',
    'website',
    'websiteUrl',
    'website_url',
    'companyWebsite',
    'company_website',
    'organizationWebsite',
    'homepage',
    'url',
  ],
  industry: ['industry', 'primaryIndustry', 'primary_industry', 'categoryName', 'category', 'sector', 'industries'],
  employee_count: [
    'employee_count',
    'employeeCount',
    'employees',
    'headcount',
    'staffCount',
    'companySize',
    'company_size',
    'size',
  ],
  phone: ['phone', 'phoneNumber', 'phone_number', 'phoneUnformatted', 'telephone', 'contactPhone', 'phones'],
  linkedin_url: [
    'linkedin_url',
    'linkedinUrl',
    'linkedInUrl',
    'linkedin',
    'companyLinkedinUrl',
    'company_linkedin_url',
    'linkedinCompanyUrl',
  ],
  location: ['location', 'address', 'fullAddress', 'headquarters'],
  city: ['city', 'locality', 'hqCity', 'location.city'],
  state: ['state', 'region', 'province', 'stateCode', 'hqState', 'location.state'],
  country: ['country', 'countryName', 'countryCode', 'hqCountry', 'location.country'],
  zip_code: ['zip_code', 'zipCode', 'postalCode', 'postal_code', 'zip'],
  timezone: ['timezone', 'timeZone'],
};

const IGNORED_SCRAPER_DOMAINS = new Set([
  'google.com',
  'maps.google.com',
  'linkedin.com',
  'facebook.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  'yelp.com',
]);

export function getByPath(obj, path) {
  if (!obj || typeof obj !== 'object' || typeof path !== 'string') return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, path)) {
    return obj[path];
  }
  const parts = path.split('.');
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

function coerceScalar(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const coerced = coerceScalar(item);
      if (coerced) return coerced;
    }
    return '';
  }
  if (typeof value === 'object') {
    const candidate = value.email || value.address || value.number || value.phone || value.value || value.name || value.url;
    return coerceScalar(candidate);
  }
  return '';
}

function splitFullName(fullName) {
  const cleaned = coerceScalar(fullName).replace(/\s+/g, ' ');
  if (!cleaned) return { first_name: '', last_name: '' };
  const parts = cleaned.split(' ');
  if (parts.length === 1) {
    return { first_name: parts[0], last_name: '' };
  }
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(' '),
  };
}

function normalizeLeadStatus(value) {
  const normalized = coerceScalar(value)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return LEAD_STATUS_VALUES.has(normalized) ? normalized : '';
}

function normalizeLinkedinUrl(value, { strict = false } = {}) {
  const str = coerceScalar(value);
  if (!str) return '';
  const lower = str.toLowerCase();
  if (lower.includes('linkedin.com/')) {
    return /^https?:\/\//i.test(str) ? str : `https://${str}`;
  }
  if (strict) return '';
  return str;
}

function resolveFieldMapping(fieldMapping, validTargets) {
  // Returns map: targetField -> sourcePath
  const resolved = {};
  if (!fieldMapping || typeof fieldMapping !== 'object' || Array.isArray(fieldMapping)) {
    return resolved;
  }
  for (const [rawKey, rawVal] of Object.entries(fieldMapping)) {
    if (typeof rawKey !== 'string' || typeof rawVal !== 'string') continue;
    const key = rawKey.trim();
    const val = rawVal.trim();
    if (!key || !val) continue;

    if (validTargets.has(key)) {
      resolved[key] = val;
    } else if (validTargets.has(val)) {
      resolved[val] = key;
    }
  }
  return resolved;
}

function firstAliasValue(record, aliases, { filter } = {}) {
  for (const alias of aliases) {
    const raw = getByPath(record, alias);
    const val = coerceScalar(raw);
    if (!val) continue;
    if (filter && !filter(val, alias)) continue;
    return val;
  }
  return '';
}

export function mapLeadRecord(rawRecord, fieldMapping = {}) {
  if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) {
    return {};
  }

  const explicit = resolveFieldMapping(fieldMapping, LEAD_TARGET_FIELDS);
  const mapped = {};

  for (const [targetField, aliases] of Object.entries(LEAD_FIELD_ALIASES)) {
    let value = '';
    if (explicit[targetField]) {
      value = coerceScalar(getByPath(rawRecord, explicit[targetField]));
    } else if (targetField === 'linkedin_url') {
      value = firstAliasValue(rawRecord, aliases, {
        filter: (candidate, alias) => {
          if (alias === 'profileUrl' || alias === 'profile_url') {
            return candidate.toLowerCase().includes('linkedin.com/');
          }
          return true;
        },
      });
    } else if (targetField === 'company_domain') {
      value = firstAliasValue(rawRecord, aliases, {
        filter: (candidate) => {
          const dom = normalizeDomain(candidate);
          return Boolean(dom) && !IGNORED_SCRAPER_DOMAINS.has(dom);
        },
      });
    } else {
      value = firstAliasValue(rawRecord, aliases);
    }

    if (!value) continue;

    if (targetField === 'email') {
      mapped.email = value.toLowerCase();
    } else if (targetField === 'company_domain') {
      const normalized = normalizeDomain(value);
      if (normalized) mapped.company_domain = normalized;
    } else if (targetField === 'linkedin_url') {
      mapped.linkedin_url = normalizeLinkedinUrl(value);
    } else if (targetField === 'lead_status') {
      const normalizedStatus = normalizeLeadStatus(value);
      if (normalizedStatus) mapped.lead_status = normalizedStatus;
    } else {
      mapped[targetField] = value;
    }
  }

  if (!mapped.first_name && !mapped.last_name) {
    const fullName = firstAliasValue(rawRecord, FULL_NAME_ALIASES);
    if (fullName) {
      const split = splitFullName(fullName);
      if (split.first_name) mapped.first_name = split.first_name;
      if (split.last_name) mapped.last_name = split.last_name;
    }
  }

  return stripEmpty(mapped);
}

export function mapCompanyRecord(rawRecord, fieldMapping = {}) {
  if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) {
    return {};
  }

  const explicit = resolveFieldMapping(fieldMapping, COMPANY_TARGET_FIELDS);
  const mapped = {};

  for (const [targetField, aliases] of Object.entries(COMPANY_FIELD_ALIASES)) {
    let value = '';
    if (explicit[targetField]) {
      value = coerceScalar(getByPath(rawRecord, explicit[targetField]));
    } else if (targetField === 'domain') {
      value = firstAliasValue(rawRecord, aliases, {
        filter: (candidate, alias) => {
          const dom = normalizeDomain(candidate);
          if (!dom) return false;
          if (alias === 'url' && IGNORED_SCRAPER_DOMAINS.has(dom)) return false;
          return true;
        },
      });
    } else {
      value = firstAliasValue(rawRecord, aliases);
    }

    if (!value) continue;

    if (targetField === 'domain') {
      const normalized = normalizeDomain(value);
      if (normalized) mapped.domain = normalized;
    } else if (targetField === 'linkedin_url') {
      mapped.linkedin_url = normalizeLinkedinUrl(value);
    } else {
      mapped[targetField] = value;
    }
  }

  return stripEmpty(mapped);
}

export function mapRecord(recordType, rawRecord, fieldMapping = {}) {
  if (recordType === 'companies') {
    return mapCompanyRecord(rawRecord, fieldMapping);
  }
  return mapLeadRecord(rawRecord, fieldMapping);
}

export function validateMappedRecord(recordType, mapped) {
  if (!mapped || typeof mapped !== 'object') {
    return 'Record must be a JSON object.';
  }
  if (recordType === 'companies') {
    if (!mapped.name && !mapped.domain && !mapped.linkedin_url) {
      return 'Company requires at least one of: name, domain, or linkedin_url.';
    }
    return null;
  }

  if (!mapped.email && !mapped.first_name && !mapped.last_name && !mapped.linkedin_url && !mapped.phone_number) {
    return 'Lead requires at least one of: email, first_name, last_name, linkedin_url, or phone_number.';
  }
  if (mapped.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mapped.email)) {
    return `Invalid email address: ${mapped.email}`;
  }
  return null;
}

export function pickCompanyUpdatePayload(mapped) {
  return pickFields(mapped, COMPANY_UPDATE_FIELDS);
}

export function summarizeInput(recordType, mapped) {
  if (recordType === 'companies') {
    return stripEmpty({
      name: mapped.name,
      domain: mapped.domain,
      linkedin_url: mapped.linkedin_url,
    });
  }
  const fullName = [mapped.first_name, mapped.last_name].filter(Boolean).join(' ');
  return stripEmpty({
    email: mapped.email,
    name: fullName,
    company_name: mapped.company_name,
    company_domain: mapped.company_domain,
  });
}
