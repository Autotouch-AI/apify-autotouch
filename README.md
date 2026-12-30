# Autotouch AI — Leads & Companies Importer

Import scraped leads and companies from any Apify Actor directly into **[Autotouch AI](https://www.autotouch.ai)**.

[Autotouch](https://www.autotouch.ai) is the AI-first sales engagement platform that brings all the right outbound context into one place for growing sales teams. Account research, buying signals, verified emails and mobiles, multichannel sequences, a parallel dialer, and CRM history live together so AI agents and reps work from the full picture, whether you automate outreach or have reps review and approve drafts.

## What this Actor does

Sales and growth teams run Apify scrapers against LinkedIn, Google Maps, Apollo, directories, and company websites—then need clean records inside their outbound workspace without exporting CSVs by hand.

This Actor reads either:
- **An Apify Dataset (`datasetId`)** produced by any upstream scraper Actor, or
- **An inline JSON array (`records`)** for quick tests, webhooks, and Apify Integrations.

For each item, the Actor:
1. Maps common scraper columns (or your custom `fieldMapping`) into Autotouch lead or company fields.
2. Normalizes emails, company domains, LinkedIn URLs, and full names.
3. Deduplicates in **`upsert`** mode (matching leads by email or companies by normalized domain—updating existing records and creating new ones) or always inserts in **`create_only`** mode.
4. Writes per-record results (`created`, `updated`, `skipped`, `error`) to the default Dataset and aggregate run counts to the `SUMMARY` Key-Value Store record.

## Prerequisites

1. An [Autotouch account](https://app.autotouch.ai).
2. A scoped Developer API Key created under **Settings → Developer API Keys** in [app.autotouch.ai](https://app.autotouch.ai).
   - Required scopes: `leads:read`, `leads:write` (for leads) and/or `companies:read`, `companies:write` (for companies).
   - Setup guide: [Autotouch API Quickstart](https://www.autotouch.ai/docs/api/quickstart).

You can also run the Actor with `"dryRun": true` without an API key to preview field mapping and validation before writing to your workspace.

## Input parameters

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `apiKey` | string (secret) | — | Autotouch Developer API Key (`Authorization: Bearer`). Required when `dryRun` is `false`. |
| `recordType` | `"leads"` \| `"companies"` | `"leads"` | Whether to sync records as Autotouch leads or companies. |
| `mode` | `"upsert"` \| `"create_only"` | `"upsert"` | `upsert` updates matching leads (by email) or companies (by domain) and creates new ones. `create_only` always creates new records. |
| `datasetId` | string | — | Apify Dataset ID to read items from. Takes precedence over `records` when set. |
| `records` | array | — | Inline JSON array of lead or company objects to sync. |
| `fieldMapping` | object | `{}` | Optional JSON object overriding column mappings (supports dot notation such as `{"email": "contact.workEmail"}`). |
| `maxItems` | integer | — | Optional cap on the number of items processed in a run. |
| `dryRun` | boolean | `false` | When `true`, maps and validates every record without calling the Autotouch API. |

## Usage examples

### 1. Sync a Dataset from another Apify Actor

Pass the `defaultDatasetId` from a completed LinkedIn, Apollo, Google Maps, or website contact scraper run (or wire it automatically using Apify Integrations / Webhooks):

```json
{
  "apiKey": "<your-autotouch-api-key>",
  "recordType": "leads",
  "mode": "upsert",
  "datasetId": "abc123DatasetId",
  "maxItems": 500
}
```

### 2. Sync inline company records with custom field mapping

```json
{
  "apiKey": "<your-autotouch-api-key>",
  "recordType": "companies",
  "mode": "upsert",
  "records": [
    {
      "org": {
        "title": "Acme Corp",
        "homepage": "https://www.acme.com/about"
      },
      "categoryName": "Software",
      "staffCount": 120,
      "city": "New York",
      "country": "United States"
    }
  ],
  "fieldMapping": {
    "name": "org.title",
    "domain": "org.homepage"
  }
}
```

### 3. Dry run (validate & map without writing)

```json
{
  "recordType": "leads",
  "dryRun": true,
  "records": [
    {
      "fullName": "Alex Rivera",
      "workEmail": "alex.rivera@example.com",
      "jobTitle": "VP of Sales",
      "companyName": "Acme Corp",
      "companyWebsite": "https://www.acme.com",
      "linkedinUrl": "https://www.linkedin.com/in/alexrivera"
    }
  ]
}
```

## Automatic field mapping

Common column names from popular Apify scrapers are detected automatically:

- **Leads:** `email` / `workEmail` / `emailAddress`, `firstName` / `first_name`, `lastName` / `last_name`, `fullName` / `name` (auto-split into first and last name), `jobTitle` / `title` / `headline`, `companyName` / `organizationName` / `company.name`, `companyDomain` / `companyWebsite` / `website`, `linkedinUrl` / `profileUrl`, `phoneNumber` / `phone` / `mobile`, `city`, `state`, `country`, `leadStatus`, `notes`.
- **Companies:** `name` / `companyName` / `title` (Google Maps), `domain` / `website` / `websiteUrl`, `industry` / `categoryName`, `employeeCount` / `staffCount` / `headcount`, `phone` / `phoneUnformatted`, `linkedinUrl` / `companyLinkedinUrl`, `address` / `location`, `city`, `state`, `country`, `zipCode` / `postalCode`, `timezone`.

Use `fieldMapping` whenever your source schema uses different keys. Both `{"autotouch_field": "source.path"}` and `{"source.path": "autotouch_field"}` directions are accepted.

## Output

### Default Dataset (per-record results)

Each processed item produces one dataset row:

```json
{
  "index": 0,
  "status": "created",
  "id": "69e000000000000000000001",
  "input_summary": {
    "email": "alex.rivera@example.com",
    "name": "Alex Rivera",
    "company_name": "Acme Corp",
    "company_domain": "acme.com"
  },
  "error": null
}
```

Possible `status` values: `"created"`, `"updated"`, `"skipped"`, `"error"`. Record-level validation or API failures are captured on that row so remaining records in the batch continue processing.

### Key-Value Store (`SUMMARY`)

At the end of every run, aggregate metrics are saved to the `SUMMARY` record in the default Key-Value Store:

```json
{
  "recordType": "leads",
  "mode": "upsert",
  "dryRun": false,
  "processed": 25,
  "created": 19,
  "updated": 5,
  "skipped": 0,
  "errors": 1
}
```

## Local development & testing

```bash
npm install
npm test
```

## Links

- [Autotouch AI](https://www.autotouch.ai)
- [Autotouch API Quickstart](https://www.autotouch.ai/docs/api/quickstart)
- [Autotouch Integrations](https://www.autotouch.ai/integrations)
- [Autotouch App](https://app.autotouch.ai)
