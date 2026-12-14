import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  mapCompanyRecord,
  mapLeadRecord,
  pickCompanyUpdatePayload,
  validateMappedRecord,
} from '../src/mapper.js';
import { normalizeDomain } from '../src/client.js';

describe('normalizeDomain', () => {
  it('strips protocol, www, path, port, and lowercases', () => {
    assert.equal(normalizeDomain('https://www.Acme.com/about?ref=1#top'), 'acme.com');
    assert.equal(normalizeDomain('http://Sub.Example.CO.UK:8080/contact'), 'sub.example.co.uk');
    assert.equal(normalizeDomain('  WWW.AUTOTOUCH.AI/ '), 'autotouch.ai');
  });

  it('returns empty string for invalid domains', () => {
    assert.equal(normalizeDomain(''), '');
    assert.equal(normalizeDomain('not a domain'), '');
    assert.equal(normalizeDomain('localhost'), '');
    assert.equal(normalizeDomain(null), '');
  });
});

describe('mapLeadRecord', () => {
  it('auto-maps common Apify scraper fields for leads', () => {
    const mapped = mapLeadRecord({
      firstName: 'Alex',
      lastName: 'Rivera',
      workEmail: 'Alex.Rivera@Acme.com ',
      jobTitle: 'VP of Sales',
      companyName: 'Acme Corp',
      companyWebsite: 'https://www.acme.com/pricing',
      profileUrl: 'https://www.linkedin.com/in/alexrivera',
      mobileNumber: '+1-555-0100',
      city: 'New York',
      state: 'NY',
      country: 'United States',
      leadStatus: 'Qualified',
    });

    assert.deepEqual(mapped, {
      email: 'alex.rivera@acme.com',
      first_name: 'Alex',
      last_name: 'Rivera',
      title: 'VP of Sales',
      company_name: 'Acme Corp',
      company_domain: 'acme.com',
      linkedin_url: 'https://www.linkedin.com/in/alexrivera',
      phone_number: '+1-555-0100',
      city: 'New York',
      state: 'NY',
      country: 'United States',
      lead_status: 'qualified',
    });
  });

  it('splits fullName when first/last name are absent', () => {
    const mapped = mapLeadRecord({
      fullName: 'Jordan Marie Chen',
      emails: ['jordan@example.org'],
      company: { name: 'Example Org', website: 'https://example.org' },
    });

    assert.equal(mapped.first_name, 'Jordan');
    assert.equal(mapped.last_name, 'Marie Chen');
    assert.equal(mapped.email, 'jordan@example.org');
    assert.equal(mapped.company_name, 'Example Org');
    assert.equal(mapped.company_domain, 'example.org');
  });

  it('supports explicit fieldMapping in both directions and dot notation', () => {
    const mapped = mapLeadRecord(
      {
        contact: { primary_mail: 'sam@widgets.io' },
        custom_role: 'Head of Growth',
        firstName: 'Sam',
      },
      {
        email: 'contact.primary_mail',
        custom_role: 'title',
      },
    );

    assert.equal(mapped.email, 'sam@widgets.io');
    assert.equal(mapped.title, 'Head of Growth');
    assert.equal(mapped.first_name, 'Sam');
  });

  it('ignores non-linkedin profileUrl and unrecognized lead_status', () => {
    const mapped = mapLeadRecord({
      firstName: 'Pat',
      profileUrl: 'https://twitter.com/pat',
      leadStatus: 'scraped_ok',
    });

    assert.equal(mapped.linkedin_url, undefined);
    assert.equal(mapped.lead_status, undefined);
  });
});

describe('mapCompanyRecord', () => {
  it('auto-maps Google Maps and directory scraper company columns', () => {
    const mapped = mapCompanyRecord({
      title: 'Northstar Logistics',
      website: 'https://www.northstarlogistics.io/home',
      url: 'https://maps.google.com/?cid=12345',
      categoryName: 'Logistics',
      staffCount: 85,
      phoneUnformatted: '+15550199',
      companyLinkedinUrl: 'https://www.linkedin.com/company/northstar',
      city: 'Austin',
      state: 'TX',
      country: 'United States',
      postalCode: '78701',
    });

    assert.deepEqual(mapped, {
      name: 'Northstar Logistics',
      domain: 'northstarlogistics.io',
      industry: 'Logistics',
      employee_count: '85',
      phone: '+15550199',
      linkedin_url: 'https://www.linkedin.com/company/northstar',
      city: 'Austin',
      state: 'TX',
      country: 'United States',
      zip_code: '78701',
    });
  });

  it('ignores Google Maps URLs when website is missing', () => {
    const mapped = mapCompanyRecord({
      title: 'Local Cafe',
      url: 'https://maps.google.com/place/Local+Cafe',
    });

    assert.equal(mapped.name, 'Local Cafe');
    assert.equal(mapped.domain, undefined);
  });

  it('pickCompanyUpdatePayload strips domain field for PATCH compatibility', () => {
    const updatePayload = pickCompanyUpdatePayload({
      name: 'Acme Corp',
      domain: 'acme.com',
      industry: 'Software',
    });

    assert.deepEqual(updatePayload, {
      name: 'Acme Corp',
      industry: 'Software',
    });
  });
});

describe('validateMappedRecord', () => {
  it('validates lead identity and email format', () => {
    assert.equal(validateMappedRecord('leads', { email: 'alex@acme.com' }), null);
    assert.match(validateMappedRecord('leads', {}), /requires at least one/i);
    assert.match(validateMappedRecord('leads', { email: 'not-an-email' }), /invalid email/i);
  });

  it('validates company identity requirements', () => {
    assert.equal(validateMappedRecord('companies', { domain: 'acme.com' }), null);
    assert.match(validateMappedRecord('companies', { city: 'Boston' }), /requires at least one/i);
  });
});
